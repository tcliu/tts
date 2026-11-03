import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { instances, FakeWebSocket, adminProps } = vi.hoisted(() => {
  const instances: FakeWebSocket[] = []
  class FakeWebSocket {
    url: string
    options: unknown
    handlers: Record<string, Array<(...args: unknown[]) => void>> = {}
    sent: string[] = []
    terminated = false
    closed = false
    closeCode: number | undefined
    constructor(url: string, options: unknown) {
      this.url = url
      this.options = options
      instances.push(this)
    }
    on(event: string, handler: (...args: unknown[]) => void) {
      ;(this.handlers[event] ??= []).push(handler)
      return this
    }
    send(data: string) {
      this.sent.push(data)
    }
    terminate() {
      this.terminated = true
    }
    close(code?: number) {
      this.closed = true
      this.closeCode = code
    }
    emit(event: string, ...args: unknown[]) {
      for (const handler of this.handlers[event] ?? []) handler(...args)
    }
  }
  return { instances, FakeWebSocket, adminProps: { timeout: 30_000, throwOnTimeout: false } }
})

vi.mock('ws', () => ({ default: FakeWebSocket }))
vi.mock('./admin-properties', () => ({
  getEdgeTtsTimeoutMs: () => {
    if (adminProps.throwOnTimeout) throw new Error('no property source')
    return adminProps.timeout
  },
}))

import { synthesizeEdgeTts } from './edge-tts'

interface WordArgs {
  text: string
  offsetTicks: number
  durationTicks?: number
}

interface SentenceArgs {
  text: string
  offsetTicks: number
  durationTicks?: number
}

function metadataMessage(metadata: unknown[]): string {
  return `X-RequestId:abc\r\nPath:audio.metadata\r\n\r\n${JSON.stringify({ Metadata: metadata })}`
}

function word({ text, offsetTicks, durationTicks }: WordArgs) {
  return {
    Type: 'WordBoundary',
    Data: { Offset: offsetTicks, Duration: durationTicks, text: { Text: text } },
  }
}

function sentence({ text, offsetTicks, durationTicks }: SentenceArgs) {
  return { Type: 'SentenceBoundary', Data: { Offset: offsetTicks, Duration: durationTicks, text: { Text: text } } }
}

function lastSocket() {
  return instances[instances.length - 1]
}

