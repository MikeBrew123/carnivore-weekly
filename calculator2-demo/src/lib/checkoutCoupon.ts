/**
 * Discount code that arrived in the landing URL (?coupon=WEEK1-XXXXX from the
 * day-7 email, ?coupon=ETSY50 from an Etsy card, a gift code from a gift page).
 *
 * Phase 1 (Brew, 2026-12-11): the $29 buttons go straight to Stripe, so there is
 * no payment window left to read the URL. The code is kept for this tab in
 * sessionStorage (survives a reload and a re-run of the calculator) and sent with
 * the checkout. A code that turns out to be expired is cleared, so the next click
 * is a plain $29 checkout instead of the same error again.
 */

const STORAGE_KEY = 'cw_checkout_coupon'
const CODE_PATTERN = /^[A-Z0-9-]{3,40}$/

function clean(raw: string | null | undefined): string | null {
  if (!raw) return null
  const code = raw.trim().toUpperCase()
  return CODE_PATTERN.test(code) ? code : null
}

/** Read ?coupon= once on arrival and remember it for this tab. */
export function captureLandingCoupon(): string | null {
  try {
    const fromUrl = clean(new URLSearchParams(window.location.search).get('coupon'))
    if (fromUrl) {
      sessionStorage.setItem(STORAGE_KEY, fromUrl)
      return fromUrl
    }
  } catch { /* storage blocked: fall through */ }
  return getStoredCoupon()
}

export function getStoredCoupon(): string | null {
  try {
    return clean(sessionStorage.getItem(STORAGE_KEY))
  } catch {
    return null
  }
}

export function clearStoredCoupon(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch { /* nothing to clear */ }
}

/** WEEK1- codes are the 48-hour day-7 codes; their expiry note says so. */
export function isTimedCode(code: string | null | undefined): boolean {
  return !!code && /^WEEK1-/i.test(code)
}
