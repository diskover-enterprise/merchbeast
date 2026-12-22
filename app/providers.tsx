'use client'

import { SessionProvider } from 'next-auth/react'
import { CartProvider } from './cart-context'
import { Tracking } from '@/components/analytics/Tracking'

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <CartProvider>
        {children}
        <Tracking />
      </CartProvider>
    </SessionProvider>
  )
}
