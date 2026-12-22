import { prisma } from '@/lib/prisma'
import { isDashboardAuthed } from '@/lib/session-cookie'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isDashboardAuthed())) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  const body = await request.json()
  const updated = await prisma.shopSale.update({
    where: { id },
    data: { active: body.active },
  })
  return Response.json({ ...updated, productSlugs: JSON.parse(updated.productSlugs) })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isDashboardAuthed())) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  await prisma.shopSale.delete({ where: { id } })
  return Response.json({ ok: true })
}
