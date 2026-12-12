/**
 * Direct checkout (Phase 1, Brew + Gemini audit, 2026-12-11).
 *
 * The $29 buttons used to open a payment window (email, coupon field, Pay). Of 17
 * readers who opened it in 60 days, 7 reached Stripe. This hook does the same
 * server call the window did, straight from the button:
 *   - the Step 1 email is used (the window prefilled it anyway);
 *   - a code from the landing URL is checked first; an expired one is cleared and
 *     reported, and the reader clicks again for a plain $29 checkout;
 *   - with no code, the server turns on Stripe's own promo box
 *     (allow_promotion_codes), so a typed ETSY50 still works there;
 *   - the server's refusals (under 18, a calorie target we will not compute, an
 *     unresolved goal conflict) come back as a message shown beside the button.
 *     Those checks stay on the server; nothing here decides eligibility.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useFormStore } from '../stores/formStore'
import { acquisitionCheckoutFields, acquisitionGaParams } from '../lib/acquisitionSource'
import { clearStoredCoupon, getStoredCoupon, isTimedCode } from '../lib/checkoutCoupon'

const API = 'https://carnivore-report-api-production.iambrew.workers.dev'
const PRICE_CENTS = 2900
const TIER_ID = 'bundle'
const TIER_TITLE = 'Your Full 30-Day Plan'
const REDIRECT_FALLBACK_MS = 400

export const CHECKOUT_COPY = {
  savedCode: 'Your discount code is saved and will apply at checkout.',
  savedWithPrice: (code: string, cents: number) =>
    `Your discount code (${code}) is saved. Your price at checkout is $${(cents / 100).toFixed(2)}.`,
  expiredTimed: 'That 48-hour code has expired. Click below to continue at the regular $29 price.',
  expiredOther: 'That discount code is no longer valid. Click below to continue at the regular $29 price.',
  under18: 'This calculator is designed for adults 18 and over, so this plan is not available. You have not been charged.',
  // Plain-English wording (Gemini audit, 2026-12-12). The server still decides.
  // Sarah's final wording, 2026-12-12.
  suppressed: 'Your daily calorie estimate is too low for a self-guided plan to be safe. '
    + 'Please work with your doctor or a dietitian instead. You have not been charged.',
  // The server's GOAL_CONFLICT_UNRESOLVED message is written for logs, not readers.
  goalConflict: 'Your main goal and the other reasons you picked don\'t match, so we can\'t set '
    + 'your calorie target yet. Tap "Start over" or "go back and edit" at the top of your results '
    + 'and pick one main goal. You have not been charged.',
  generic: 'We could not start checkout just now. Please try again in a moment. You have not been charged.',
}

export type CouponNote = { kind: 'saved' | 'expired'; text: string } | null

interface ValidCoupon { code: string; percent: number; amountOff: number }

async function checkCoupon(code: string): Promise<ValidCoupon | null | 'unreachable'> {
  try {
    const res = await fetch(`${API}/validate-coupon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    })
    if (res.status === 400) return null
    if (!res.ok) return 'unreachable'
    const data = await res.json()
    return { code: (data.code || code).toUpperCase(), percent: data.percent || 0, amountOff: data.amount_off || 0 }
  } catch {
    return 'unreachable'
  }
}

function discounted(c: ValidCoupon | null): number {
  if (!c) return PRICE_CENTS
  const afterPercent = Math.round(PRICE_CENTS * (1 - c.percent / 100))
  return Math.max(0, afterPercent - c.amountOff)
}

/** GA4 begin_checkout, sent as a beacon so a phone browser does not drop it on redirect. */
function sendBeginCheckout(priceCents: number, code: string | null, then: () => void) {
  let done = false
  const go = () => { if (!done) { done = true; then() } }
  if (window.gtag) {
    window.gtag('event', 'begin_checkout', {
      value: priceCents / 100,
      currency: 'USD',
      items: [{ item_id: TIER_ID, item_name: TIER_TITLE, price: priceCents / 100, quantity: 1 }],
      coupon: code || undefined,
      checkout_flow: 'direct',
      transport_type: 'beacon',
      event_callback: go,
      ...acquisitionGaParams(),
    })
  }
  setTimeout(go, window.gtag ? REDIRECT_FALLBACK_MS : 0)
}

