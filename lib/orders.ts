import type Stripe from 'stripe'
import { prisma } from '@/lib/prisma'
import { resend } from '@/lib/resend'
import { marketingConsentText } from '@/lib/marketing'
import { sendMetaEvent } from '@/lib/meta-capi'
import { buildOrderConfirmationEmail } from '@/emails/orderConfirmation'
import { buildNewOrderEmail } from '@/emails/newOrderNotification'

type CartLine = { name: string; slug: string; quantity: number; price: number; size?: string | null; color?: string | null }

const METADATA_LIMIT = 500 // Stripe's maximum length for one metadata value

/** Splits the cart over as many metadata keys as it needs: cartItems, cartItems1, cartItems2... */
export function packCart(cart: CartLine[]): Record<string, string> {
  const json = JSON.stringify(cart)
  const packed: Record<string, string> = {}
  for (let i = 0; i * METADATA_LIMIT < json.length; i++) {
    packed[`cartItems${i || ''}`] = json.slice(i * METADATA_LIMIT, (i + 1) * METADATA_LIMIT)
  }
  return packed
}

function unpackCart(metadata: Stripe.Metadata | null): CartLine[] {
  let json = ''
  for (let i = 0; metadata?.[`cartItems${i || ''}`]; i++) json += metadata[`cartItems${i || ''}`]
  return JSON.parse(json || '[]')
}

/** What the ad pixel needs to know about a paid checkout. */
export function getPurchase(session: Stripe.Checkout.Session) {
  const cart = unpackCart(session.metadata)
  return {
    value: (session.amount_total ?? 0) / 100,
    currency: (session.currency ?? 'cad').toUpperCase(),
    content_type: 'product',
    content_ids: cart.map(i => i.slug),
    num_items: cart.reduce((sum, i) => sum + i.quantity, 0),
  }
}

// metaAgent is only on the session when the shopper agreed to tracking
async function sendPurchase(session: Stripe.Checkout.Session, purchase: ReturnType<typeof getPurchase>) {
  const { metaAgent, metaIp, metaFbp, metaFbc } = session.metadata ?? {}
  if (!metaAgent) return
  await sendMetaEvent({
    name: 'Purchase',
    id: session.id, // the success page sends the same ID, so Meta counts one sale
    time: session.created,
    url: (session.success_url ?? '').split('?')[0],
    customData: purchase,
    user: {
      agent: metaAgent, ip: metaIp, fbp: metaFbp, fbc: metaFbc,
      email: session.customer_details?.email,
      postalCode: session.customer_details?.address?.postal_code,
      country: session.customer_details?.address?.country,
    },
  })
}

/**
 * Saves the order for a paid checkout and sends its emails. The success page and the
 * Stripe webhook both call this, often at the same moment; only the first one does anything.
 */
export async function createOrderFromSession(session: Stripe.Checkout.Session): Promise<string> {
  const paymentIntent = session.payment_intent as string
  const shopSlug = session.metadata?.shopSlug
  if (!shopSlug) throw new Error('No shop in session')

  const shop = await prisma.shop.findUnique({ where: { slug: shopSlug } })
  if (!shop) throw new Error(`Shop not found: ${shopSlug}`)

  const cartItems = unpackCart(session.metadata)

  // Look up costs and images for merch products
  const slugs = cartItems.map(i => i.slug).filter(Boolean)
  const merchProducts = slugs.length > 0
    ? await prisma.merchProduct.findMany({ where: { slug: { in: slugs } }, select: { slug: true, cost: true, images: true } })
    : []
  const costMap = Object.fromEntries(merchProducts.map(p => [p.slug, p.cost]))
  const imageMap = Object.fromEntries(merchProducts.map(p => {
    const imgs = JSON.parse(p.images || '[]') as string[]
    return [p.slug, imgs[0] ?? null]
  }))

  const email = session.customer_details?.email ?? 'unknown@unknown.com'
  const name = session.customer_details?.name ?? 'Guest'

  // shipping_details is the standard field; collected_information.shipping_details is the newer Stripe field
  const shipping = (session as any).shipping_details?.address
    ?? (session as any).collected_information?.shipping_details?.address
  const shippingAddress = shipping
    ? [shipping.line1, shipping.line2, shipping.city, shipping.state, shipping.postal_code, shipping.country].filter(Boolean).join(', ')
    : null

  const shippingTotal = (session as any).shipping_cost?.amount_total ?? null

  const purchase = getPurchase(session)

  const customer = await prisma.customer.upsert({
    where: { email },
    update: {},
    create: { email, name },
  })

  const order = await prisma.$transaction(async tx => {
    // Held until this transaction ends, so a second caller waits here and then finds the order
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${paymentIntent}))`
    const existing = await tx.order.findFirst({ where: { stripePaymentId: paymentIntent } })
    if (existing) return { ...existing, alreadySaved: true }
    const created = await tx.order.create({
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
    return { ...created, alreadySaved: false }
  })
  if (order.alreadySaved) return order.id

  // Ticked the marketing box in the cart. Never let this get in the way of the order itself.
  if (session.metadata?.marketingOptIn === 'yes' && session.customer_details?.email) {
    const consent = { wording: marketingConsentText(shopSlug), consentedAt: new Date(session.created * 1000) }
    await prisma.marketingConsent.upsert({
      where: { customerId_shopId: { customerId: order.customerId, shopId: shop.id } },
      update: consent,
      create: { ...consent, customerId: order.customerId, shopId: shop.id },
    }).catch(e => console.error('[orders] could not save marketing consent:', e))
  }

  const emailItems = cartItems.map(i => ({ name: i.name, quantity: i.quantity, priceAtPurchase: i.price, size: i.size ?? null, color: i.color ?? null, image: imageMap[i.slug] ?? null }))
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
    sendPurchase(session, purchase),
  ])

  return order.id
}
