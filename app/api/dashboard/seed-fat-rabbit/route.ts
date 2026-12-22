import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { isDashboardAuthed } from '@/lib/session-cookie'

export async function GET() {
  if (!(await isDashboardAuthed())) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const existing = await prisma.shop.findUnique({ where: { slug: 'fat-rabbit' } })
  if (existing) {
    return NextResponse.json({ message: 'Fat Rabbit shop already exists', shop: existing })
  }

  const shop = await prisma.shop.create({
    data: {
      name: 'Fat Rabbit',
      slug: 'fat-rabbit',
      description: 'Fat Rabbit merch shop',
      ownerEmail: 'hello@fat-rabbit.ca',
      ownerPasswordHash: '',
      primaryColor: '#C5442A',
      accentColor: '#C5442A',
    },
  })

  return NextResponse.json({ message: 'Fat Rabbit shop created', shop })
}
