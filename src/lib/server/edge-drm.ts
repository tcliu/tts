import { randomBytes } from 'node:crypto'

// Microsoft's Edge read-aloud endpoint rejects the legacy v1 Sec-MS-GEC token
// with HTTP 403. The v2 token combines a custom 32-bit hash (CS64) with a
// pre-seeded SHA-256 digest, derived from the Windows file-time clock rounded
// down to a five-minute window and the trusted client token.
//
// The construction is not standard SHA-256, so `node:crypto` cannot produce it
// and it must not be swapped for `createHash('sha256')`: the endpoints' variant
// starts from a pre-seeded block state and applies per-index schedule fixes.
// Reference implementation: edge-tts 7.3.1 (`drm.py`); the digests in
// `edge-drm.test.ts` are that release's output for known timestamps, so a
// change here must keep them byte-identical.
const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4'
const WINDOWS_FILE_TIME_EPOCH = 11644473600
const TICKS_PER_SECOND = 1e7
const WINDOW_SECONDS = 300
const UINT32_MASK = 0xffffffffn

// Bytes of the digest input that seed the variant: the token input carries a
// fixed 7-byte salt prefix, and both the padding length and `sha256Init`'s
// 3-byte + 4-byte split assume exactly this layout. Change them together.
const SALT_LENGTH = 7

// Standard FIPS 180-4 initial hash values, used as the variant's output offset.
const SHA256_INITIAL = [
  0x6a09e667n,
  0xbb67ae85n,
  0x3c6ef372n,
  0xa54ff53an,
  0x510e527fn,
  0x9b05688cn,
  0x1f83d9abn,
  0x5be0cd19n,
]

// The variant's pre-seeded working state: `sha256Init` starts the first block
// from these instead of the standard initial hash values.
const SHA256_STATE = [
  0xfd9fbea2n,
  0x91243ce7n,
  0xbe499094n,
  0xcd2e1e0an,
  0x6c006f49n,
  0x04bd35abn,
  0xfeb0a7e4n,
  0x03effbd2n,
]

// Message-schedule words the variant pre-fills for the first block; the rest of
// the schedule is derived from them and from the salted input.
const SHA256_SCHEDULE = [
  0xeb24bf9en,
  0x1558691fn,
  0xa0c09ee2n,
  0x0cfa32ban,
  0xa622ee8cn,
  0xd1dd9491n,
  0xc0dd25a0n,
  0xf9e70ab6n,
  0xf0c31573n,
  0x7058ce4en,
  0x7188e606n,
  0x00e5ab33n,
  0xd258b060n,
  0x72766564n,
]

// Standard FIPS 180-4 round constants (first 64 cube roots of the primes).
const SHA256_ROUND_CONSTANTS = [
  0x428a2f98n,
  0x71374491n,
  0xb5c0fbcfn,
  0xe9b5dba5n,
  0x3956c25bn,
  0x59f111f1n,
  0x923f82a4n,
  0xab1c5ed5n,
  0xd807aa98n,
  0x12835b01n,
  0x243185ben,
  0x550c7dc3n,
  0x72be5d74n,
  0x80deb1fen,
  0x9bdc06a7n,
  0xc19bf174n,
  0xe49b69c1n,
  0xefbe4786n,
  0x0fc19dc6n,
  0x240ca1ccn,
  0x2de92c6fn,
  0x4a7484aan,
  0x5cb0a9dcn,
  0x76f988dan,
  0x983e5152n,
  0xa831c66dn,
  0xb00327c8n,
  0xbf597fc7n,
  0xc6e00bf3n,
  0xd5a79147n,
  0x06ca6351n,
  0x14292967n,
  0x27b70a85n,
  0x2e1b2138n,
  0x4d2c6dfcn,
  0x53380d13n,
  0x650a7354n,
  0x766a0abbn,
  0x81c2c92en,
  0x92722c85n,
  0xa2bfe8a1n,
  0xa81a664bn,
  0xc24b8b70n,
  0xc76c51a3n,
  0xd192e819n,
  0xd6990624n,
  0xf40e3585n,
  0x106aa070n,
  0x19a4c116n,
  0x1e376c08n,
  0x2748774cn,
  0x34b0bcb5n,
  0x391c0cb3n,
  0x4ed8aa4an,
  0x5b9cca4fn,
  0x682e6ff3n,
  0x748f82een,
  0x78a5636fn,
  0x84c87814n,
  0x8cc70208n,
  0x90befffan,
  0xa4506cebn,
  0xbef9a3f7n,
  0xc67178f2n,
]

