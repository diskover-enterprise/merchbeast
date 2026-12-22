import { headers } from 'next/headers'
import { LittleFlowerStorefront } from '@/components/storefront/LittleFlowerStorefront'
import { TrackView } from '@/components/storefront/TrackView'
import { loadLittleFlower } from './data'

export const dynamic = 'force-dynamic'

export default async function LittleFlowerShopPage() {
  const hdrs = await headers()
  const isUS = (hdrs.get('x-vercel-ip-country') ?? '') === 'US'
  const { shop, products } = await loadLittleFlower()

  return <>
    {shop && <TrackView shopId={shop.id} />}
    <LittleFlowerStorefront products={products} isUS={isUS} />
  </>
}
