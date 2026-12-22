import { marketingConsentText } from '@/lib/marketing'

interface MarketingOptInProps {
  shopSlug: string
  checked: boolean
  onChange: (checked: boolean) => void
}

/** Starts unticked: consent only counts if the shopper gives it. Inherits the cart's font and colour. */
export function MarketingOptIn({ shopSlug, checked, onChange }: MarketingOptInProps) {
  return (
    <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, margin: '16px 0', fontSize: 13, lineHeight: 1.5, textAlign: 'left', textTransform: 'none', letterSpacing: 'normal', cursor: 'pointer' }}>
      <input
        type="checkbox"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
        style={{ width: 16, height: 16, margin: '2px 0 0', flexShrink: 0, cursor: 'pointer' }}
      />
      <span>{marketingConsentText(shopSlug)}</span>
    </label>
  )
}