// The variant's per-index fixes: round constant 14 is replaced, and two
// schedule words are XOR-adjusted when the derived schedule reaches them.
const SHA256_ADJUSTMENT = 0xc9dc06a7n
const SHA256_BLOCK_CONSTANTS = [
  ...SHA256_ROUND_CONSTANTS.slice(0, 14),
  SHA256_ADJUSTMENT,
  ...SHA256_ROUND_CONSTANTS.slice(15),
]
const SHA256_SIGMA0_ADJUSTMENT = 0x059c0b80n
const SHA256_SIGMA1_ADJUSTMENT = 0x000b92c0n

// CS64 (the token's first half) mixes the digest's first two 32-bit words into
// a pair of odd multipliers, then folds the input through these per-word
// coefficient/offset pairs.
const CS64_COEFFICIENTS: ReadonlyArray<readonly [bigint, bigint]> = [
  [0xe82e91b1n, 0xb32700d0n],
  [0x44de24c6n, 0x88dff51dn],
  [0x3beb65bcn, 0x29514038n],
  [0xc89c5933n, 0xb328cbdfn],
  [0x8d1ec211n, 0xd405b4d5n],
  [0x314ef5d5n, 0x26e55f3cn],
  [0xe92491b1n, 0x607801c6n],
  [0xf0a5b9d5n, 0x82b2c1fbn],
  [0x06064cf3n, 0xfa51a3dan],
  [0xda79fa60n, 0x207cc464n],
  [0xbed20560n, 0x3c3c74f3n],
  [0x89f9c9f8n, 0xd2d14b61n],
  [0x35fa38c6n, 0xbb04a2c1n],
  [0xcb49e3c6n, 0xc5626167n],
]
const CS64_FACTOR = 0x82893933n
const CS64_ADJUSTMENT0 = 0xf2f90b1an
const CS64_ADJUSTMENT1 = 0x0b1a0000n

function toUint32(value: bigint): bigint {
  return value & UINT32_MASK
}

function rotateLeft16(value: bigint): bigint {
  const masked = toUint32(value)
  return toUint32((masked << 16n) | (masked >> 16n))
}

function sigma0(value: bigint): bigint {
  return toUint32((value >> 7n) ^ (value << 25n) ^ (value >> 18n) ^ (value << 14n) ^ (value >> 3n))
}

function sigma1(value: bigint): bigint {
  return toUint32((value >> 17n) ^ (value << 15n) ^ (value >> 19n) ^ (value << 13n) ^ (value >> 10n))
}

function wordsLittleEndianEven(data: readonly number[]): bigint[] {
  const padded = [...data]
  while (padded.length % 4 !== 0) {
    padded.push(0)
  }
  const words: bigint[] = []
  for (let index = 0; index < padded.length; index += 4) {
    words.push(
      BigInt((padded[index] | (padded[index + 1] << 8) | (padded[index + 2] << 16) | (padded[index + 3] << 24)) >>> 0),
    )
  }
  if (words.length % 2 !== 0) {
    words.push(0n)
  }
  return words
}

