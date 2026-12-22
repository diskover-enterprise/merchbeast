import Stripe from 'stripe'
import { prisma } from '@/lib/prisma'
import { createOrderFromSession, getPurchase } from '@/lib/orders'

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

  try {
    const orderId = await createOrderFromSession(session)
    return Response.json({ ok: true, orderId, purchase: getPurchase(session) })
  } catch (e) {
    console.error('[create-from-stripe]', sessionId, e)
    return Response.json({ error: 'Could not save the order' }, { status: 500 })
  }
}
