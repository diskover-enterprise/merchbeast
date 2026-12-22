// Meta Conversions API: sends pixel events from the server, where ad blockers can't stop them.
// Docs: https://developers.facebook.com/docs/marketing-api/conversions-api
import { createHash } from 'crypto'
import { NextRequest } from 'next/server'

type Visitor = { agent: string; ip?: string; fbp?: string; fbc?: string }

type MetaEvent = {
  name: string
  id: string // must match the browser pixel's eventID so Meta counts the pair once
  time: number // unix seconds
  url: string
  customData?: Record<string, unknown>
  user: {
    agent: string
    ip?: string | null
    fbp?: string | null
    fbc?: string | null
    email?: string | null
    postalCode?: string | null
    country?: string | null
  }
}

/** Who is browsing, or null unless they agreed to tracking. */
export function readMetaVisitor(request: Request): Visitor | null {
  // Headers only: passing the request itself would use up its body
  const { cookies } = new NextRequest(request.url, { headers: request.headers })
  const agent = request.headers.get('user-agent')
  if (cookies.get('mb_tracking')?.value !== 'yes' || !agent) return null
  const short = (value?: string) => value && value.length <= 500 ? value : undefined // Stripe metadata limit
  return {
    agent: agent.slice(0, 500),
    ip: short(request.headers.get('x-forwarded-for')?.split(',')[0].trim()),
    fbp: short(cookies.get('_fbp')?.value),
    fbc: short(cookies.get('_fbc')?.value),
  }
}

const hash = (value?: string | null) =>
  value ? createHash('sha256').update(value.trim().toLowerCase()).digest('hex') : undefined

function normalizePostalCode(code?: string | null, country?: string | null) {
  const compact = code?.replace(/[\s-]/g, '')
  return country === 'US' ? compact?.slice(0, 5) : compact
}

/** Never throws: a tracking problem must not get in the way of an order. */
export async function sendMetaEvent({ name, id, time, url, customData, user }: MetaEvent): Promise<void> {
  const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID
  const token = process.env.META_CAPI_TOKEN
  if (!pixelId || !token) return

  try {
    const res = await fetch(`https://graph.facebook.com/v27.0/${pixelId}/events`, {
      method: 'POST',
      signal: AbortSignal.timeout(5_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        access_token: token,
        // Set while testing to see events under "Test events" in Events Manager
        test_event_code: process.env.META_TEST_EVENT_CODE || undefined,
        data: [{
          event_name: name,
          event_id: id,
          event_time: time,
          event_source_url: url,
          action_source: 'website',
          custom_data: customData,
          user_data: {
            client_user_agent: user.agent,
            client_ip_address: user.ip || undefined,
            fbp: user.fbp || undefined,
            fbc: user.fbc || undefined,
            em: hash(user.email),
            zp: hash(normalizePostalCode(user.postalCode, user.country)),
            country: hash(user.country),
          },
        }],
      }),
    })
    if (!res.ok) console.error(`[meta-capi] ${name} rejected:`, res.status, (await res.text()).slice(0, 300))
  } catch (e) {
    console.error(`[meta-capi] ${name} failed:`, e instanceof Error ? e.message : e)
  }
}
