'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useCart } from '@/app/cart-context'
import { getTrackingChoice, loadTags, onTrackingChoice, setTrackingChoice, trackEvent, trackPageView } from '@/lib/tracking'

type ShopTags = { slug: string | null; pixels: string[]; gtms: string[] }

const isSet = (id?: string | null): id is string => !!id
const MASTER_PIXELS = [process.env.NEXT_PUBLIC_META_PIXEL_ID].filter(isSet)
const MASTER_GTMS = [process.env.NEXT_PUBLIC_GTM_ID].filter(isSet)
const STAFF_PAGES = /^\/(dashboard|client|admin|account)/

function getShopSlug(pathname: string, shopPath: string): string | null {
  const inPath = pathname.match(/^\/shop\/([^/]+)/)?.[1]
  if (inPath) return inPath
  if (pathname === '/checkout/success') return new URLSearchParams(location.search).get('shop')
  // Shared pages such as /cart belong to whichever shop the shopper came from
  if (/^\/(cart|products|collections)/.test(pathname)) return shopPath.match(/^\/shop\/([^/]+)/)?.[1] ?? null
  return null
}

/** Asks before tracking, then loads the Merch Beast and shop tags on every shopper-facing page. */
export function Tracking() {
  const pathname = usePathname()
  const { shopPath } = useCart()
  const choice = useSyncExternalStore(onTrackingChoice, getTrackingChoice, () => undefined)
  const [tags, setTags] = useState<ShopTags | null>(null)
  const lastTracked = useRef<string | null>(null)
  const isStaffPage = STAFF_PAGES.test(pathname)

  useEffect(() => {
    if (isStaffPage) return
    const slug = getShopSlug(pathname, shopPath)
    if (tags?.slug === slug) return
    let current = true
    const load = slug ? fetch(`/api/shops/${slug}`).then(res => res.ok ? res.json() : null).catch(() => null) : Promise.resolve(null)
    load.then(shop => {
      if (!current) return
      setTags({
        slug,
        pixels: [...new Set([...MASTER_PIXELS, shop?.metaPixelId].filter(isSet))],
        gtms: [...new Set([...MASTER_GTMS, shop?.gtmId].filter(isSet))],
      })
    })
    return () => { current = false }
  }, [pathname, shopPath, isStaffPage, tags?.slug])

  useEffect(() => {
    if (choice !== 'yes' || isStaffPage || !tags || lastTracked.current === pathname) return
    if (tags.slug !== getShopSlug(pathname, shopPath)) return // still loading this shop's tags
    lastTracked.current = pathname
    loadTags(tags.pixels, tags.gtms)
    trackPageView()
    const productSlug = pathname.match(/\/products\/([^/]+)$/)?.[1]
    if (productSlug) trackEvent('ViewContent', { content_type: 'product', content_ids: [decodeURIComponent(productSlug)] })
  }, [choice, isStaffPage, tags, pathname, shopPath])

  const hasTags = !!tags && tags.pixels.length + tags.gtms.length > 0
  if (choice !== null || isStaffPage || !hasTags) return null

  const button = { flex: 1, padding: '10px 14px', fontSize: 13, fontWeight: 600, borderRadius: 6, border: '1px solid #111', background: '#fff', color: '#111', cursor: 'pointer' }
  return (
    <div role="region" aria-label="Tracking choice" style={{ position: 'fixed', left: 16, bottom: 16, zIndex: 9999, width: 'min(360px, calc(100vw - 32px))', padding: 16, background: '#fff', color: '#111', border: '1px solid #ddd', borderRadius: 10, boxShadow: '0 8px 30px rgba(0,0,0,0.18)', fontFamily: 'system-ui, sans-serif', fontSize: 13, lineHeight: 1.5, textTransform: 'none', letterSpacing: 'normal', textAlign: 'left' }}>
      <p style={{ margin: '0 0 12px' }}>
        Can we use cookies to measure our ads and show you relevant ones? The shop works the same either way.{' '}
        <Link href="/privacy" style={{ color: '#111', textDecoration: 'underline' }}>Privacy policy</Link>
      </p>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={button} onClick={() => setTrackingChoice('no')}>No thanks</button>
        <button type="button" style={button} onClick={() => setTrackingChoice('yes')}>Allow</button>
      </div>
    </div>
  )
}
