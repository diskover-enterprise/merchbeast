import { prisma } from '@/lib/prisma'
import { isDashboardAuthed } from '@/lib/session-cookie'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isDashboardAuthed())) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  const body = await request.json()
  const updated = await prisma.discountCode.update({
    where: { id },
    data: { active: body.active },
  })
  return Response.json(updated)
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isDashboardAuthed())) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  await prisma.discountCode.delete({ where: { id } })
  return Response.json({ ok: true })
}
