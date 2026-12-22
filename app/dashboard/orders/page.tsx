'use client'

import { useEffect, useState } from 'react'
import { Order } from '@/types'
import { formatCurrency } from '@/lib/utils'

const STATUS_LABELS: Record<string, string> = {
  paid: 'Unfulfilled',
  'in-production': 'In Production',
  shipped: 'Shipped',
  fulfilled: 'Fulfilled',
  refunded: 'Refunded',
}

function StatusBadge({ status }: { status: string }) {
  const label = STATUS_LABELS[status] ?? status
  const key = status === 'paid' ? 'unfulfilled' : status.toLowerCase().replace(/\s+/g, '-')
  return <span className={`db-badge db-badge-${key}`}>{label}</span>
}

// Paid, not yet shipped, and not already in Chit Chats
function canSend(order: any) {
  return ['paid', 'in-production'].includes(order.status) && !order.chitchatsId
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [shopFilter, setShopFilter] = useState('all')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [sendProgress, setSendProgress] = useState<string | null>(null)
  const [sendSummary, setSendSummary] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/orders').then((r) => r.json()).then((data) => {
      setOrders(data)
      setLoading(false)
    })
  }, [])

  const shops = Array.from(new Set(orders.map(o => o.shopSlug).filter(Boolean))).sort()
  const filtered = shopFilter === 'all' ? orders : orders.filter(o => o.shopSlug === shopFilter)

  const unfulfilled = filtered.filter(o => o.status === 'paid' && canSend(o))
  const allSelected = unfulfilled.length > 0 && unfulfilled.every(o => selected.has(o.id))
  const toSend = filtered.filter(o => selected.has(o.id) && canSend(o))

  function toggleSelected(orderId: string) {
    setSelected(prev => {
      const next = new Set(prev)
      if (!next.delete(orderId)) next.add(orderId)
      return next
    })
  }

  // One at a time, so a bad order only fails itself. Orders that fail stay selected for another try.
  async function sendToChitChats() {
    let sent = 0
    let test = false
    setSendSummary(null)
    for (const [idx, { id }] of toSend.entries()) {
      setSendProgress(`Sending ${idx + 1} of ${toSend.length}…`)
      const res = await fetch(`/api/orders/${id}/chitchats`, { method: 'POST' }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (res?.ok && data) {
        sent++
        test = data.test
        setOrders(prev => prev.map(o => o.id === id
          ? { ...o, _sendError: null, ...(data.test ? { _testSent: true } : { chitchatsId: data.chitchatsId, trackingUrl: data.trackingUrl }) }
          : o
        ))
        setSelected(prev => new Set([...prev].filter(s => s !== id)))
      } else {
        setOrders(prev => prev.map(o => o.id === id ? { ...o, _sendError: data?.error ?? 'Could not reach the server' } : o))
      }
    }
    const failed = toSend.length - sent
    setSendProgress(null)
    setSendSummary(`${sent} sent${test ? ' to the test site' : ''}${failed ? `, ${failed} not sent` : ''}`)
  }

  async function fetchAddress(orderId: string) {
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, _fetchingAddress: true, _error: null } : o))
    try {
      const res = await fetch(`/api/orders/${orderId}/fetch-address`, { method: 'POST' })
      const data = await res.json()
      if (res.ok) {
        setOrders(prev => prev.map(o => o.id === orderId ? { ...o, shippingAddress: data.shippingAddress, _fetchingAddress: false } : o))
      } else {
        setOrders(prev => prev.map(o => o.id === orderId ? { ...o, _fetchingAddress: false, _error: data.error } : o))
      }
    } catch {
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, _fetchingAddress: false } : o))
    }
  }

  async function resendNotification(orderId: string) {
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, _resending: true, _resendResult: null } : o))
    try {
      const res = await fetch(`/api/orders/${orderId}/resend-notification`, { method: 'POST' })
      const data = await res.json()
      setOrders(prev => prev.map(o => o.id === orderId
        ? { ...o, _resending: false, _resendResult: res.ok ? 'sent' : (data.errors?.[0] ?? 'error') }
        : o
      ))
    } catch {
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, _resending: false, _resendResult: 'error' } : o))
    }
  }

  async function updateStatus(orderId: string, prevStatus: string, newStatus: string) {
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: newStatus } : o))
    const res = await fetch(`/api/orders/${orderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus }),
    }).catch(() => null)
    if (!res || !res.ok) {
      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: prevStatus } : o))
    }
  }

  if (loading) {
    return (
      <>
        <div className="db-sec-head">
          <span className="num">[ 02 ]</span>
          <span className="label">Orders</span>
          <span className="spacer" />
          <span>Loading…</span>
        </div>
        <div className="db-content">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="db-skeleton" style={{ height: 48, marginBottom: 8 }} />
          ))}
        </div>
      </>
    )
  }

  return (
    <>
      <div className="db-sec-head">
        <span className="num">[ 02 ]</span>
        <span className="label">Orders</span>
        <span className="spacer" />
        {sendSummary && <span role="status" style={{ whiteSpace: 'nowrap' }}>{sendSummary}</span>}
        {(toSend.length > 0 || sendProgress) && (
          <button className="db-fulfill-btn mark" onClick={sendToChitChats} disabled={!!sendProgress}>
            {sendProgress ?? `Send ${toSend.length} to Chit Chats`}
          </button>
        )}
        <select
          value={shopFilter}
          onChange={e => { setShopFilter(e.target.value); setSelected(new Set()) }}
          disabled={!!sendProgress}
          style={{
            fontSize: 11, fontFamily: 'monospace', padding: '4px 8px',
            background: 'var(--paper)', color: 'var(--ink)', border: '1px solid var(--ink-mute)',
            borderRadius: 4, cursor: 'pointer',
          }}
        >
          <option value="all">All Shops</option>
          {shops.map(s => (
            <option key={s} value={s}>{s.replace(/-/g, ' ')}</option>
          ))}
        </select>
        <span>{filtered.length}&nbsp;{shopFilter === 'all' ? 'total' : 'orders'}</span>
        <span className="blink" />
      </div>

      <div className="db-content">
        {filtered.length === 0 ? (
          <div className="db-card">
            <div className="db-empty">
              <p className="db-empty-tag">No orders yet</p>
              <p className="db-empty-headline">Standing By</p>
            </div>
          </div>
        ) : (
          <div className="db-card">
            <div className="db-table-wrap">
              <table className="db-table">
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Select all unfulfilled orders"
                        title="Select all unfulfilled orders"
                        checked={allSelected}
                        disabled={unfulfilled.length === 0 || !!sendProgress}
                        onChange={() => setSelected(allSelected ? new Set() : new Set(unfulfilled.map(o => o.id)))}
                      />
                    </th>
                    <th>Order ID</th>
                    {shopFilter === 'all' && <th>Shop</th>}
                    <th>Customer</th>
                    <th>Items</th>
                    <th>Ship To</th>
                    <th>Shipping</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th>Tracking</th>
                    <th>Fulfillment</th>
                    <th>Notify</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((order) => (
                    <tr key={order.id}>
                      <td>
                        {canSend(order) && (
                          <input
                            type="checkbox"
                            aria-label={`Select order from ${order.customer?.name}`}
                            checked={selected.has(order.id)}
                            disabled={!!sendProgress}
                            onChange={() => toggleSelected(order.id)}
                          />
                        )}
                      </td>
                      <td className="mono">{order.id.slice(0, 8)}…</td>
                      {shopFilter === 'all' && <td style={{ fontSize: 12, textTransform: 'capitalize' }}>{order.shopSlug?.replace(/-/g, ' ') || '—'}</td>}
                      <td className="strong">
                        {order.customer?.name}
                        <br />
                        <span style={{ fontWeight: 400, fontSize: 11, color: 'var(--ink-mute)' }}>
                          {order.customer?.email}
                        </span>
                      </td>
                      <td style={{ minWidth: 200 }}>
                        {/* One block per item: name and quantity, with its size and colour underneath */}
                        <div style={{ display: 'grid', gap: 10 }}>
                          {order.items?.map((i: any, idx: number) => (
                            <div key={i.id ?? idx} style={idx > 0 ? { borderTop: '1px solid var(--ink-mute)', paddingTop: 10 } : undefined}>
                              <div>
                                {i.product?.name}
                                <span style={{ marginLeft: 6, color: 'var(--ink-mute)' }}>×{i.quantity}</span>
                              </div>
                              {(i.size || i.color) && (
                                <div style={{ fontSize: 11, fontFamily: 'monospace', marginTop: 3, color: 'var(--neon)' }}>
                                  {[i.size && `Size ${i.size}`, i.color].filter(Boolean).join(' · ')}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                        {order._sendError && (
                          <p style={{ fontSize: 11, marginTop: 8, whiteSpace: 'pre-line', color: '#ff5050' }}>{order._sendError}</p>
                        )}
                      </td>
                      <td style={{ fontSize: 12 }}>
                        {order.shippingAddress
                          ? <span style={{ color: 'inherit' }}>{order.shippingAddress}</span>
                          : <button
                              className="db-fulfill-btn mark"
                              style={{ fontSize: 9 }}
                              onClick={() => fetchAddress(order.id)}
                              disabled={order._fetchingAddress}
                            >
                              {order._fetchingAddress ? '…' : 'Fetch from Stripe'}
                            </button>
                        }
                      </td>
                      <td style={{ fontSize: 12 }}>{order.shippingTotal != null ? formatCurrency(order.shippingTotal) : <span style={{ color: 'var(--ink-mute)' }}>—</span>}</td>
                      <td className="strong">{formatCurrency(order.total)}</td>
                      <td><StatusBadge status={order.status} /></td>
                      <td style={{ fontSize: 12 }}>
                        {order.trackingUrl
                          ? <a href={order.trackingUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--neon)', textDecoration: 'none', fontFamily: 'monospace', fontSize: 11 }}>{order.chitchatsId}</a>
                          : <span style={{ color: 'var(--ink-mute)' }}>{order.chitchatsId ?? (order._testSent ? 'Test sent ✓' : '—')}</span>}
                      </td>
                      <td>
                        <select
                          value={order.status}
                          onChange={e => updateStatus(order.id, order.status, e.target.value)}
                          style={{
                            fontSize: 11, fontFamily: 'monospace', padding: '4px 6px',
                            background: 'var(--paper)', color: 'var(--ink)', border: '1px solid var(--ink-mute)',
                            borderRadius: 4, cursor: 'pointer',
                          }}
                        >
                          <option value="paid">Unfulfilled</option>
                          <option value="in-production">In Production</option>
                          <option value="shipped">Shipped</option>
                          <option value="fulfilled">Fulfilled</option>
                          <option value="refunded">Refunded</option>
                        </select>
                      </td>
                      <td>
                        <button
                          className="db-fulfill-btn mark"
                          style={{ fontSize: 9 }}
                          onClick={() => resendNotification(order.id)}
                          disabled={order._resending}
                        >
                          {order._resending ? '…' : '✉ Resend'}
                        </button>
                        {order._resendResult && (
                          <p style={{ fontSize: 9, marginTop: 3, color: order._resendResult === 'sent' ? '#4ade80' : '#ff5050' }}>
                            {order._resendResult === 'sent' ? 'Sent ✓' : order._resendResult}
                          </p>
                        )}
                      </td>
                      <td>{new Date(order.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
