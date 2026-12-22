// Browser side of ad tracking. Nothing here loads or sends until the shopper agrees.
import { hasUsdPrice } from '@/lib/currency'

type FbqFunction = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void
  queue: unknown[][]
  push: unknown
  loaded: boolean
  version: string
  disablePushState: boolean
}

declare global {
  interface Window { fbq?: FbqFunction; _fbq?: FbqFunction; dataLayer?: unknown[] }
}

type PricedProduct = { slug: string; price: string; priceUsd?: number }
export type TrackingChoice = 'yes' | 'no' | null

const CHOICE_EVENT = 'mb-tracking-choice'
const CHOICE_SECONDS = 180 * 24 * 60 * 60

// Pixels for the shop being viewed; others stay loaded but get no events
let activePixels: string[] = []
const loadedTags = new Set<string>()

// ---- The shopper's choice (a cookie, so the server can respect it too)

export function getTrackingChoice(): TrackingChoice {
  const match = document.cookie.match(/(?:^|; )mb_tracking=(yes|no)/)
  return match ? match[1] as TrackingChoice : null
}

export function setTrackingChoice(choice: 'yes' | 'no') {
  const wasTracking = getTrackingChoice() === 'yes'
  document.cookie = `mb_tracking=${choice}; path=/; max-age=${CHOICE_SECONDS}; SameSite=Lax`
  if (choice === 'no' && wasTracking) {
    for (const name of ['_fbp', '_fbc']) {
      document.cookie = `${name}=; path=/; max-age=0`
      document.cookie = `${name}=; path=/; max-age=0; domain=.${location.hostname.split('.').slice(-2).join('.')}`
    }
    location.reload() // the only sure way to unload scripts that are already running
    return
  }
  window.dispatchEvent(new Event(CHOICE_EVENT))
}

export function onTrackingChoice(callback: () => void) {
  window.addEventListener(CHOICE_EVENT, callback)
  return () => window.removeEventListener(CHOICE_EVENT, callback)
}

// ---- Loading the tags

function addScript(src: string) {
  const script = document.createElement('script')
  script.async = true
  script.src = src
  document.head.appendChild(script)
}

function loadFbq(): FbqFunction {
  if (window.fbq) return window.fbq
  const fbq = function (...args: unknown[]) {
    if (fbq.callMethod) fbq.callMethod(...args)
    else fbq.queue.push(args)
  } as FbqFunction
  fbq.queue = []
  fbq.push = fbq
  fbq.loaded = true
  fbq.version = '2.0'
  fbq.disablePushState = true // page views are sent by <Tracking>, once per page
  window.fbq = window._fbq = fbq
  addScript('https://connect.facebook.net/en_US/fbevents.js')
  return fbq
}

/** Loads anything not loaded yet and points events at these pixels. */
export function loadTags(pixelIds: string[], gtmIds: string[]) {
  activePixels = pixelIds

  // Remember which ad brought them here, in case an ad blocker stops the pixel doing it
  const fbclid = new URLSearchParams(location.search).get('fbclid')
  if (fbclid && !document.cookie.includes('_fbc=')) {
    document.cookie = `_fbc=fb.1.${Date.now()}.${fbclid}; path=/; max-age=${90 * 24 * 60 * 60}; SameSite=Lax`
  }

  for (const id of pixelIds) {
    if (loadedTags.has(id)) continue
    loadedTags.add(id)
    const fbq = loadFbq()
    fbq('set', 'autoConfig', false, id) // no automatic scraping of buttons and forms
    fbq('init', id)
  }
  for (const id of gtmIds) {
    if (loadedTags.has(id)) continue
    loadedTags.add(id)
    window.dataLayer = window.dataLayer || []
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' })
    addScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`)
  }
}

// ---- Events

export function trackPageView() {
  for (const id of activePixels) window.fbq?.('trackSingle', id, 'PageView')
}

/** Sends to the browser pixel and, except for purchases, to our server copy under the same ID. */
export function trackEvent(name: string, data: Record<string, unknown>, eventID: string = crypto.randomUUID()) {
  if (getTrackingChoice() !== 'yes') return
  for (const id of activePixels) window.fbq?.('trackSingle', id, name, data, { eventID })

  // The server reports purchases itself, once Stripe confirms the payment
  if (name === 'Purchase' || !process.env.NEXT_PUBLIC_META_PIXEL_ID) return
  fetch('/api/meta/events', {
    method: 'POST',
    keepalive: true, // survives leaving for Stripe
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, id: eventID, url: location.origin + location.pathname, data }),
  }).catch(() => {})
}

function priceOf(product: PricedProduct, currency: string) {
  return currency === 'USD' ? product.priceUsd! / 100 : parseFloat(product.price.replace(/[^0-9.]/g, ''))
}

// Some shops add a quantity by calling addToCart in a loop; report that as one event
const justAdded = new Map<string, { product: PricedProduct; currency: string; quantity: number }>()

export function trackAddToCart(product: PricedProduct, isUS: boolean) {
  if (justAdded.size === 0) {
    queueMicrotask(() => {
      const added = [...justAdded.values()]
      justAdded.clear()
      for (const { product, currency, quantity } of added) {
        trackEvent('AddToCart', {
          content_type: 'product', content_ids: [product.slug], num_items: quantity,
          value: priceOf(product, currency) * quantity, currency,
        })
      }
    })
  }
  const currency = isUS && hasUsdPrice(product) ? 'USD' : 'CAD'
  justAdded.set(product.slug, { product, currency, quantity: (justAdded.get(product.slug)?.quantity ?? 0) + 1 })
}

export function trackCheckout(items: { product: PricedProduct; quantity: number }[], currency: string) {
  trackEvent('InitiateCheckout', {
    content_type: 'product',
    content_ids: items.map(i => i.product.slug),
    num_items: items.reduce((sum, i) => sum + i.quantity, 0),
    value: items.reduce((sum, i) => sum + priceOf(i.product, currency) * i.quantity, 0),
    currency,
  })
}
