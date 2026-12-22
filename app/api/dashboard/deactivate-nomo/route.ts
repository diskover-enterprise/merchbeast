import { prisma } from '@/lib/prisma'
import { isDashboardAuthed } from '@/lib/session-cookie'

export async function POST() {
  if (!(await isDashboardAuthed())) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const shop = await prisma.shop.findUnique({ where: { slug: 'nomo-nomo' } })
  if (!shop) return Response.json({ error: 'Shop not found' }, { status: 404 })

  const result = await prisma.merchProduct.updateMany({
    where: { shopId: shop.id },
    data: { active: false },
  })

  return Response.json({ deactivated: result.count })
}
