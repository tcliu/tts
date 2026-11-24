// Edge TTS WebSocket transport, shared by both runtimes:
//
// - Node/Vercel uses `ws`, which supports the custom headers the Edge endpoint
//   needs (`Origin`, `Cookie`, `User-Agent`); the global WebSocket cannot.
// - Cloudflare Workers cannot use `ws` (its Node build needs `net`/`tls`, and
//   the bundle resolves its browser shim, which throws). Outbound sockets go
//   through `fetch` with an `Upgrade` header: a 101 hands back a `webSocket`
//   the worker drives with the standard events.
//
// The branch is runtime, not build-time: workers always expose the
// `WebSocketPair` global, and Node never does. The `ws` import is inert in a
// worker bundle because `connectNode` is never called there.
import WebSocket from 'ws'

/** The transport surface the Edge TTS flow needs, independent of the runtime. */
export interface TtsSocket {
  send(data: string): void
  close(): void
  terminate(): void
  onOpen(handler: () => void): void
  onMessage(handler: (data: Uint8Array) => void): void
  onError(handler: (error: Error) => void): void
  onClose(handler: (code: number) => void): void
}

function connectNode(url: string, headers: Record<string, string>): TtsSocket {
  const ws = new WebSocket(url, { headers })
  return {
    send: data => ws.send(data),
    close: () => ws.close(),
    terminate: () => ws.terminate(),
    onOpen: handler => ws.on('open', handler),
    onMessage: handler =>
      ws.on('message', data => {
        handler(data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer))
      }),
    onError: handler => ws.on('error', handler),
    onClose: handler => ws.on('close', code => handler(code)),
  }
}

// The Workers WebSocket surface this flow uses (not in the app's DOM typings).
interface WorkerWebSocket {
  binaryType: string
  accept(): void
  send(data: string): void
  close(code?: number, reason?: string): void
  addEventListener(type: 'message', handler: (event: { data: unknown }) => void): void
  addEventListener(type: 'close', handler: (event: { code: number }) => void): void
  addEventListener(type: 'error', handler: () => void): void
}

function connectWorker(url: string, headers: Record<string, string>): TtsSocket {
  const openHandlers: Array<() => void> = []
  const messageHandlers: Array<(data: Uint8Array) => void> = []
  const errorHandlers: Array<(error: Error) => void> = []
  const closeHandlers: Array<(code: number) => void> = []
  const pending: string[] = []
  let socket: WorkerWebSocket | null = null

  const deliver = (error: Error) => {
    for (const handler of errorHandlers) handler(error)
  }

  // `fetch` only upgrades over http(s); the Edge endpoint speaks wss.
  const httpUrl = url.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:')
  void (async () => {
    try {
      const response = await fetch(httpUrl, {
        headers: { ...headers, Upgrade: 'websocket' },
      })
      const upgraded = (response as unknown as { webSocket?: WorkerWebSocket }).webSocket
      if (!upgraded) {
        throw new Error(`Edge TTS WebSocket upgrade failed (${response.status})`)
      }
      upgraded.accept()
      upgraded.binaryType = 'arraybuffer'
      upgraded.addEventListener('message', event => {
        const data = event.data
        const bytes =
          typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data as ArrayBuffer)
        for (const handler of messageHandlers) handler(bytes)
      })
      upgraded.addEventListener('close', event => {
        for (const handler of closeHandlers) handler(event.code)
      })
      upgraded.addEventListener('error', () => {
        deliver(new Error('Edge WebSocket error'))
      })
      socket = upgraded
      while (pending.length > 0) {
        upgraded.send(pending.shift()!)
      }
      for (const handler of openHandlers) handler()
    } catch (error) {
      deliver(error instanceof Error ? error : new Error('Edge WebSocket connect failed'))
    }
  })()

  return {
    send: data => {
      if (socket) socket.send(data)
      else pending.push(data)
    },
    close: () => socket?.close(),
    terminate: () => socket?.close(),
    onOpen: handler => openHandlers.push(handler),
    onMessage: handler => messageHandlers.push(handler),
    onError: handler => errorHandlers.push(handler),
    onClose: handler => closeHandlers.push(handler),
  }
}

/**
 * Start the connection and return the socket synchronously so the protocol can
 * wire its handlers before the handshake completes. `onOpen` fires once the
 * socket is ready to send.
 */
export function connectTtsSocket(url: string, headers: Record<string, string>): TtsSocket {
  const isWorker = typeof (globalThis as { WebSocketPair?: unknown }).WebSocketPair !== 'undefined'
  return isWorker ? connectWorker(url, headers) : connectNode(url, headers)
}
