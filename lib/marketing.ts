// Wording shown beside the marketing tick box. The exact text is stored with
// each consent as proof of what the shopper agreed to, so the cart and the
// server must both build it here.
const SHOP_NAMES: Record<string, string> = {
  'bar-bravo': 'Bar Bravo',
  belli: 'Belli',
  'boasty-collective': 'Boasty Collective',
  'fat-rabbit': 'Fat Rabbit',
  'little-flower': 'Little Flower Academy',
  'lunch-lady': 'Lunch Lady',
  magari: 'Magari',
  'nomo-nomo': 'Nomo Nomo',
  'sapperton-scrapper': 'Sapperton Scrapper',
  'the-1982': 'The 1982',
}

export function marketingConsentText(shopSlug: string): string {
  const senders = SHOP_NAMES[shopSlug] ? `${SHOP_NAMES[shopSlug]} and Merch Beast` : 'Merch Beast'
  return `Email me about new drops and offers from ${senders}. You can unsubscribe anytime.`
}