function sha256Rounds(state: readonly bigint[], words: readonly bigint[], firstRound = 0): bigint[] {
  let [a, b, c, d, e, f, g, h] = state
  const constants = firstRound === 14 ? SHA256_BLOCK_CONSTANTS : SHA256_ROUND_CONSTANTS
  const aligned = Math.min(64, Math.floor((firstRound + 7) / 8) * 8)
  for (let index = firstRound; index < aligned; index++) {
    const rotatedE = e * 0x100000001n
    const rotatedA = a * 0x100000001n
    const t1 =
      h +
      ((rotatedE >> 6n) ^ (rotatedE >> 11n) ^ (rotatedE >> 25n)) +
      (g ^ (e & (f ^ g))) +
      constants[index] +
      words[index]
    const t2 = ((rotatedA >> 2n) ^ (rotatedA >> 13n) ^ (rotatedA >> 22n)) + ((a & b) | (c & (a | b)))
    ;[a, b, c, d, e, f, g, h] = [toUint32(t1 + t2), a, b, c, toUint32(d + t1), e, f, g]
  }
  for (let index = aligned; index < 64; index += 8) {
    let rotatedE = e * 0x100000001n
    let rotatedA = a * 0x100000001n
    let t1 =
      h +
      ((rotatedE >> 6n) ^ (rotatedE >> 11n) ^ (rotatedE >> 25n)) +
      (g ^ (e & (f ^ g))) +
      constants[index] +
      words[index]
    d = toUint32(d + t1)
    h = toUint32(t1 + ((rotatedA >> 2n) ^ (rotatedA >> 13n) ^ (rotatedA >> 22n)) + ((a & b) | (c & (a | b))))
    rotatedE = d * 0x100000001n
    rotatedA = h * 0x100000001n
    t1 =
      g +
      ((rotatedE >> 6n) ^ (rotatedE >> 11n) ^ (rotatedE >> 25n)) +
      (f ^ (d & (e ^ f))) +
      constants[index + 1] +
      words[index + 1]
    c = toUint32(c + t1)
    g = toUint32(t1 + ((rotatedA >> 2n) ^ (rotatedA >> 13n) ^ (rotatedA >> 22n)) + ((h & a) | (b & (h | a))))
    rotatedE = c * 0x100000001n
    rotatedA = g * 0x100000001n
    t1 =
      f +
      ((rotatedE >> 6n) ^ (rotatedE >> 11n) ^ (rotatedE >> 25n)) +
      (e ^ (c & (d ^ e))) +
      constants[index + 2] +
      words[index + 2]
    b = toUint32(b + t1)
    f = toUint32(t1 + ((rotatedA >> 2n) ^ (rotatedA >> 13n) ^ (rotatedA >> 22n)) + ((g & h) | (a & (g | h))))
    rotatedE = b * 0x100000001n
    rotatedA = f * 0x100000001n
    t1 =
      e +
      ((rotatedE >> 6n) ^ (rotatedE >> 11n) ^ (rotatedE >> 25n)) +
      (d ^ (b & (c ^ d))) +
      constants[index + 3] +
      words[index + 3]
    a = toUint32(a + t1)
    e = toUint32(t1 + ((rotatedA >> 2n) ^ (rotatedA >> 13n) ^ (rotatedA >> 22n)) + ((f & g) | (h & (f | g))))
    rotatedE = a * 0x100000001n
    rotatedA = e * 0x100000001n
    t1 =
      d +
      ((rotatedE >> 6n) ^ (rotatedE >> 11n) ^ (rotatedE >> 25n)) +
      (c ^ (a & (b ^ c))) +
      constants[index + 4] +
      words[index + 4]
    h = toUint32(h + t1)
    d = toUint32(t1 + ((rotatedA >> 2n) ^ (rotatedA >> 13n) ^ (rotatedA >> 22n)) + ((e & f) | (g & (e | f))))
    rotatedE = h * 0x100000001n
    rotatedA = d * 0x100000001n
    t1 =
      c +
      ((rotatedE >> 6n) ^ (rotatedE >> 11n) ^ (rotatedE >> 25n)) +
      (b ^ (h & (a ^ b))) +
      constants[index + 5] +
      words[index + 5]
    g = toUint32(g + t1)
    c = toUint32(t1 + ((rotatedA >> 2n) ^ (rotatedA >> 13n) ^ (rotatedA >> 22n)) + ((d & e) | (f & (d | e))))
    rotatedE = g * 0x100000001n
    rotatedA = c * 0x100000001n
    t1 =
      b +
      ((rotatedE >> 6n) ^ (rotatedE >> 11n) ^ (rotatedE >> 25n)) +
      (a ^ (g & (h ^ a))) +
      constants[index + 6] +
      words[index + 6]
    f = toUint32(f + t1)
    b = toUint32(t1 + ((rotatedA >> 2n) ^ (rotatedA >> 13n) ^ (rotatedA >> 22n)) + ((c & d) | (e & (c | d))))
    rotatedE = f * 0x100000001n
    rotatedA = b * 0x100000001n
    t1 =
      a +
      ((rotatedE >> 6n) ^ (rotatedE >> 11n) ^ (rotatedE >> 25n)) +
      (h ^ (f & (g ^ h))) +
      constants[index + 7] +
      words[index + 7]
    e = toUint32(e + t1)
    a = toUint32(t1 + ((rotatedA >> 2n) ^ (rotatedA >> 13n) ^ (rotatedA >> 22n)) + ((b & c) | (d & (b | c))))
  }
  return [a, b, c, d, e, f, g, h]
}

