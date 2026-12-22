import Stripe from 'stripe'
import { prisma } from '@/lib/prisma'
import { packCart } from '@/lib/orders'
import { readMetaVisitor } from '@/lib/meta-capi'
import { getProduct } from '@/app/products/products-data'
import { the1982Products } from '@/app/products/the1982-products-data'
import { nomoProducts } from '@/app/products/nomo-nomo-products-data'
import { boastyProducts } from '@/app/products/boasty-collective-products-data'
import { magariProducts } from '@/app/products/magari-products-data'

// Flat shipping in cents; a shop listed here charges its own Canadian rate instead of $10
const CANADA_SHIPPING_CENTS: Record<string, number> = { 'fat-rabbit': 995 }
const US_SHIPPING_CENTS = 1500

function findStaticProduct(slug: string) {
  const main = getProduct(slug)
  if (main) return main
  return (
    the1982Products.find(p => p.slug === slug) ||
    nomoProducts.find(p => p.slug === slug) ||
    boastyProducts.find(p => p.slug === slug) ||
    null
  )
}

export async function POST(request: Request) {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)
  const { items, discountCode, shopSlug: bodyShopSlug, isUS: bodyIsUS, marketingOptIn } = await request.json() as {
    items: { slug: string; quantity: number; size?: string; color?: string; image?: string }[]
    discountCode?: string
    shopSlug?: string
    isUS?: boolean
    marketingOptIn?: boolean
  }

  // Detect US visitors from Vercel's geo header so every storefront gets it; the body flag is a fallback for local dev
  const ipCountry = request.headers.get('x-vercel-ip-country')
  const isUS = ipCountry ? ipCountry === 'US' : !!bodyIsUS

  if (!items?.length) {
    return Response.json({ error: 'Cart is empty' }, { status: 400 })
  }

  const resolvedItems = await Promise.all(items.map(async (item) => {
    let name: string, price: string, images: string[]
    const dbProduct = await prisma.merchProduct.findUnique({ where: { slug: item.slug } })
    // Magari's launch lineup is only a stand-in until its products exist in the dashboard
    const staticProduct = findStaticProduct(item.slug) ?? (dbProduct ? null : magariProducts.find(p => p.slug === item.slug) ?? null)
    if (staticProduct) {
      name = staticProduct.name
      price = staticProduct.price
      images = staticProduct.images
    } else {
      if (!dbProduct) throw new Error(`Product not found: ${item.slug}`)
      name = dbProduct.name
      price = dbProduct.price
      images = JSON.parse(dbProduct.images || '[]') as string[]
    }
    const priceUsd = dbProduct?.priceUsd ?? (staticProduct && 'priceUsd' in staticProduct ? staticProduct.priceUsd ?? 0 : 0)
    const unitAmountCad = Math.round(parseFloat(price.replace(/[^0-9.]/g, '')) * 100)
    // Use variant-specific image from cart if provided, otherwise fall back to product images
    const displayImages = item.image ? [item.image] : images
    return { name, images: displayImages, item, unitAmountCad, priceUsd }
  }))

  // Charge in USD only when every item has a USD price — otherwise a CAD amount would be billed as USD
  const useUSD = isUS && resolvedItems.every(r => r.priceUsd > 0)
  const currency = useUSD ? 'usd' : 'cad'
  const pricedItems = resolvedItems.map(r => ({ ...r, unitAmount: useUSD ? r.priceUsd : r.unitAmountCad }))

  const lineItems = pricedItems.map(({ name, images, item, unitAmount }) => {
    const meta = [item.size, item.color].filter(Boolean).join(' / ')
    return {
      price_data: {
        currency,
        product_data: {
          name: meta ? `${name} — ${meta}` : name,
          images: images.slice(0, 1),
        },
        unit_amount: unitAmount,
      },
      quantity: item.quantity,
    }
  })

  const origin = request.headers.get('origin') || request.headers.get('referer') || ''
  const baseUrl = origin
    ? new URL(origin).origin
    : (process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000')

  const host = new URL(baseUrl).hostname
  const refererPath = request.headers.get('referer') || ''
  const shopSlug = bodyShopSlug || (
    host.startsWith('the1982.') ? 'the-1982'
    : host.startsWith('nomo-nomo.') ? 'nomo-nomo'
    : refererPath.includes('/shop/boasty-collective') ? 'boasty-collective'
    : refererPath.includes('/shop/nomo-nomo') ? 'nomo-nomo'
    : refererPath.includes('/shop/the-1982') ? 'the-1982'
    : refererPath.includes('/shop/bar-bravo') ? 'bar-bravo'
    : refererPath.includes('/shop/sapperton-scrapper') ? 'sapperton-scrapper'
    : refererPath.includes('/shop/magari') ? 'magari'
    : refererPath.includes('/shop/little-flower') ? 'little-flower'
    : refererPath.includes('/shop/belli') ? 'belli'
    : 'lunch-lady'
  )

  const shippingCents = isUS ? US_SHIPPING_CENTS : (CANADA_SHIPPING_CENTS[shopSlug] ?? 1000)

  // Auto-apply active shop sale
  let saleDiscountCents = 0
  const saleShop = await prisma.shop.findUnique({ where: { slug: shopSlug } })
  if (saleShop) {
    const activeSale = await prisma.shopSale.findFirst({ where: { shopId: saleShop.id, active: true } })
    if (activeSale) {
      const orderTotalCents = pricedItems.reduce((sum, { item, unitAmount }) => sum + unitAmount * item.quantity, 0)
      const slugsInCart = pricedItems.map(({ item }) => item.slug)
      const saleSlugs: string[] = JSON.parse(activeSale.productSlugs || '[]')
      const appliesToCart = activeSale.scope === 'cart' || saleSlugs.length === 0
      const appliesToSomething = appliesToCart || slugsInCart.some(s => saleSlugs.includes(s))
      if (appliesToSomething) {
        if (activeSale.scope === 'cart' || saleSlugs.length === 0) {
          saleDiscountCents = activeSale.type === 'percentage'
            ? Math.round(orderTotalCents * activeSale.value / 100)
            : Math.min(activeSale.value, orderTotalCents)
        } else {
          // Per-product: sum discount only on matching items
          for (const { item, unitAmount } of pricedItems) {
            if (saleSlugs.includes(item.slug)) {
              const itemTotal = unitAmount * item.quantity
              saleDiscountCents += activeSale.type === 'percentage'
                ? Math.round(itemTotal * activeSale.value / 100)
                : Math.min(activeSale.value, itemTotal)
            }
          }
        }
      }
    }
  }

  // Validate and apply discount code
  let discountAmountCents = 0
  let discountId: string | null = null
  if (discountCode) {
    const orderTotalCents = pricedItems.reduce((sum, { item, unitAmount }) => sum + unitAmount * item.quantity, 0)
    const shop = await prisma.shop.findUnique({ where: { slug: shopSlug } })
    if (shop) {
      const discount = await prisma.discountCode.findUnique({
        where: { shopId_code: { shopId: shop.id, code: discountCode.toUpperCase() } },
      })
      if (discount && discount.active &&
        (!discount.expiresAt || discount.expiresAt > new Date()) &&
        (discount.maxUses === null || discount.usedCount < discount.maxUses) &&
        orderTotalCents >= discount.minOrderAmount) {
        discountId = discount.id
        discountAmountCents = discount.type === 'percentage'
          ? Math.round(orderTotalCents * discount.value / 100)
          : Math.min(discount.value, orderTotalCents)
      }
    }
  }

  // Build final line items with any discounts as negative items
  const finalLineItems = [...lineItems]
  if (saleDiscountCents > 0) {
    finalLineItems.push({
      price_data: {
        currency,
        product_data: { name: `Sale Discount`, images: [] },
        unit_amount: -saleDiscountCents,
      },
      quantity: 1,
    })
  }
  if (discountAmountCents > 0) {
    finalLineItems.push({
      price_data: {
        currency,
        product_data: { name: `Promo (${discountCode!.toUpperCase()})`, images: [] },
        unit_amount: -discountAmountCents,
      },
      quantity: 1,
    })
  }

  // Pass shop slug + item details as metadata so success page can create the DB order
  const cartMeta = pricedItems.map(({ name, item, unitAmount }) => ({
    name,
    slug: item.slug,
    quantity: item.quantity,
    price: unitAmount,
    size: item.size ?? null,
    color: item.color ?? null,
  }))

  // Check if this shop has a connected Stripe account (e.g. Fat Rabbit)
  const shopRecord = saleShop ?? await prisma.shop.findUnique({ where: { slug: shopSlug } })
  const connectedAccountId = shopRecord?.stripeAccountId ?? null

  // Calculate platform fee if routing to a connected account:
  // cost of all items + shipping + $5/item fulfillment
  let applicationFeeAmount: number | undefined
  if (connectedAccountId) {
    const slugs = pricedItems.map(({ item }) => item.slug).filter(Boolean)
    const costs = slugs.length > 0
      ? await prisma.merchProduct.findMany({ where: { slug: { in: slugs } }, select: { slug: true, cost: true } })
      : []
    const costMap = Object.fromEntries(costs.map(p => [p.slug, p.cost]))
    const totalCostCents = pricedItems.reduce((sum, { item }) => sum + (costMap[item.slug] ?? 0) * item.quantity, 0)
    const totalItems = pricedItems.reduce((sum, { item }) => sum + item.quantity, 0)
    const fulfillmentCents = totalItems * 500 // $5 per item
    applicationFeeAmount = totalCostCents + shippingCents + fulfillmentCents
  }

  const visitor = readMetaVisitor(request) // null unless the shopper agreed to tracking

  const sessionParams: Parameters<typeof stripe.checkout.sessions.create>[0] = {
    payment_method_types: ['card'],
    line_items: finalLineItems,
    mode: 'payment',
    success_url: `${baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}&shop=${shopSlug}`,
    cancel_url: `${baseUrl}/shop/${shopSlug}/cart`,
    shipping_address_collection: {
      allowed_countries: ['US', 'CA'],
    },
    shipping_options: [
      {
        shipping_rate_data: {
          type: 'fixed_amount',
          fixed_amount: { amount: shippingCents, currency },
          display_name: 'Standard Shipping',
          delivery_estimate: {
            minimum: { unit: 'business_day', value: 5 },
            maximum: { unit: 'business_day', value: 10 },
          },
        },
      },
    ],
    ...(connectedAccountId ? {
      payment_intent_data: { application_fee_amount: applicationFeeAmount },
      automatic_tax: { enabled: true },
    } : {}),
    metadata: {
      shopSlug,
      ...packCart(cartMeta),
      ...(discountId ? { discountId } : {}),
      ...(marketingOptIn === true ? { marketingOptIn: 'yes' } : {}),
      ...(visitor ? { metaAgent: visitor.agent, metaIp: visitor.ip, metaFbp: visitor.fbp, metaFbc: visitor.fbc } : {}),
    },
  }

  const sessionOptions = connectedAccountId ? { stripeAccount: connectedAccountId } : undefined
  const session = await stripe.checkout.sessions.create(sessionParams, sessionOptions)

  // Increment usage count
  if (discountId) {
    await prisma.discountCode.update({
      where: { id: discountId },
      data: { usedCount: { increment: 1 } },
    })
  }

  return Response.json({ url: session.url })
}
