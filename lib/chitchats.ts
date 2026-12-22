// Builds and sends Chit Chats shipments. API docs: https://chitchats.com/docs/api/v1

const CLIENT_ID = process.env.CHITCHATS_CLIENT_ID || '561262'
// Only the production deployment talks to the real Chit Chats; everything else uses their test site
const API_ROOT = process.env.CHITCHATS_API_URL
  ?? (process.env.VERCEL_ENV === 'production' ? 'https://chitchats.com' : 'https://staging.chitchats.com')
const SHIPMENTS_URL = `${API_ROOT}/api/v1/clients/${CLIENT_ID}/shipments`

export const isTestSite = API_ROOT.includes('staging.')

export type ShipTo = {
  name: string
  line1: string
  line2?: string | null
  city: string
  state?: string | null
  postalCode?: string | null
  country: string
}

export type ShipmentItem = {
  name: string
  quantity: number
  unitPrice: number // cents
  product: {
    weightGrams: number
    productType: string | null
    material: string | null
    countryOfOrigin: string | null
  } | null
}

type Fiber = 'cotton' | 'synthetic'

// US customs classifies a blend by its heaviest fibre; a 50/50 cotton blend counts as synthetic
function getFiber(material: string | null): Fiber | null {
  const mat = (material ?? '').toLowerCase()
  const cottonPercent = mat.match(/(\d+(?:\.\d+)?)\s*%[^%\d]*?cotton/)
  if (cottonPercent) {
    if (Number(cottonPercent[1]) > 50) return 'cotton'
    return /poly|acrylic|nylon|rayon|viscose/.test(mat) ? 'synthetic' : null
  }
  const cotton = mat.includes('cotton')
  const synthetic = /poly|acrylic|nylon/.test(mat)
  if (cotton === synthetic) return null // neither named, or a blend with no percentages
  return cotton ? 'cotton' : 'synthetic'
}

// 10-digit US tariff codes from hts.usitc.gov, using the men's/unisex line for garments
const HTS_CODES: Record<string, Record<Fiber, string>> = {
  tshirt:   { cotton: '6109100012', synthetic: '6109901007' },
  hoodie:   { cotton: '6110202041', synthetic: '6110303041' },
  crewneck: { cotton: '6110202041', synthetic: '6110303041' },
  hat:      { cotton: '6505002060', synthetic: '6505008090' }, // woven caps
  knitHat:  { cotton: '6505001540', synthetic: '6505006090' }, // beanies and toques
  tote:     { cotton: '4202921500', synthetic: '4202923131' },
}

function getHtsCode(item: ShipmentItem): string | null {
  const fiber = getFiber(item.product?.material ?? null)
  let type = item.product?.productType ?? ''
  if (type === 'hat' && /beanie|toque|knit/i.test(`${item.name} ${item.product?.material}`)) type = 'knitHat'
  return fiber ? HTS_CODES[type]?.[fiber] ?? null : null
}

/** Everything that has to be filled in on the dashboard before this order can ship. */
export function findIssues(to: ShipTo, items: ShipmentItem[]): string[] {
  const issues: string[] = []
  if (items.length === 0) issues.push('Order has no items')
  if (!to.name || !to.line1 || !to.city || !to.country) issues.push('Shipping address is incomplete')

  for (const item of items) {
    if (!item.product) {
      issues.push(`${item.name}: not found in Products`)
      continue
    }
    const missing: string[] = []
    if (!(item.product.weightGrams > 0)) missing.push('weight')
    if (to.country !== 'CA') {
      if (!HTS_CODES[item.product.productType ?? '']) missing.push('product type')
      if (!getFiber(item.product.material)) missing.push('material (e.g. "80% cotton, 20% polyester")')
      if (!item.product.countryOfOrigin) missing.push('country of origin')
    }
    if (missing.length) issues.push(`${item.name}: add ${missing.join(', ')}`)
  }
  return Array.from(new Set(issues))
}

/** goodsTotal is what the customer paid for the items in cents, after discounts, before shipping and tax. */
export function buildShipment(orderId: string, to: ShipTo, items: ShipmentItem[], currency: 'cad' | 'usd', goodsTotal: number) {
  const listTotal = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0)
  // Spread discounts across the items. A free order still needs a real customs value, so it keeps full prices.
  const paidRatio = goodsTotal > 0 && listTotal > 0 ? goodsTotal / listTotal : 1
  const lines = items.map(i => ({ ...i, unitValue: Math.round(i.unitPrice * paidRatio) }))
  const value = lines.reduce((sum, l) => sum + l.unitValue * l.quantity, 0)
  const weight = lines.reduce((sum, l) => sum + (l.product?.weightGrams ?? 0) * l.quantity, 0)

  return {
    name: to.name,
    address_1: to.line1,
    address_2: to.line2 || undefined,
    city: to.city,
    province_code: to.state || undefined,
    postal_code: to.postalCode || undefined,
    country_code: to.country,
    package_contents: 'merchandise',
    description: lines.map(l => `${l.quantity} x ${l.name}`).join(', '),
    value: (value / 100).toFixed(2),
    value_currency: currency,
    order_id: orderId,
    order_store: 'other',
    // Starting size only; the real package size is confirmed in Chit Chats before buying postage
    package_type: 'thick_envelope',
    size_unit: 'in',
    size_x: 12,
    size_y: 10,
    size_z: 2,
    weight_unit: 'g',
    weight,
    postage_type: 'unknown', // compare rates in Chit Chats, then buy
    ship_date: 'today',
    line_items: lines.map(l => ({
      quantity: l.quantity,
      description: l.name,
      value_amount: (l.unitValue / 100).toFixed(2),
      currency_code: currency,
      hs_tariff_code: getHtsCode(l) ?? undefined,
      origin_country: l.product?.countryOfOrigin ?? undefined,
      weight: l.product?.weightGrams,
      weight_unit: 'g',
    })),
  }
}

type Shipment = { id: string; status: string; order_id: string | null; tracking_url: string | null }

async function request(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
    headers: {
      Authorization: process.env.CHITCHATS_API_KEY!,
      'Content-Type': 'application/json; charset=utf-8',
    },
  })
  if (res.ok) return res.json()
  if (res.status === 401) throw new Error('Chit Chats rejected the API key')
  if (res.status === 429) throw new Error('Chit Chats is rate limiting us, try again in a few minutes')
  throw new Error(`Chit Chats error ${res.status}: ${(await res.text()).slice(0, 300)}`)
}

/** A shipment already made for this order, e.g. when an earlier send succeeded but we never got the reply. */
export async function findShipment(orderId: string): Promise<Shipment | null> {
  const shipments: Shipment[] = await request(`${SHIPMENTS_URL}?q=${encodeURIComponent(orderId)}`)
  return shipments.find(s => s.order_id === orderId && !['canceled', 'voided'].includes(s.status)) ?? null
}

export async function createShipment(payload: ReturnType<typeof buildShipment>): Promise<Shipment> {
  const { shipment } = await request(SHIPMENTS_URL, { method: 'POST', body: JSON.stringify(payload) })
  return shipment
}
