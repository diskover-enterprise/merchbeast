import { clearSessionCookie, createSessionCookie, safeEqual } from '@/lib/session-cookie'

export async function POST(request: Request) {
  const correct = process.env.DASHBOARD_PASSWORD
  if (!correct || !process.env.NEXTAUTH_SECRET) {
    const missing = !correct ? 'DASHBOARD_PASSWORD' : 'NEXTAUTH_SECRET'
    console.error(`[dashboard/auth] ${missing} is not set, refusing all logins`)
    return Response.json(
      { error: `Dashboard login is not configured: ${missing} is not set on the server` },
      { status: 500 },
    )
  }

  const { password } = await request.json()
  if (typeof password !== 'string' || !safeEqual(password, correct)) {
    return Response.json({ error: 'Incorrect password' }, { status: 401 })
  }

  return Response.json(
    { ok: true },
    { headers: { 'Set-Cookie': createSessionCookie('dashboard', 'admin') } },
  )
}

export async function DELETE() {
  return Response.json({ ok: true }, { headers: { 'Set-Cookie': clearSessionCookie('dashboard') } })
}
