import { headers } from 'next/headers'
import { BelliStorefront } from '@/components/storefront/BelliStorefront'
import { TrackView } from '@/components/storefront/TrackView'
import { loadBelli } from './data'

export const dynamic = 'force-dynamic'

export default async function BelliShopPage() {
  const isUS = ((await headers()).get('x-vercel-ip-country') ?? '') === 'US'
  const { shop, products } = await loadBelli()

  return <>
    {shop && <TrackView shopId={shop.id} />}
    <BelliStorefront products={products} isUS={isUS} />
  </>
}
