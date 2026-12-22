import { headers } from 'next/headers'
import type { Metadata } from 'next'
import { MagariStorefront } from '@/components/storefront/MagariStorefront'
import { TrackView } from '@/components/storefront/TrackView'
import { loadMagari } from './data'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Magari by Oca — merch by magari',
  description: 'Hats, a tee and a tote from Magari by Oca, 1260 Commercial Drive, Vancouver.',
}

export default async function MagariShopPage() {
  const hdrs = await headers()
  const isUS = (hdrs.get('x-vercel-ip-country') ?? '') === 'US'
  const { shop, products } = await loadMagari()

  return <>
    {shop && <TrackView shopId={shop.id} />}
    <MagariStorefront products={products} isUS={isUS} heroImage={shop?.bannerImage ?? null} />
  </>
}
