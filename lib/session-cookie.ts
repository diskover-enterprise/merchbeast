import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'

// Signed, expiring cookies for the admin dashboard and the client portal.
// Token format: base64url(JSON payload) + '.' + base64url(HMAC-SHA256).
// The kind is part of the signed payload, so a client token can never be
// replayed as a dashboard token.

export type SessionKind = 'dashboard' | 'client'

const COOKIE_NAMES: Record<SessionKind, string> = {
  dashboard: 'mb-dashboard-auth',
  client: 'mb-client-auth',
}

const MAX_AGE_SECONDS = 60 * 60 * 24 * 7 // 7 days

function sign(payload: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(`mb-session:${payload}`).digest()
}

/** Set-Cookie value for a new session. Throws if NEXTAUTH_SECRET is missing. */
export function createSessionCookie(kind: SessionKind, subject: string): string {
  const secret = process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('NEXTAUTH_SECRET is not set')

  const exp = Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS
  const payload = Buffer.from(JSON.stringify({ kind, sub: subject, exp })).toString('base64url')
  const token = `${payload}.${sign(payload, secret).toString('base64url')}`
  return `${COOKIE_NAMES[kind]}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_SECONDS}; Secure`
}

/** Set-Cookie value that signs the user out. */
export function clearSessionCookie(kind: SessionKind): string {
  return `${COOKIE_NAMES[kind]}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`
}

/** The token's subject if it is genuine, unexpired and of this kind; otherwise null. */
export function verifySessionToken(kind: SessionKind, token: string | undefined): string | null {
  if (!token) return null

  const secret = process.env.NEXTAUTH_SECRET
  if (!secret) {
    console.error('[session] NEXTAUTH_SECRET is not set, rejecting all sessions')
    return null
  }

  const [payload, signature, ...rest] = token.split('.')
  if (!payload || !signature || rest.length > 0) return null

  const expected = sign(payload, secret)
  const actual = Buffer.from(signature, 'base64url')
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (data.kind !== kind || typeof data.sub !== 'string' || !data.sub) return null
    if (typeof data.exp !== 'number' || data.exp <= Date.now() / 1000) return null
    return data.sub
  } catch {
    return null
  }
}

/** Reads and verifies a session from a cookie store (a request's, or `await cookies()`). */
export function readSession(
  kind: SessionKind,
  store: { get(name: string): { value: string } | undefined },
): string | null {
  return verifySessionToken(kind, store.get(COOKIE_NAMES[kind])?.value)
}

/** For route handlers: is this request from a signed-in dashboard admin? */
export async function isDashboardAuthed(): Promise<boolean> {
  return readSession('dashboard', await cookies()) !== null
}

/** For route handlers: the signed-in client's shop ID, or null. */
export async function getClientShopId(): Promise<string | null> {
  return readSession('client', await cookies())
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const hash = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(hash(a), hash(b))
}
