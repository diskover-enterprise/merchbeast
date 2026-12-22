import { readMetaVisitor, sendMetaEvent } from '@/lib/meta-capi'

// Purchase is missing on purpose: only a payment confirmed by Stripe may report one
const ALLOWED_EVENTS = ['ViewContent', 'AddToCart', 'InitiateCheckout']

/** Server copy of a browser pixel event. */
export async function POST(request: Request) {
  const visitor = readMetaVisitor(request)
  if (!visitor) return Response.json({ ignored: true })

  const { name, id, url, data } = (await request.json().catch(() => null)) ?? {}
  const valid = ALLOWED_EVENTS.includes(name)
    && typeof id === 'string' && id.length <= 100
    && typeof url === 'string' && URL.canParse(url) && new URL(url).host === request.headers.get('host')
    && Array.isArray(data?.content_ids) && data.content_ids.length <= 100
  if (!valid) return Response.json({ error: 'Invalid event' }, { status: 400 })

  await sendMetaEvent({
    name,
    id,
    url,
    time: Math.floor(Date.now() / 1000),
    user: visitor,
    customData: {
      content_type: 'product',
      content_ids: data.content_ids.map(String),
      value: Number(data.value) || undefined,
      currency: data.currency === 'USD' ? 'USD' : 'CAD',
      num_items: Number(data.num_items) || undefined,
    },
  })
  return Response.json({ ok: true })
}