export function useDirectCheckout(opts: { email: string; formData: Record<string, any> }) {
  const { sessionToken } = useFormStore()
  const [busySurface, setBusySurface] = useState<string | null>(null)
  const [error, setError] = useState<{ surface: string; text: string } | null>(null)
  const [couponNote, setCouponNote] = useState<CouponNote>(null)
  const busyRef = useRef(false)

  // Check a stored code as soon as results show, so the note beside the buttons
  // is true before anyone clicks.
  useEffect(() => {
    const code = getStoredCoupon()
    if (!code) return
    let live = true
    checkCoupon(code).then((r) => {
      if (!live) return
      if (r === null) {
        clearStoredCoupon()
        setCouponNote({ kind: 'expired', text: isTimedCode(code) ? CHECKOUT_COPY.expiredTimed : CHECKOUT_COPY.expiredOther })
      } else if (r === 'unreachable') {
        // Keep the code and the promise; the click re-checks it. No price shown,
        // because we do not know it.
        setCouponNote({ kind: 'saved', text: CHECKOUT_COPY.savedCode })
      } else {
        // Show the real price so a discounted reader is not put off by "for $29".
        setCouponNote({ kind: 'saved', text: CHECKOUT_COPY.savedWithPrice(r.code, discounted(r)) })
      }
    })
    return () => { live = false }
  }, [])

  // Back button from Stripe can restore this page from the browser cache with the
  // button still marked busy. Free it so the reader can click again.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) { busyRef.current = false; setBusySurface(null) }
    }
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [])

  const startCheckout = useCallback(async (surface: string) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusySurface(surface)
    setError(null)
    const stop = () => { busyRef.current = false; setBusySurface(null) }

    try {
      let coupon: ValidCoupon | null = null
      const code = getStoredCoupon()
      if (code) {
        const r = await checkCoupon(code)
        if (r === null) {
          // Expired or used: clear it and say so. The next click is a plain $29 checkout.
          clearStoredCoupon()
          setCouponNote({ kind: 'expired', text: isTimedCode(code) ? CHECKOUT_COPY.expiredTimed : CHECKOUT_COPY.expiredOther })
          stop()
          return
        }
        // Unreachable check: still send the code; the server validates it again.
        coupon = r === 'unreachable' ? { code, percent: 0, amountOff: 0 } : r
      }

      const finalPrice = discounted(coupon)
      const res = await fetch(`${API}/create-checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: opts.email,
          first_name: opts.formData.firstName || '',
          form_data: opts.formData,
          tier_id: TIER_ID,
          tier_title: TIER_TITLE,
          amount: finalPrice,
          original_amount: PRICE_CENTS,
          coupon_code: coupon?.code || null,
          discount_percent: coupon?.percent || 0,
          session_token: sessionToken,
          ...acquisitionCheckoutFields(),
        }),
      })

      if (!res.ok) {
        const body = await res.json().catch(() => ({} as any))
        const text = body.code === 'UNDER_18_NOT_SUPPORTED' ? CHECKOUT_COPY.under18
          : body.code === 'CALORIE_TARGET_SUPPRESSED' ? CHECKOUT_COPY.suppressed
          : body.code === 'GOAL_CONFLICT_UNRESOLVED' ? CHECKOUT_COPY.goalConflict
          : (res.status === 422 || res.status === 409) && body.message ? `${body.message} You have not been charged.`
          : CHECKOUT_COPY.generic
        setError({ surface, text })
        stop()
        return
      }

      const data = await res.json()
      const target: string | undefined = (finalPrice === 0 || data.amount === 0) ? data.checkout_url : data.url
      if (!target) {
        setError({ surface, text: CHECKOUT_COPY.generic })
        stop()
        return
      }
      // Read back by the purchase event after Stripe returns the reader. Stripe's own
      // total wins: when /validate-coupon was unreachable the code went to Stripe with
      // an unknown discount, so finalPrice would wrongly record $29.
      const chargedCents = typeof data.amount === 'number' ? data.amount : finalPrice
      localStorage.setItem('amountPaidCents', String(chargedCents))
      sendBeginCheckout(chargedCents, coupon?.code || null, () => { window.location.href = target })
    } catch {
      setError({ surface, text: CHECKOUT_COPY.generic })
      stop()
    }
  }, [opts.email, opts.formData, sessionToken])

  return { startCheckout, busySurface, error, couponNote }
}
