import type { Metadata } from 'next'
import { TrackingChoiceButton } from './TrackingChoiceButton'

export const metadata: Metadata = {
  title: 'Privacy Policy — Merch Beast',
  description: 'What Merch Beast collects when you shop, why, and who it is shared with.',
}

const CONTACT = 'team@merchbeast.shop'

export default function PrivacyPage() {
  return (
    <main className="privacy">
      <style>{`
        .privacy { max-width: 680px; margin: 0 auto; padding: 64px 24px 96px; background: #fff; color: #222; font-family: system-ui, sans-serif; font-size: 16px; line-height: 1.65; }
        .privacy h1 { font-size: 34px; font-weight: 700; line-height: 1.2; margin-bottom: 8px; }
        .privacy h2 { font-size: 20px; font-weight: 700; margin: 36px 0 8px; }
        .privacy p { margin: 0 0 12px; }
        .privacy ul { list-style: disc; padding-left: 22px; margin: 0 0 12px; }
        .privacy li { margin-bottom: 6px; }
        .privacy a { text-decoration: underline; }
        body { background: #fff; }
      `}</style>
      <h1>Privacy Policy</h1>
      <p>Last updated December 22, 2026</p>
      <p>Merch Beast runs the online merch shops on this site for restaurants and other brands. This page covers all of them.</p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Orders:</strong> your name, email, shipping address and what you bought. Stripe takes your payment; we never see or store your full card number.</li>
        <li><strong>Email sign-ups:</strong> if you tick the marketing box in the cart, we record that you agreed, when, and the wording you agreed to.</li>
        <li><strong>Site use:</strong> counts of page views, and your approximate country so we can show the right currency.</li>
        <li><strong>Your cart:</strong> kept in your own browser until you check out.</li>
      </ul>

      <h2>Ad tracking, only if you allow it</h2>
      <p>If you choose “Allow”, we use the Meta Pixel and Meta’s Conversions API to measure our ads and show relevant ones on Facebook and Instagram. Some shops may also use Google Tag Manager. We tell Meta which products you view, add to your cart and buy, along with your IP address, browser type, Meta’s cookie IDs and, when you buy, your email, postal code and country in scrambled (hashed) form.</p>
      <p>If you choose “No thanks”, none of this loads or is sent.</p>
      <TrackingChoiceButton />

      <h2>Who we share it with</h2>
      <ul>
        <li>The restaurant or brand whose shop you bought from, so it can see its orders.</li>
        <li>Companies that help us run the shops: Stripe (payments), Chit Chats and postal carriers (shipping), Resend (email), and Vercel (hosting and site statistics).</li>
        <li>Meta and Google, only as described above.</li>
      </ul>
      <p>Some of these companies store information outside Canada, including in the United States. We don’t sell your information for money.</p>

      <h2>Your choices</h2>
      <p>You can unsubscribe from marketing emails at any time. You can also ask to see, correct or delete your information, though we may need to keep order records for tax and accounting.</p>

      <h2>Contact</h2>
      <p>Email the person responsible for privacy at Merch Beast: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
    </main>
  )
}
