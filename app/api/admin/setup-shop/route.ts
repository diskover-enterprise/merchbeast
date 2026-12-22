import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { safeEqual } from '@/lib/session-cookie'

export async function POST(req: Request) {
  const setupSecret = process.env.ADMIN_SETUP_SECRET
  if (!setupSecret) {
    console.error('[admin/setup-shop] ADMIN_SETUP_SECRET is not set, refusing all requests')
    return Response.json({ error: 'ADMIN_SETUP_SECRET is not set on the server' }, { status: 500 })
  }

  const { secret, slug, email, password } = await req.json()
  if (typeof secret !== 'string' || !safeEqual(secret, setupSecret)) {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  const hash = await bcrypt.hash(password, 10)
  await prisma.shop.update({
    where: { slug },
    data: { ownerEmail: email, ownerPasswordHash: hash },
  })

  return Response.json({ ok: true })
}
