import Stripe from 'stripe'
import { prisma } from '@/lib/prisma'
import { resend } from '@/lib/resend'
import { marketingConsentText } from '@/lib/marketing'
import { buildOrderConfirmationEmail } from '@/emails/orderConfirmation'
import { buildNewOrderEmail } from '@/emails/newOrderNotification'

export async function POST(req: Request) {
  const { sessionId } = await req.json()
  if (!sessionId) return Response.json({ error: 'Missing sessionId' }, { status: 400 })

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)

  // Retrieve session — if the shop has a connected Stripe account, we need to pass it
  // Try platform account first; if it fails, look up the shop's connected account
  let session
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId)
  } catch {
    // Session may belong to a connected account — extract shopSlug from the session ID is not possible,
    // so we try all connected shops
    const shops = await prisma.shop.findMany({ where: { stripeAccountId: { not: null } }, select: { stripeAccountId: true, slug: true } })
    for (const shop of shops) {
      try {
        session = await stripe.checkout.sessions.retrieve(sessionId, {}, { stripeAccount: shop.stripeAccountId! })
        if (session) break
      } catch { /* try next */ }
    }
  }

  if (!session) return Response.json({ error: 'Session not found' }, { status: 404 })

  if (session.payment_status !== 'paid') {
    return Response.json({ error: 'Payment not completed' }, { status: 400 })
  }

  const paymentIntent = session.payment_intent as string

  // Idempotent — don't duplicate
  const existing = await prisma.order.findFirst({ where: { stripePaymentId: paymentIntent } })
  if (existing) return Response.json({ ok: true, orderId: existing.id })

  const shopSlug = session.metadata?.shopSlug
  if (!shopSlug) return Response.json({ error: 'No shop in session' }, { status: 400 })

  const shop = await prisma.shop.findUnique({ where: { slug: shopSlug } })
  if (!shop) return Response.json({ error: `Shop not found: ${shopSlug}` }, { status: 404 })

  const cartItems: { name: string; slug: string; quantity: number; price: number; size?: string | null; color?: string | null }[] =
    JSON.parse(session.metadata?.cartItems ?? '[]')

  // Look up costs for merch products
  const slugs = cartItems.map(i => i.slug).filter(Boolean)
  const merchProducts = slugs.length > 0
    ? await prisma.merchProduct.findMany({ where: { slug: { in: slugs } }, select: { slug: true, cost: true } })
    : []
  const costMap = Object.fromEntries(merchProducts.map(p => [p.slug, p.cost]))

  const email = session.customer_details?.email ?? 'unknown@unknown.com'
  const name = session.customer_details?.name ?? 'Guest'

  const customer = await prisma.customer.upsert({
    where: { email },
    update: {},
    create: { email, name },
  })

  // shipping_details is the standard field; collected_information.shipping_details is the newer Stripe field
  const shipping = session.shipping_details?.address
    ?? (session as any).collected_information?.shipping_details?.address
  const shippingAddress = shipping
    ? [shipping.line1, shipping.line2, shipping.city, shipping.state, shipping.postal_code, shipping.country].filter(Boolean).join(', ')
    : null

  const shippingTotal = (session as any).shipping_cost?.amount_total ?? null

  const order = await prisma.order.create({
    data: {
      customerId: customer.id,
      shopId: shop.id,
      status: 'paid',
      total: session.amount_total ?? 0,
      stripePaymentId: paymentIntent,
      shippingAddress,
      shippingTotal,
      items: {
        create: cartItems.map(i => ({
          productName: i.name,
          productSlug: i.slug ?? null,
          quantity: i.quantity,
          priceAtPurchase: i.price,
          costAtPurchase: costMap[i.slug] ?? 0,
          size: i.size ?? null,
          color: i.color ?? null,
        })),
      },
    },
  })

  // Ticked the marketing box in the cart. Never let this get in the way of the order itself.
  if (session.metadata?.marketingOptIn === 'yes' && session.customer_details?.email) {
    const consent = { wording: marketingConsentText(shopSlug), consentedAt: new Date(session.created * 1000) }
    await prisma.marketingConsent.upsert({
      where: { customerId_shopId: { customerId: customer.id, shopId: shop.id } },
      update: consent,
      create: { ...consent, customerId: customer.id, shopId: shop.id },
    }).catch(e => console.error('[create-from-stripe] could not save marketing consent:', e))
  }

  const emailItems = cartItems.map(i => ({ name: i.name, quantity: i.quantity, priceAtPurchase: i.price }))
  const from = `Merch Beast <orders@${process.env.RESEND_FROM_DOMAIN ?? 'resend.dev'}>`

  const notifPayload = {
    restaurantName: shop.name,
    customerName: name,
    customerEmail: email,
    items: emailItems,
    total: session.amount_total ?? 0,
    orderId: order.id,
  }
  const { subject: notifSubject, html: notifHtml } = buildNewOrderEmail(notifPayload)

  await Promise.allSettled([
    // Customer confirmation
    email && email !== 'unknown@unknown.com'
      ? resend.emails.send({
          from,
          to: email,
          ...buildOrderConfirmationEmail({ customerName: name, restaurantName: shop.name, items: emailItems, total: session.amount_total ?? 0, orderId: order.id }),
        })
      : Promise.resolve(),
    // Team notification
    resend.emails.send({ from, to: 'team@merchbeast.shop', subject: notifSubject, html: notifHtml }),
    // Shop owner notification
    resend.emails.send({ from, to: shop.ownerEmail, subject: notifSubject, html: notifHtml }),
    // Fat Rabbit merch team notification
    shopSlug === 'fat-rabbit'
      ? resend.emails.send({ from, to: 'merch@fat-rabbit.ca', subject: notifSubject, html: notifHtml })
      : Promise.resolve(),
  ])

  return Response.json({ ok: true, orderId: order.id })
}
