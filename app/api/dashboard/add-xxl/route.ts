import { prisma } from '@/lib/prisma'
import { isDashboardAuthed } from '@/lib/session-cookie'

export async function POST() {
  if (!(await isDashboardAuthed()))
    return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const products = await prisma.merchProduct.findMany({ select: { id: true, slug: true, sizes: true } })

  let updated = 0
  for (const p of products) {
    const sizes: string[] = JSON.parse(p.sizes || '[]')
    if (sizes.includes('One Size') || sizes.includes('XXL')) continue
    if (sizes.length === 0) continue
    await prisma.merchProduct.update({
      where: { id: p.id },
      data: { sizes: JSON.stringify([...sizes, 'XXL']) },
    })
    updated++
  }

  return Response.json({ ok: true, updated, total: products.length })
}
