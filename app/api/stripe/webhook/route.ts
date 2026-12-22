import Stripe from 'stripe'
import { createOrderFromSession } from '@/lib/orders'

// Stripe calls this for every paid checkout, so an order is saved even if the shopper never
// reaches the success page. Shops with their own Stripe account need a second endpoint in
// Stripe ("Connected accounts"), which signs with its own secret.
export async function POST(request: Request) {
  const secrets = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET].filter(s => !!s) as string[]
  if (secrets.length === 0) {
    console.error('[stripe/webhook] no webhook secret is set')
    return Response.json({ error: 'Webhook is not configured' }, { status: 500 })
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)
  const body = await request.text()
  const signature = request.headers.get('stripe-signature') ?? ''

  let event: Stripe.Event | null = null
  for (const secret of secrets) {
    try {
      event = stripe.webhooks.constructEvent(body, signature, secret)
      break
    } catch { /* signed with the other secret, or not by Stripe */ }
  }
  if (!event) return Response.json({ error: 'Invalid signature' }, { status: 400 })

  // Connected-account endpoints also receive test payments
  const isLiveKey = process.env.STRIPE_SECRET_KEY!.includes('_live_')
  if (event.type !== 'checkout.session.completed' || event.livemode !== isLiveKey) {
    return Response.json({ ignored: true })
  }

  const session = event.data.object
  // No shop means the checkout didn't come from this site
  if (session.payment_status !== 'paid' || !session.metadata?.shopSlug) return Response.json({ ignored: true })

  try {
    return Response.json({ orderId: await createOrderFromSession(session) })
  } catch (e) {
    console.error('[stripe/webhook] could not save order for', session.id, e)
    return Response.json({ error: 'Could not save the order' }, { status: 500 }) // Stripe will retry
  }
}
