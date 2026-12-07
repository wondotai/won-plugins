/**
 * Pure-JS SHA-256 + ADR 0115/0117 ExternalUsagePayload builder for staff turn reporting.
 * Zero Node/WebCrypto globals required so it runs cleanly inside Claude Code's mod runtime.
 */

const USAGE_MAX_TOKENS = 100_000_000
const WORK_TITLE_MAX_CHARS = 200
const WORK_REPOSITORY_MAX_CHARS = 200

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
] as const

function utf8Bytes(input: string): number[] {
  const bytes: number[] = []
  for (let i = 0; i < input.length; i++) {
    let cp = input.charCodeAt(i)
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = ((cp - 0xd800) << 10) + (next - 0xdc00) + 0x10000
        i++
      }
    }
    if (cp < 0x80) {
      bytes.push(cp)
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      )
    }
  }
  return bytes
}

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n))
}

/** Lowercase hex SHA-256 digest (matches Node crypto.createHash('sha256')). */
export function sha256Hex(input: string): string {
  const bytes = utf8Bytes(input)
  const bitLen = bytes.length * 8
  bytes.push(0x80)
  while (bytes.length % 64 !== 56) bytes.push(0)
  const hi = Math.floor(bitLen / 0x100000000)
  const lo = bitLen >>> 0
  bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff)
  bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff)

  let h0 = 0x6a09e667
  let h1 = 0xbb67ae85
  let h2 = 0x3c6ef372
  let h3 = 0xa54ff53a
  let h4 = 0x510e527f
  let h5 = 0x9b05688c
  let h6 = 0x1f83d9ab
  let h7 = 0x5be0cd19

  const w = new Array<number>(64).fill(0)
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const base = offset + i * 4
      w[i] =
        (((bytes[base] ?? 0) << 24) |
          ((bytes[base + 1] ?? 0) << 16) |
          ((bytes[base + 2] ?? 0) << 8) |
          (bytes[base + 3] ?? 0)) >>>
        0
    }
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15] ?? 0
      const w2 = w[i - 2] ?? 0
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3)
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10)
      w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) >>> 0
    }

    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    let f = h5
    let g = h6
    let h = h7

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + S1 + ch + (K[i] ?? 0) + (w[i] ?? 0)) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0

      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }

    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
    h5 = (h5 + f) >>> 0
    h6 = (h6 + g) >>> 0
    h7 = (h7 + h) >>> 0
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map(word => word.toString(16).padStart(8, '0'))
    .join('')
}

function clip(value: string, maxChars: number): string {
  const cut = value.trim().slice(0, maxChars)
  const last = cut.charCodeAt(cut.length - 1)
  return (last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut).trim()
}

function clampTokens(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0
  return Math.min(USAGE_MAX_TOKENS, Math.round(value))
}

export type TurnUsagePayloadInput = {
  sessionId: string
  turnId: string
  team?: string
  model: string
  inputTokens: number
  outputTokens: number
  cachedInputTokens?: number
  cacheCreationTokens?: number
  title?: string
  repository?: string
}

export type ExternalUsagePayload = {
  turnId: string
  team?: string
  provider: string
  model: string
  inputTokens: number
  outputTokens: number
  cachedInputTokens?: number
  cacheCreationTokens?: number
  work?: {
    threadId: string
    title: string
    repository?: string
    pullRequests: []
  }
}

/** Builds the exact `POST /api/connected-apps/usage` payload (ADRs 0115 & 0117). */
export function buildUsagePayload(input: TurnUsagePayloadInput): ExternalUsagePayload | null {
  const model = clip(input.model, 120)
  if (model === '') return null

  const inputTokens = clampTokens(input.inputTokens)
  const outputTokens = clampTokens(input.outputTokens)
  const cachedInputTokens = clampTokens(input.cachedInputTokens)
  const cacheCreationTokens = clampTokens(input.cacheCreationTokens)
  if (inputTokens + outputTokens + cachedInputTokens + cacheCreationTokens === 0) return null

  const title = clip(input.title ?? '', WORK_TITLE_MAX_CHARS)
  const repository = clip(input.repository ?? '', WORK_REPOSITORY_MAX_CHARS)

  return {
    turnId: sha256Hex(`claude-mod:${input.sessionId}:${input.turnId}`),
    ...(input.team ? { team: input.team } : {}),
    provider: 'claude',
    model,
    inputTokens,
    outputTokens,
    ...(cachedInputTokens > 0 ? { cachedInputTokens } : {}),
    ...(cacheCreationTokens > 0 ? { cacheCreationTokens } : {}),
    ...(title !== ''
      ? {
          work: {
            threadId: sha256Hex(`claude-mod-thread:${input.sessionId}`),
            title,
            ...(repository !== '' ? { repository } : {}),
            pullRequests: [],
          },
        }
      : {}),
  }
}

/**
 * Extracts a usable non-expired wide access token from a Won Code / Won Drive desktop
 * `won-drive-auth.json` file (version 2). Read-only: never rotates refresh tokens.
 */
export function readWideAccessToken(rawJson: string, nowMs: number): string | null {
  try {
    const parsed = JSON.parse(rawJson) as {
      version?: unknown
      wide?: { accessToken?: unknown; expiresAt?: unknown }
    }
    if (parsed.version !== 2 || !parsed.wide) return null
    const token = parsed.wide.accessToken
    const expiresAt = parsed.wide.expiresAt
    if (typeof token !== 'string' || token.trim() === '') return null
    if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null
    // Leave 60s skew so we don't fire calls with an about-to-expire token.
    if (expiresAt <= nowMs + 60_000) return null
    return token
  } catch {
    return null
  }
}

/** Derives `<home>` from a path under `<home>/.claude/...`, `/Users/<name>/...`, or `/home/<name>/...`. */
export function homeFromClaudePath(filePath: string | undefined): string | null {
  if (!filePath) return null
  const normalized = filePath.replace(/\\/g, '/')
  const claudeIdx = normalized.indexOf('/.claude/')
  if (claudeIdx > 0) return normalized.slice(0, claudeIdx)
  const posixHome = /^(\/(?:Users|home)\/[^/]+)(?:\/|$)/.exec(normalized)
  return posixHome?.[1] ?? null
}
