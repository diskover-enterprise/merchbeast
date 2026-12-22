import { prisma } from '@/lib/prisma'
import { resend } from '@/lib/resend'
import { buildConfirmEmail } from '@/emails/confirmEmail'
import { createSignupToken, verifySignupToken } from '@/lib/session-cookie'
import bcrypt from 'bcryptjs'

// Fixed rather than taken from the request, so a forged Host or Origin header
// can't point the emailed link at another site.
const SITE_URL = process.env.NODE_ENV === 'production' ? 'https://merchbeast.shop' : 'http://localhost:3000'

const ACCOUNT_EXISTS = 'An account with this email already exists'

// Accounts share a Customer row with past guest orders, so the email has to be
// proven before a password is set. Step 1 emails a link, step 2 uses it.
export async function POST(req: Request) {
  if (!process.env.NEXTAUTH_SECRET) {
    console.error('[account/signup] NEXTAUTH_SECRET is not set, refusing signups')
    return Response.json({ error: 'Signup is not available right now' }, { status: 500 })
  }

  const body = await req.json()
  return body.token === undefined ? sendLink(body) : createAccount(body)
}

async function sendLink(body: { email?: unknown }) {
  const email = typeof body.email === 'string' ? body.email.trim() : ''
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
    return Response.json({ error: 'Enter a valid email address' }, { status: 400 })
  }

  const existing = await prisma.customer.findUnique({ where: { email } })
  if (existing?.passwordHash) return Response.json({ error: ACCOUNT_EXISTS }, { status: 409 })

  // In the fragment, so the token stays out of server logs
  const { subject, html } = buildConfirmEmail(`${SITE_URL}/account/signup#token=${createSignupToken(email)}`)
  const { error } = await resend.emails.send({
    from: `Merch Beast <orders@${process.env.RESEND_FROM_DOMAIN ?? 'resend.dev'}>`,
    to: email,
    subject,
    html,
  })
  if (error) {
    console.error('[account/signup] could not send confirmation email:', error.message)
    return Response.json({ error: 'We could not send the email. Please try again.' }, { status: 502 })
  }

  return Response.json({ sent: true })
}

async function createAccount(body: { token?: unknown; name?: unknown; password?: unknown }) {
  const { token, password } = body
  const name = typeof body.name === 'string' ? body.name.trim() : ''

  const email = typeof token === 'string' ? verifySignupToken(token) : null
  if (!email) {
    return Response.json({ error: 'This link is invalid or has expired. Please sign up again.' }, { status: 400 })
  }
  if (!name || typeof password !== 'string' || !password) {
    return Response.json({ error: 'All fields are required' }, { status: 400 })
  }
  if (password.length < 8) {
    return Response.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  }

  const existing = await prisma.customer.findUnique({ where: { email } })
  if (existing?.passwordHash) return Response.json({ error: ACCOUNT_EXISTS }, { status: 409 })

  const passwordHash = await bcrypt.hash(password, 10)
  const customer = await prisma.customer.upsert({
    where: { email },
    update: { name, passwordHash },
    create: { name, email, passwordHash },
  })

  return Response.json({ id: customer.id, name: customer.name, email: customer.email }, { status: 201 })
}
