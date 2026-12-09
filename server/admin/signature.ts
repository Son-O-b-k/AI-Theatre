// Signed requests between the admin dashboard (its own repo, ai-theatre-dashboard) and this app's
// admin API. The dashboard's server holds a key id and a secret; every request carries an HMAC of
// everything that matters about it, so it cannot be forged, altered or replayed.
//
// The same file is in the dashboard repo. Change both together: the test vector in
// server/admin/admin.test.ts must give the same signature on both sides.
//
//   canonical = METHOD \n PATH?QUERY \n TIMESTAMP \n NONCE \n ACTOR \n SHA256(BODY)
//   signature = hex(HMAC-SHA256(secret, canonical))

import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export const HEADERS = {
  keyId: 'x-admin-key-id',
  timestamp: 'x-admin-timestamp',
  nonce: 'x-admin-nonce',
  actor: 'x-admin-actor',
  signature: 'x-admin-signature',
} as const

/** How far a request's clock may be from ours, either way. */
export const MAX_SKEW_MS = 5 * 60 * 1000

export interface SignedParts {
  method: string
  /** The path with its query string, exactly as sent: /api/insider/users?q=ada */
  path: string
  /** Milliseconds since 1970, as a string. */
  timestamp: string
  /** At least 16 random characters, never used twice. */
  nonce: string
  /** The admin acting, by email; it goes into the audit log. */
  actor: string
  body: string
}

export function canonical(parts: SignedParts): string {
  const bodyHash = createHash('sha256').update(parts.body).digest('hex')
  return [parts.method.toUpperCase(), parts.path, parts.timestamp, parts.nonce, parts.actor, bodyHash].join('\n')
}

export function sign(secret: string, parts: SignedParts): string {
  return createHmac('sha256', secret).update(canonical(parts)).digest('hex')
}

/** Compares in constant time, so the signature cannot be guessed byte by byte from response times. */
export function signatureMatches(secret: string, parts: SignedParts, signature: string): boolean {
  const expected = Buffer.from(sign(secret, parts), 'hex')
  const given = Buffer.from(/^[0-9a-f]{64}$/.test(signature) ? signature : '', 'hex')
  return given.length === expected.length && timingSafeEqual(given, expected)
}