function expandSha256Schedule(words: bigint[], firstWord = 16): void {
  for (let index = firstWord; index < 64; index++) {
    const x = words[index - 2]
    const y = words[index - 15]
    const high = (x >> 17n) ^ (x << 15n) ^ (x >> 19n) ^ (x << 13n) ^ (x >> 10n)
    const low = (y >> 7n) ^ (y << 25n) ^ (y >> 18n) ^ (y << 14n) ^ (y >> 3n)
    words.push(toUint32(high + words[index - 7] + low + words[index - 16]))
  }
}

function sha256Init(salt: readonly number[]): bigint[] {
  const words: bigint[] = Array.from({ length: 14 }, () => 0n)
  words.push(BigInt((salt[0] << 16) | (salt[1] << 8) | salt[2]))
  words.push(BigInt(((salt[3] << 24) | (salt[4] << 16) | (salt[5] << 8) | salt[6]) >>> 0))
  for (let index = 16; index < 30; index++) {
    let value = SHA256_SCHEDULE[index - 16]
    if (index - 2 >= 14) {
      const term = sigma1(words[index - 2])
      value += index === 16 ? term ^ SHA256_SIGMA1_ADJUSTMENT : term
    }
    if (index - 7 >= 14) {
      value += words[index - 7]
    }
    if (index - 15 >= 14) {
      const term = sigma0(words[index - 15])
      value += index === 29 ? term ^ SHA256_SIGMA0_ADJUSTMENT : term
    }
    words.push(toUint32(value))
  }
  words.push(
    toUint32(
      sigma1(words[28]) + words[23] + sigma0(words[15]) + words[14] + SHA256_ADJUSTMENT - SHA256_ROUND_CONSTANTS[14],
    ),
  )
  expandSha256Schedule(words, 31)
  const working = sha256Rounds(SHA256_STATE, words, 14)
  return SHA256_INITIAL.map((value, index) => toUint32(value + working[index]))
}

// Fixed term of the variant's padding length (`offset + input.length` is the
// byte length it encodes): `57 = 64 - SALT_LENGTH`, because the length field
// counts a whole salt block. It is part of the token format, not derived from
// the input, so it must stay in step with the reference implementation.
const PADDING_LENGTH_OFFSET = 57

function sha256Digest(saltAndMessage: readonly number[]): Buffer {
  // The leading bytes are the salt that seeds the pre-block state; the rest is
  // the hashed input. They travel as one buffer because the padding length
  // counts the whole input.
  if (saltAndMessage.length < SALT_LENGTH) {
    throw new Error(`Token input must carry at least ${SALT_LENGTH} salt bytes`)
  }
  const length = PADDING_LENGTH_OFFSET + saltAndMessage.length
  const padded = [...saltAndMessage.slice(SALT_LENGTH), 0x80]
  const zeroCount = (((55 - length) % 64) + 64) % 64
  for (let index = 0; index < zeroCount; index++) {
    padded.push(0)
  }
  const bitLength = BigInt(length * 8)
  for (let index = 7; index >= 0; index--) {
    padded.push(Number((bitLength >> BigInt(index * 8)) & 0xffn))
  }
  let state = sha256Init(saltAndMessage.slice(0, SALT_LENGTH))
  for (let offset = 0; offset < padded.length; offset += 64) {
    const words: bigint[] = []
    for (let index = 0; index < 16; index++) {
      const start = offset + index * 4
      words.push(
        BigInt(
          ((padded[start] << 24) | (padded[start + 1] << 16) | (padded[start + 2] << 8) | padded[start + 3]) >>> 0,
        ),
      )
    }
    expandSha256Schedule(words)
    const working = sha256Rounds(state, words)
    state = state.map((value, index) => toUint32(value + working[index]))
  }
  const digest = Buffer.alloc(32)
  state.forEach((value, index) => digest.writeUInt32BE(Number(value), index * 4))
  return digest
}

