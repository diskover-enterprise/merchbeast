import { prisma } from '@/lib/prisma'
import { getClientShopId } from '@/lib/session-cookie'

export async function GET() {
  const shopId = await getClientShopId()
  if (!shopId) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const db = prisma

  const shop = await db.shop.findUnique({ where: { id: shopId } })
  if (!shop) return Response.json({ error: 'Not found' }, { status: 404 })

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

  const [allOrders, recentOrders, products] = await Promise.all([
    db.order.findMany({ where: { shopId } }),
    db.order.findMany({ where: { shopId, createdAt: { gte: thirtyDaysAgo } } }),
    db.product.findMany({ where: { shopId } }),
  ])

  const totalOrders = allOrders.length
  const recentOrdersCount = recentOrders.length
  const totalRevenue = recentOrders.reduce((sum, o) => sum + o.total, 0) / 100

  return Response.json({ shopName: shop.name, totalOrders, recentOrdersCount, totalRevenue, productCount: products.length })
}
