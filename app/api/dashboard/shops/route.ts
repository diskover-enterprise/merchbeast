import { prisma } from '@/lib/prisma'
import { isDashboardAuthed } from '@/lib/session-cookie'

export async function GET() {
  if (!(await isDashboardAuthed())) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const shops = await prisma.shop.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true, name: true, slug: true, ownerEmail: true,
      tagline: true, bannerImage: true, logo: true,
      primaryColor: true, accentColor: true,
      heroHeadline: true, about: true,
      instagram: true, websiteUrl: true,
      metaPixelId: true, gtmId: true,
    },
  })
  return Response.json(shops)
}