function cs64Digest(data: readonly number[], digest: Buffer): readonly [bigint, bigint] {
  const keyA = digest.readUInt32LE(0) | 1
  const keyB = digest.readUInt32LE(4) | 1
  const factors = [toUint32(BigInt(keyA) * CS64_FACTOR), toUint32(BigInt(keyB) * CS64_FACTOR)]
  const terms = CS64_COEFFICIENTS.map(([coefficient], index) => toUint32(coefficient * factors[index % 2]))
  const offsets = CS64_COEFFICIENTS.map(([, offset]) => offset)
  for (const [index, word] of wordsLittleEndianEven([0, ...data]).entries()) {
    let term = word * (index % 2 === 0 ? BigInt(keyA) : BigInt(keyB))
    let offset = rotateLeft16(word) * (index % 2 === 0 ? 0xef0569fbn : 0xc31713dbn)
    if (index === 0) {
      term += CS64_ADJUSTMENT0 * factors[0]
      offset += CS64_ADJUSTMENT1
    }
    terms.push(toUint32(term))
    offsets.push(toUint32(offset))
  }
  let swapAccumulator = 0n
  let swapLast = 0n
  let state = 0n
  let accumulator = 0n
  for (let index = 0; index < terms.length; index += 2) {
    const x = terms[index]
    const y = terms[index + 1]
    let value = rotateLeft16(toUint32(offsets[index] + x))
    let quotient = toUint32(value * 0x76f50f34n)
    swapAccumulator += toUint32(rotateLeft16(quotient) * 0xc3efea97n + quotient)
    value = rotateLeft16(toUint32(offsets[index + 1] + y))
    quotient = toUint32(value * 0x1881ce3cn)
    swapLast = toUint32(rotateLeft16(quotient) * 0x35bd1ec9n + quotient)
    swapAccumulator = toUint32(swapAccumulator + swapLast)
    state = toUint32(state * BigInt(keyA) + x)
    state = toUint32(rotateLeft16(state) * 0xcf98b111n)
    state = toUint32(rotateLeft16(state) * 0x87085b9fn)
    state = toUint32(rotateLeft16(state) * 0x12ceb96dn)
    state = toUint32(rotateLeft16(state) * 0x257e1d83n)
    accumulator += state
    value = toUint32(state * BigInt(keyB) + y)
    value = toUint32(rotateLeft16(value) * 0xa27416f5n)
    value = toUint32(rotateLeft16(value) * 0xd38396ffn)
    state = toUint32(rotateLeft16(toUint32(rotateLeft16(value) * 0x7c932b89n)) * 0xbfa49f69n)
    accumulator = toUint32(accumulator + state)
  }
  return [swapLast ^ state, swapAccumulator ^ accumulator]
}

function tokenHash(data: readonly number[]): readonly [string, string] {
  const digest = sha256Digest(data)
  const [first, second] = cs64Digest(data, digest)
  const cs64 = Buffer.alloc(8)
  cs64.writeUInt32LE(Number(first), 0)
  cs64.writeUInt32LE(Number(second), 4)
  return [cs64.toString('hex').toUpperCase(), digest.toString('hex').toUpperCase()]
}

/** Builds the v2 Sec-MS-GEC token for the given Unix timestamp in seconds. */
export function generateSecMsGecToken(unixTimestamp = Date.now() / 1000): string {
  let ticks = unixTimestamp + WINDOWS_FILE_TIME_EPOCH
  ticks -= ticks % WINDOW_SECONDS
  ticks *= TICKS_PER_SECOND
  const data = Buffer.from(`${ticks.toFixed(0)}${TRUSTED_CLIENT_TOKEN}`, 'ascii')
  const [cs64, sha256] = tokenHash([...data])
  return `${cs64}-${sha256}`
}

/** Builds the MUID cookie value expected by the Edge synthesis endpoint. */
export function generateMuid(): string {
  return randomBytes(16).toString('hex').toUpperCase()
}
