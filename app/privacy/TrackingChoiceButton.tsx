'use client'

import { useSyncExternalStore } from 'react'
import { getTrackingChoice, onTrackingChoice, setTrackingChoice } from '@/lib/tracking'

export function TrackingChoiceButton() {
  const choice = useSyncExternalStore(onTrackingChoice, getTrackingChoice, () => null)
  const allowed = choice === 'yes'
  return (
    <p>
      Ad tracking is currently <strong>{allowed ? 'on' : 'off'}</strong> in this browser.{' '}
      <button
        type="button"
        onClick={() => setTrackingChoice(allowed ? 'no' : 'yes')}
        style={{ padding: '6px 12px', border: '1px solid #111', borderRadius: 6, background: '#fff', color: '#111', fontWeight: 600, cursor: 'pointer' }}
      >
        Turn {allowed ? 'off' : 'on'}
      </button>
    </p>
  )
}
