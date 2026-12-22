import { prisma } from '@/lib/prisma'
import { isDashboardAuthed } from '@/lib/session-cookie'
import { NextResponse } from 'next/server'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isDashboardAuthed())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  const { status } = await request.json()
  if (!['pending', 'paid', 'in-production', 'shipped', 'fulfilled', 'refunded', 'cancelled'].includes(status)) {
    return NextResponse.json({ error: 'Invalid status' }, { status: 400 })
  }

  const order = await prisma.order.update({
    where: { id },
    data: { status },
  })

  return NextResponse.json({ ok: true, status: order.status })
}
