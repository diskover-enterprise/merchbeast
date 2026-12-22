import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { clearSessionCookie, createSessionCookie } from '@/lib/session-cookie'

export async function POST(request: Request) {
  if (!process.env.NEXTAUTH_SECRET) {
    console.error('[client/auth] NEXTAUTH_SECRET is not set, refusing all logins')
    return Response.json(
      { error: 'Client login is not configured: NEXTAUTH_SECRET is not set on the server' },
      { status: 500 },
    )
  }

  const { email, password } = await request.json()
  const db = prisma

  const normalizedEmail = email.trim().toLowerCase()

  // Check ownerEmail first, then fall back to clientEmails JSON array
  let shop = await db.shop.findUnique({ where: { ownerEmail: normalizedEmail } })
  if (!shop) {
    const allShops = await db.shop.findMany({ select: { id: true, name: true, ownerEmail: true, ownerPasswordHash: true, clientEmails: true } })
    shop = allShops.find(s => {
      try { return (JSON.parse(s.clientEmails) as string[]).includes(normalizedEmail) } catch { return false }
    }) ?? null
  }
  if (!shop) {
    return Response.json({ error: 'Invalid email or password' }, { status: 401 })
  }

  const valid = await bcrypt.compare(password, shop.ownerPasswordHash)
  if (!valid) {
    return Response.json({ error: 'Invalid email or password' }, { status: 401 })
  }

  return Response.json(
    { ok: true, shopId: shop.id, shopName: shop.name },
    { headers: { 'Set-Cookie': createSessionCookie('client', shop.id) } },
  )
}

export async function DELETE() {
  return Response.json({ ok: true }, { headers: { 'Set-Cookie': clearSessionCookie('client') } })
}
