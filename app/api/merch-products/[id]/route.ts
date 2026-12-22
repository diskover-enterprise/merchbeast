import { prisma } from '@/lib/prisma'
import { isDashboardAuthed } from '@/lib/session-cookie'

function getDB() {
  return prisma
}

function deserialize(p: any) {
  return {
    ...p,
    images: JSON.parse(p.images || '[]'),
    sizes: JSON.parse(p.sizes || '[]'),
    colors: JSON.parse(p.colors || '[]'),
    colorImages: JSON.parse(p.colorImages || '{}'),
    variants: JSON.parse(p.variants || '[]'),
    cost: (p.cost ?? 0) / 100,
    yourCost: p.yourCost ?? 0,
    priceUsd: p.priceUsd ?? 0,
    weightGrams: p.weightGrams ?? 0,
    productType: p.productType ?? null,
    countryOfOrigin: p.countryOfOrigin ?? null,
    cusmaCertified: p.cusmaCertified ?? false,
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isDashboardAuthed())) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db = getDB()
  const { id } = await params
  const body = await request.json()
  // Only touch what was sent: the Shops page edits a few fields and must not blank the rest
  const has = (key: string) => body[key] !== undefined
  const text = (key: string) => has(key) ? body[key] || null : undefined
  const json = (key: string, empty: unknown) => has(key) ? JSON.stringify(body[key] || empty) : undefined
  const number = (key: string, empty: number | null, scale = 1) =>
    !has(key) ? undefined : body[key] === null || body[key] === '' ? empty : Math.round(Number(body[key]) * scale)

  const product = await db.merchProduct.update({
    where: { id },
    data: {
      name: body.name,
      description: has('description') ? body.description || '' : undefined,
      price: body.price,
      images: json('images', []),
      sizes: json('sizes', []),
      colors: json('colors', []),
      sku: text('sku'),
      tag: text('tag'),
      active: body.active,
      stock: number('stock', null),
      material: text('material'),
      sortOrder: number('sortOrder', 0) as number | undefined,
      colorImages: json('colorImages', {}),
      variants: json('variants', []),
      cost: number('cost', 0, 100) as number | undefined,
      yourCost: number('yourCost', 0, 100) as number | undefined,
      priceUsd: number('priceUsd', 0, 100) as number | undefined,
      weightGrams: number('weightGrams', 0) as number | undefined,
      productType: text('productType'),
      countryOfOrigin: text('countryOfOrigin'),
      cusmaCertified: body.cusmaCertified,
    },
  })
  return Response.json(deserialize(product))
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isDashboardAuthed())) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db = getDB()
  const { id } = await params
  await db.merchProduct.delete({ where: { id } })
  return Response.json({ ok: true })
}