beforeEach(() => {
  instances.length = 0
  adminProps.timeout = 30_000
  adminProps.throwOnTimeout = false
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('synthesizeEdgeTts validation', () => {
  it('rejects an unknown voice before opening a socket', async () => {
    await expect(synthesizeEdgeTts('hello', 'not-a-voice')).rejects.toThrow('Unknown voice')
    expect(instances).toHaveLength(0)
  })
})

describe('synthesizeEdgeTts request', () => {
  it('sends the speech config and escaped SSML on open', async () => {
    const promise = synthesizeEdgeTts('a<b & c', 'en-US-AriaNeural', 1.5)
    const socket = lastSocket()
    socket.emit('open')
    expect(socket.url).toContain('TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D68491D6F4')
    expect(socket.url).toMatch(/Sec-MS-GEC=[0-9A-F]{16}-[0-9A-F]{64}/)
    expect(socket.url).toContain('Sec-MS-GEC-Version=2-143.0.3650.75')
    expect(socket.url).toContain('ConnectionId=')
    expect(socket.options).toMatchObject({
      headers: {
        Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
        'Accept-Encoding': 'gzip, deflate, br, zstd',
        'Accept-Language': 'en-US,en;q=0.9',
        Pragma: 'no-cache',
        'Cache-Control': 'no-cache',
      },
    })
    const headers = (socket.options as { headers: Record<string, string> }).headers
    expect(headers.Cookie).toMatch(/^muid=[0-9A-F]{32};$/)
    expect(socket.sent[0]).toContain('Path:speech.config')
    expect(socket.sent[0]).toContain('"sentenceBoundaryEnabled":true')
    expect(socket.sent[1]).toContain('Path:ssml')
    expect(socket.sent[1]).toContain("rate='50%'")
    expect(socket.sent[1]).toContain('a&lt;b &amp; c')
    socket.emit('error', new Error('late'))
    await expect(promise).rejects.toThrow('late')
  })

  it('normalizes Japanese variants for zh voices without changing length', async () => {
    const text = '毎朝,'
    const promise = synthesizeEdgeTts(text, 'zh-CN-XiaoxiaoNeural')
    const socket = lastSocket()
    socket.emit('open')
    expect(socket.sent[1]).toContain('每朝,')
    expect(socket.sent[1]).not.toContain('毎朝,')
    socket.emit('error', new Error('done'))
    await expect(promise).rejects.toThrow('done')
  })

  it('keeps non-zh text untouched', async () => {
    const promise = synthesizeEdgeTts('毎朝,', 'ja-JP-NanamiNeural')
    const socket = lastSocket()
    socket.emit('open')
    expect(socket.sent[1]).toContain('毎朝,')
    socket.emit('error', new Error('done'))
    await expect(promise).rejects.toThrow('done')
  })
})

describe('synthesizeEdgeTts success flow', () => {
  it('collects audio, boundaries and word spans until turn.end', async () => {
    const promise = synthesizeEdgeTts('hello world', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('open')
    socket.emit('message', Buffer.from('X-Timestamp:1\r\nPath:response\r\n\r\n'))
    socket.emit(
      'message',
      Buffer.from(
        metadataMessage([
          word({ text: 'hello', offsetTicks: 0, durationTicks: 10_000_000 }),
          word({ text: 'world', offsetTicks: 10_000_000, durationTicks: 10_000_000 }),
        ]),
      ),
    )
    socket.emit(
      'message',
      Buffer.from(metadataMessage([sentence({ text: 'hello world', offsetTicks: 0, durationTicks: 20_000_000 })])),
    )
    socket.emit('message', Buffer.concat([Buffer.from('X\r\nPath:audio\r\n'), Buffer.from([1, 2, 3])]))
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    // A close after turn.end must not reject the already-settled promise.
    socket.emit('close', 1000)

    const result = await promise
    expect([...result.audio]).toEqual([1, 2, 3])
    expect(result.spokenStart).toBe(0)
    expect(result.spokenEnd).toBe(2)
    expect(result.boundaries).toEqual([{ offset: 0, at: 0, duration: 2, text: 'hello world' }])
    expect(result.wordBoundaries).toEqual([
      { offset: 0, at: 0, duration: 1, text: 'hello' },
      { offset: 6, at: 1, duration: 1, text: 'world' },
    ])
    expect(socket.closed).toBe(true)
    expect(socket.closeCode).toBeUndefined()
  })

  it('accepts ArrayBuffer frames and concatenates multiple audio chunks', async () => {
    const promise = synthesizeEdgeTts('hi', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('open')
    socket.emit('message', Buffer.concat([Buffer.from('Path:audio\r\n'), Buffer.from([4])]))
    socket.emit('message', Buffer.concat([Buffer.from('Path:audio\r\n'), Buffer.from([5])]))
    socket.emit('message', new TextEncoder().encode('Path:turn.end').buffer)
    const result = await promise
    expect([...result.audio]).toEqual([4, 5])
  })

  it('skips unknown frames and unmatched boundary text', async () => {
    const promise = synthesizeEdgeTts('hello world', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('open')
    socket.emit('message', Buffer.from('X-Timestamp:1\r\nPath:response\r\n\r\n'))
    socket.emit(
      'message',
      Buffer.from(metadataMessage([sentence({ text: 'not in text', offsetTicks: 0, durationTicks: 5_000_000 })])),
    )
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    const result = await promise
    expect(result.boundaries).toEqual([])
    expect(result.wordBoundaries).toEqual([])
    // Nothing usable arrived, so there is no spoken span at all.
    expect(result.spokenStart).toBeUndefined()
    expect(result.spokenEnd).toBeUndefined()
  })

  it('tracks a word span from an empty-text word without adding a boundary', async () => {
    const promise = synthesizeEdgeTts('hello world', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('open')
    socket.emit('message', Buffer.from(metadataMessage([word({ text: '', offsetTicks: 0, durationTicks: 5_000_000 })])))
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    const result = await promise
    expect(result.wordBoundaries).toEqual([])
    expect(result.spokenStart).toBe(0)
    expect(result.spokenEnd).toBe(0.5)
  })

  it('drops word boundaries whose text is absent from the source', async () => {
    const promise = synthesizeEdgeTts('hello world', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('open')
    socket.emit(
      'message',
      Buffer.from(metadataMessage([word({ text: 'zzz', offsetTicks: 0, durationTicks: 5_000_000 })])),
    )
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    const result = await promise
    expect(result.wordBoundaries).toEqual([])
    expect(result.spokenStart).toBe(0)
    expect(result.spokenEnd).toBe(0.5)
  })

  it('ignores sentence events without text or duration', async () => {
    const promise = synthesizeEdgeTts('hello world', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('open')
    socket.emit(
      'message',
      Buffer.from(metadataMessage([{ Type: 'SentenceBoundary', Data: { Offset: 0, text: { Text: '' } } }])),
    )
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    const result = await promise
    expect(result.boundaries).toEqual([])
    expect(result.spokenStart).toBeUndefined()
    expect(result.spokenEnd).toBeUndefined()
  })

  it('accepts a sentence boundary with text but no duration', async () => {
    const promise = synthesizeEdgeTts('hello world', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('open')
    socket.emit('message', Buffer.from(metadataMessage([sentence({ text: 'hello', offsetTicks: 10_000_000 })])))
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    const result = await promise
    expect(result.boundaries).toEqual([{ offset: 0, at: 1, duration: undefined, text: 'hello' }])
    expect(result.spokenStart).toBe(1)
    expect(result.spokenEnd).toBe(1)
  })

  it('falls back to a global search when the cursor has passed the word', async () => {
    const promise = synthesizeEdgeTts('hello world', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('open')
    socket.emit(
      'message',
      Buffer.from(
        metadataMessage([
          word({ text: 'world', offsetTicks: 10_000_000, durationTicks: 10_000_000 }),
          word({ text: 'hello', offsetTicks: 0, durationTicks: 10_000_000 }),
        ]),
      ),
    )
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    const result = await promise
    expect(result.wordBoundaries).toEqual([
      { offset: 0, at: 0, duration: 1, text: 'hello' },
      { offset: 6, at: 1, duration: 1, text: 'world' },
    ])
  })

  it('derives spoken span from sentence boundaries when no words arrive', async () => {
    const promise = synthesizeEdgeTts('hello world', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('open')
    socket.emit(
      'message',
      Buffer.from(metadataMessage([sentence({ text: 'hello', offsetTicks: 10_000_000, durationTicks: 15_000_000 })])),
    )
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    const result = await promise
    expect(result.spokenStart).toBe(1)
    expect(result.spokenEnd).toBe(2.5)
    expect(result.wordBoundaries).toEqual([])
  })

  it('sorts boundaries that arrive out of order', async () => {
    const promise = synthesizeEdgeTts('ab', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('open')
    socket.emit(
      'message',
      Buffer.from(
        metadataMessage([
          sentence({ text: 'b', offsetTicks: 20_000_000, durationTicks: 5_000_000 }),
          sentence({ text: 'a', offsetTicks: 0, durationTicks: 5_000_000 }),
        ]),
      ),
    )
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    const result = await promise
    expect(result.boundaries.map(b => b.text)).toEqual(['a', 'b'])
  })

  it('omits duration when the event has none', async () => {
    const promise = synthesizeEdgeTts('hello', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('open')
    socket.emit('message', Buffer.from(metadataMessage([word({ text: 'hello', offsetTicks: 0 })])))
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    const result = await promise
    expect(result.wordBoundaries).toEqual([{ offset: 0, at: 0, duration: undefined, text: 'hello' }])
  })
})

describe('synthesizeEdgeTts failures', () => {
  it('rejects on a WebSocket error', async () => {
    const promise = synthesizeEdgeTts('hello', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('error', new Error('boom'))
    await expect(promise).rejects.toThrow('boom')
  })

  it('falls back to a generic message when the error has none', async () => {
    const promise = synthesizeEdgeTts('hello', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('error', new Error(''))
    await expect(promise).rejects.toThrow('Edge WebSocket error')
  })

  it('rejects on an unexpected close', async () => {
    const promise = synthesizeEdgeTts('hello', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('close', 1006)
    await expect(promise).rejects.toThrow('Edge WebSocket closed unexpectedly (code 1006)')
  })

  it('ignores errors after the promise already settled', async () => {
    const promise = synthesizeEdgeTts('hello', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    socket.emit('error', new Error('late'))
    const result = await promise
    expect(result.audio).toHaveLength(0)
  })

  it('times out and terminates the socket', async () => {
    adminProps.timeout = 10
    const promise = synthesizeEdgeTts('hello', 'en-US-AriaNeural')
    const socket = lastSocket()
    await expect(promise).rejects.toThrow('Edge TTS synthesis timed out')
    expect(socket.terminated).toBe(true)
  })

  it('uses the default timeout when the property source throws', async () => {
    vi.useFakeTimers()
    adminProps.throwOnTimeout = true
    const promise = synthesizeEdgeTts('hello', 'en-US-AriaNeural')
    const socket = lastSocket()
    expect(socket.terminated).toBe(false)
    const expectation = expect(promise).rejects.toThrow('Edge TTS synthesis timed out')
    await vi.advanceTimersByTimeAsync(30_000)
    await expectation
    expect(socket.terminated).toBe(true)
  })

  it('ignores a timeout that fires after turn.end settled the promise', async () => {
    adminProps.timeout = 5
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout').mockImplementation(() => {})
    const promise = synthesizeEdgeTts('hello', 'en-US-AriaNeural')
    const socket = lastSocket()
    socket.emit('message', Buffer.from('X\r\nPath:turn.end\r\n'))
    await promise
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(socket.terminated).toBe(false)
    clearSpy.mockRestore()
  })
})
