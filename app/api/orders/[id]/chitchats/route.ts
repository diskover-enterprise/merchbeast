import Stripe from 'stripe'
import { prisma } from '@/lib/prisma'
import { buildShipment, createShipment, findIssues, findShipment, isTestSite, ShipmentItem } from '@/lib/chitchats'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

// Shops with their own Stripe account hold their checkout sessions there; the rest are on ours
async function findCheckoutSession(paymentIntent: string, stripeAccount: string | null) {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)
  for (const options of stripeAccount ? [{ stripeAccount }, undefined] : [undefined]) {
    try {
      const sessions = await stripe.checkout.sessions.list({ payment_intent: paymentIntent, limit: 1 }, options)
      if (sessions.data[0]) return sessions.data[0]
    } catch (err) {
      // "No such payment_intent" means it belongs to the other account
      if (!(err instanceof Stripe.errors.StripeInvalidRequestError)) throw err
    }
  }
  return null
}

// Creates an unpaid shipment in Chit Chats. Postage is reviewed and bought there, so the order status is left alone.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const cookieStore = await cookies()
  if (cookieStore.get('mb-dashboard-auth')?.value !== 'true') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  if (!process.env.CHITCHATS_API_KEY) {
    return NextResponse.json({ error: 'CHITCHATS_API_KEY not configured' }, { status: 500 })
  }

  const { id } = await params
  const order = await prisma.order.findUnique({
    where: { id },
    include: { customer: true, items: true, shop: { select: { stripeAccountId: true } } },
  })
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  if (order.chitchatsId) return NextResponse.json({ error: 'Already sent to Chit Chats' }, { status: 409 })
  if (!['paid', 'in-production'].includes(order.status)) {
    return NextResponse.json({ error: `Order is ${order.status}` }, { status: 409 })
  }
  if (!order.stripePaymentId) return NextResponse.json({ error: 'No Stripe payment on this order' }, { status: 422 })

  try {
    // Stripe has the recipient, separate address fields and currency; the order only keeps one line of text
    const session = await findCheckoutSession(order.stripePaymentId, order.shop.stripeAccountId)
    const shipping = session?.collected_information?.shipping_details
    if (!session || !shipping?.address) {
      return NextResponse.json({ error: 'No shipping address in Stripe' }, { status: 422 })
    }
    const { address } = shipping
    const to = {
      name: shipping.name || order.customer.name,
      line1: address.line1,
      line2: address.line2,
      city: address.city,
      state: address.state,
      postalCode: address.postal_code,
      country: address.country,
    }

    const slugs = order.items.map(i => i.productSlug).filter(Boolean) as string[]
    const products = await prisma.merchProduct.findMany({ where: { slug: { in: slugs } } })
    const items: ShipmentItem[] = order.items.map(i => ({
      name: i.productName || 'Clothing',
      quantity: i.quantity,
      unitPrice: i.priceAtPurchase,
      product: products.find(p => p.slug === i.productSlug) ?? null,
    }))

    const issues = findIssues(to, items)
    if (issues.length) return NextResponse.json({ error: issues.join('\n') }, { status: 422 })

    const currency = session.currency === 'usd' ? 'usd' : 'cad'
    const shipment = await findShipment(order.id)
      ?? await createShipment(buildShipment(order.id, to, items, currency, session.amount_subtotal ?? 0))

    // Test shipments aren't saved, or the order could never be sent for real
    if (!isTestSite) {
      await prisma.order.update({
        where: { id },
        data: { chitchatsId: shipment.id, trackingUrl: shipment.tracking_url },
      })
    }

    return NextResponse.json({ ok: true, test: isTestSite, chitchatsId: shipment.id, trackingUrl: shipment.tracking_url })
  } catch (err) {
    console.error('[chitchats] send failed', id, err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not send to Chit Chats' }, { status: 502 })
  }
}
