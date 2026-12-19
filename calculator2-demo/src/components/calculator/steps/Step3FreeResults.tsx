import { useEffect, useRef } from 'react'
import { FormData, MacroResults } from '../../../types/form'
import MacroPreview from '../../ui/MacroPreview'
import MicroSurvey from '../../ui/MicroSurvey'
import { useFormStore } from '../../../stores/formStore'
import { acquisitionGaParams } from '../../../lib/acquisitionSource'
import { ADULT_MIN_AGE, ADULT_ONLY_MESSAGE } from '../../../lib/calculations'
// @ts-ignore — shared plain-JS module, same pattern as api/goal-semantics.js
import { buildSampleDay, getDietSampleDay } from '../../../../../api/sample-day.js'
import { resolveGoal } from '../../../../../api/goal-semantics.js'
import type { CouponNote } from '../../../hooks/useDirectCheckout'

declare global {
  interface Window {
    gtag?: (...args: any[]) => void
  }
}

interface Step3FreeResultsProps {
  data: FormData
  macros: MacroResults | null
  onUpgrade: (surface?: string) => void
  onBack: () => void
  // True when the user already paid — CTAs continue to Step 4 instead of
  // opening the payment modal (CalculatorApp handles the routing)
  alreadyPaid?: boolean
  // Direct checkout (Phase 1, 2026-12-11): which button is opening Stripe, a
  // refusal or error to show beside the button that was clicked, and the note
  // about a saved or expired discount code.
  checkoutBusySurface?: string | null
  checkoutError?: { surface: string; text: string } | null
  couponNote?: CouponNote
}

// Map raw activity values to readable labels
const activityLabels: Record<string, string> = {
  'sedentary': 'Sedentary',
  'light': 'Lightly Active',
  'moderate': 'Moderately Active',
  'very': 'Very Active',
  // Step 2 saves 'extreme'; the old key 'extra' matched nothing, so these readers
  // saw the raw word. 'extra' kept for any stored session from before.
  'extreme': 'Extremely Active',
  'extra': 'Extremely Active'
}

// Map raw goal values to readable labels
const goalLabels: Record<string, string> = {
  'lose': 'Lose Fat',
  'maintain': 'Maintain',
  'gain': 'Build Muscle'
}

// Pescatarian card route: false = CW $29 30-day plan, true = PescoDial 7-day plan.
// Brew decides (Deck, 2026-12-10).
const PESCO_TO_PESCODIAL = false

// ── Diet-specific card copy ──
// Phase 1 copy (Sarah, 2026-12-11; Brew approves in the PR). The bridge card opens on
// the goal the reader just picked; "Your numbers are the easy part" is retired. Every
// line was checked against what the report actually contains:
//   - stall help is fat-loss only (calculator-api.js, Report #12 under goalKey 'lose'),
//     so only fat-loss readers are promised it; others get the week-by-week timeline
//   - no calorie figure on the final card: readers who declare a medicine or a heart
//     or blood-pressure condition get maintenance calories in the report
//   - no keto-flu or electrolyte promise: that section is held back for medicines
//   - low carb is the Keto family at 20 g carbs, so its cards say "strict"
// Buyers are mostly 45-70 on a phone; short lines on purpose.
type BridgeCopy = { headline: string; subline: string }
const dietConfig: Record<string, {
  label: string
  bridge: {
    lose: BridgeCopy
    other: BridgeCopy
    label?: string
    // A full replacement card that sends the reader to a sister site instead.
    outbound?: { headline: string; subline: string; bullets: string[]; label: string; href: string; button: string; footnote: string }
  }
  final: {
    mealsPhrase: string   // "It lays out {mealsPhrase} for 30 days"
    mealsBullet: string   // "30 days of {mealsBullet} built around..."
    stallTail: string     // end of the fat-loss stall bullet
  }
}> = {
  'carnivore': {
    label: 'Carnivore',
    bridge: {
      lose: { headline: 'Your fat-loss goal, planned meal by meal.', subline: 'Every carnivore meal for 30 days.' },
      other: { headline: 'Eat for your goal, meal by meal.', subline: 'Every carnivore meal for 30 days.' },
    },
    final: { mealsPhrase: 'every meal', mealsBullet: 'carnivore meals', stallTail: 'before you change anything else.' },
  },
  'keto': {
    label: 'Keto',
    bridge: {
      lose: { headline: 'Your keto fat-loss goal, planned meal by meal.', subline: 'Every keto meal for 30 days.' },
      other: { headline: 'Eat keto for your goal, meal by meal.', subline: 'Every keto meal for 30 days.' },
    },
    final: { mealsPhrase: 'every keto meal', mealsBullet: 'keto meals', stallTail: 'before you change anything else.' },
  },
  'lowcarb': {
    label: 'Low Carb',
    bridge: {
      lose: { headline: 'Your low-carb fat-loss goal, planned out.', subline: 'Every meal for 30 days, strict low carb.' },
      other: { headline: 'Low carb for your goal, meal by meal.', subline: 'Every meal for 30 days, strict low carb.' },
    },
    // Sarah's "inside your daily carb number" clause is left out until a generated
    // calendar is checked against the 20 g budget.
    final: { mealsPhrase: 'every strict low-carb meal', mealsBullet: 'strict low-carb meals', stallTail: 'before you change anything else.' },
  },
  'pescatarian': {
    label: 'Pescatarian',
    bridge: {
      lose: { headline: 'Your fat-loss goal, planned meal by meal.', subline: '30 days of pescatarian meals.' },
      other: { headline: 'Eat for your goal, fish and all.', subline: '30 days of pescatarian meals.' },
      // PESCO_TO_PESCODIAL swaps in the sister-site card (PescoDial 7-day plan).
      outbound: PESCO_TO_PESCODIAL ? {
        label: 'Your Next 7 Days',
        headline: 'You eat fish. So does our sister site.',
        subline: 'PescoDial plans a week of fish and seafood meals, just for you.',
        bullets: ['A 7-day meal plan with recipes', 'One grocery list for the week', 'A fish plan for your week'],
        href: 'https://www.pescodial.com/calculator/?utm_source=carnivoreweekly&utm_medium=calculator&utm_campaign=pesco_offer_card',
        button: 'Get My 7-Day Plan at PescoDial',
        footnote: 'PescoDial is our sister site. $29, one time, no subscription.',
      } : undefined,
    },
    final: { mealsPhrase: 'every pescatarian meal', mealsBullet: 'pescatarian meals', stallTail: 'before you change anything else.' },
  }
}

const getDietConfig = (diet: string) => dietConfig[diet] || dietConfig['carnivore']

// ── Shared styles ──
const sectionCard = {
  backgroundColor: '#1a1a1a',
  border: '1px solid #333',
  borderRadius: '8px',
  padding: '24px',
}
const goldHeading = {
  fontFamily: "'Playfair Display', Georgia, serif",
  fontWeight: '600' as const,
  color: '#ffd700',
}
const bodyFont = {
  fontFamily: "'Merriweather', Georgia, serif",
}

const API_BASE = 'https://carnivore-report-api-production.iambrew.workers.dev'

// Observe an offer surface and fire a one-time impression event when half of it
// becomes visible — payment_modal_opened only means something against "how many
// people actually saw an offer", which was untracked until 2026-08-01.
function useOfferImpression(ref: React.RefObject<HTMLDivElement>, surface: string) {
  const tracked = useRef(false)
  useEffect(() => {
    if (!ref.current || tracked.current) return
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && !tracked.current) {
            window.gtag?.('event', 'calculator_offer_impression', {
              'event_category': 'calculator',
              'event_label': surface,
              ...acquisitionGaParams(),
            })
            tracked.current = true
            observer.disconnect()
          }
        })
      },
      { threshold: 0.5 }
    )
    observer.observe(ref.current)
    return () => { observer.disconnect() }
  }, [ref, surface])
}

export default function Step3FreeResults({
  data,
  macros,
  onUpgrade,
  onBack,
  alreadyPaid = false,
  checkoutBusySurface = null,
  checkoutError = null,
  couponNote = null,
}: Step3FreeResultsProps) {
  const { resetForm } = useFormStore()
  const sessionToken = useFormStore((s) => s.sessionToken)
  const mealLockRef = useRef<HTMLDivElement>(null)
  const hasTrackedMealLock = useRef(false)
  const bridgeCardRef = useRef<HTMLDivElement>(null)
  const finalCardRef = useRef<HTMLDivElement>(null)

  // Track free results view — once per session, not per mount. The raw
  // per-mount event inflated the funnel denominator ~2x (47 events vs 22
  // sessions in the down week of the 2026-08-01 verdict).
  useEffect(() => {
    const guardKey = `cw_free_results_tracked_${sessionToken || 'anon'}`
    try {
      if (sessionStorage.getItem(guardKey)) return
      sessionStorage.setItem(guardKey, '1')
    } catch { /* storage unavailable — fall through and track anyway */ }
    window.gtag?.('event', 'calculator_free_results', {
      'event_category': 'calculator',
      'event_label': 'free_results_viewed'
    })
    // Persist to the funnel row, best-effort and non-blocking (the endpoint
    // only sets free_results_viewed_at when it is still null)
    if (sessionToken) {
      fetch(`${API_BASE}/api/v1/calculator/results-viewed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_token: sessionToken }),
      }).catch(() => {})
    }
  }, [sessionToken])

  useOfferImpression(bridgeCardRef, 'offer_bridge')
  useOfferImpression(finalCardRef, 'offer_final_card')

  // Track meal lock visibility
  useEffect(() => {
    if (!mealLockRef.current || hasTrackedMealLock.current) return
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && !hasTrackedMealLock.current) {
            window.gtag?.('event', 'calculator_meal_lock_seen', {
              'event_category': 'calculator',
              'event_label': 'meal_lock_viewed'
            })
            hasTrackedMealLock.current = true
            observer.disconnect()
          }
        })
      },
      { threshold: 0.5 }
    )
    observer.observe(mealLockRef.current)
    return () => { observer.disconnect() }
  }, [])

  if (!macros) {
    // A restored session with an under-18 age has its macros nulled by
    // CalculatorApp, so this branch is also where a returning minor lands. It
    // used to sit on "Loading your results..." forever with no way out.
    const isMinor = Number(data.age) > 0 && Number(data.age) < ADULT_MIN_AGE
    if (isMinor) {
      return (
        <div className="space-y-6">
          <h2 className="text-2xl" style={{ ...goldHeading, fontWeight: '700', marginBottom: '8px' }}>
            This calculator is for adults
          </h2>
          <p style={{ ...bodyFont, fontSize: '16px', color: '#f5f5f5', lineHeight: 1.7 }}>
            {ADULT_ONLY_MESSAGE} We have not calculated a target from these answers.
          </p>
          <button
            onClick={onBack}
            style={{ background: 'none', border: 'none', color: '#ffd700', fontWeight: 600, cursor: 'pointer', padding: 0, textDecoration: 'underline', fontSize: '16px' }}
          >
            Go back and edit
          </button>
        </div>
      )
    }
    return (
      <div className="space-y-6">
        <p className="text-gray-600">Loading your results...</p>
      </div>
    )
  }

  const config = getDietConfig(data.diet)

  // Maintenance is already at or below the floor this calculator will print, so
  // there is no honest self-guided deficit to give. Everything downstream of a
  // calorie target stops here: no sample day, no meal plan, no $29 offer. The
  // house rule is suppress, never substitute — returning the floor would be a
  // "deficit" that is really a surplus.
  if (macros.targetSuppressed) {
    return (
      <div className="space-y-8">
        <div id="free-results" style={{ position: 'relative', top: '-16px' }} />
        <div>
          <h2 className="text-2xl md:text-3xl" style={{ ...goldHeading, fontWeight: '700', marginBottom: '8px' }}>
            Your Estimated Daily Needs
          </h2>
          <p style={{ ...bodyFont, fontSize: '16px', color: '#a0a0a0', marginBottom: '10px' }}>
            Based on your profile and goals
          </p>
        </div>

        <div style={sectionCard}>
          <p style={{ ...bodyFont, fontSize: '14px', color: '#a0a0a0', margin: '0 0 6px' }}>
            Estimated calories to maintain your current weight
          </p>
          <p style={{ ...goldHeading, fontSize: '40px', margin: 0, lineHeight: 1.1 }}>{macros.tdee}</p>
          <p style={{ ...bodyFont, fontSize: '14px', color: '#a0a0a0', margin: '4px 0 0' }}>calories per day</p>
        </div>

        <div style={{ ...sectionCard, borderColor: '#d4a574' }}>
          <h3 style={{ ...goldHeading, fontSize: '18px', margin: '0 0 12px' }}>
            We can't build a fat-loss target from these numbers
          </h3>
          <p style={{ ...bodyFont, fontSize: '16px', color: '#f5f5f5', lineHeight: 1.7, margin: '0 0 12px' }}>
            Your estimated maintenance is already at or below the lower limit we use for
            self-guided plans ({macros.selfServiceFloor} calories a day). Subtracting from it
            automatically would not give you a number worth following.
          </p>
          <p style={{ ...bodyFont, fontSize: '16px', color: '#f5f5f5', lineHeight: 1.7, margin: 0 }}>
            A registered dietitian or your doctor can set a target for you properly, taking
            your history and any medications into account. That is the right next step here,
            and it is not something this calculator should guess at.
          </p>
        </div>

        <p style={{ ...bodyFont, fontSize: '14px', color: '#a0a0a0' }}>
          Wrong details?{' '}
          <button
            onClick={onBack}
            style={{ background: 'none', border: 'none', color: '#ffd700', fontWeight: 600, cursor: 'pointer', padding: 0, textDecoration: 'underline', fontSize: '14px' }}
          >
            Go back and edit
          </button>
        </p>
      </div>
    )
  }

  // Every meal shown below is scaled to this target, and each meal's calories are
  // derived from its own scaled ingredients. See api/sample-day.js for why.
  // macros.calories is the FINAL target: if the floor capped it, the sample day
  // is built around the capped number, never the raw one.
  const sampleDay = buildSampleDay(getDietSampleDay(data.diet), macros.calories)
  const isFatLoss = resolveGoal(data).key === 'lose'
  const outbound = config.bridge.outbound
  const bridgeCopy = outbound || (isFatLoss ? config.bridge.lose : config.bridge.other)
  const bridgeBullets = outbound ? outbound.bullets : [
    'A grocery list each week',
    'What to order at restaurants',
    isFatLoss ? 'What to do when the scale stops' : 'What to expect, week by week',
  ]

  const checkoutBusy = !!checkoutBusySurface
  const buttonLabel = (surface: string, idle: string) =>
    alreadyPaid ? 'Continue to Your Health Profile →'
      : checkoutBusySurface === surface ? 'Opening secure checkout...'
      : idle

  // The discount-code note sits ABOVE each $29 button: its copy says "click below",
  // and a saved-code price should be read before the click (Gemini audit, 2026-12-12).
  const couponNoteView = () => {
    if (alreadyPaid || !couponNote) return null
    const note = couponNote
    return (
      <p role="status" data-testid="coupon-note" style={{ ...bodyFont, background: note.kind === 'saved' ? 'rgba(34,197,94,0.12)' : 'rgba(245,158,11,0.12)', border: `1px solid ${note.kind === 'saved' ? 'rgba(34,197,94,0.45)' : 'rgba(245,158,11,0.5)'}`, color: '#f4e4d4', borderRadius: '8px', padding: '10px 12px', fontSize: '15px', lineHeight: '1.5', margin: '0 0 12px 0', textAlign: 'left' }}>
        {note.kind === 'saved' ? '✓ ' : ''}{note.text}
      </p>
    )
  }

  // Shown under a $29 button: the error for that button (refusal or failure).
  const checkoutFeedback = (surface: string) => {
    if (alreadyPaid) return null
    const err = checkoutError && checkoutError.surface === surface ? checkoutError.text : null
    if (!err) return null
    return (
      <p role="alert" style={{ ...bodyFont, background: 'rgba(220,38,38,0.12)', border: '1px solid rgba(248,113,113,0.5)', color: '#fde2e2', borderRadius: '8px', padding: '10px 12px', fontSize: '15px', lineHeight: '1.5', margin: '0 0 12px 0', textAlign: 'left' }}>
        {err}
      </p>
    )
  }

  // The blurred meals used to start checkout on a tap. Now a tap scrolls to the
  // final $29 card, so nobody lands in Stripe by touching a preview, and an expired
  // code is reported where its note can be read (Gemini audit, 2026-12-12).
  const scrollToFinalCard = () => {
    const el = finalCardRef.current
    if (!el) return
    const top = el.getBoundingClientRect().top + window.scrollY - 16
    window.scrollTo({ top, behavior: 'smooth' })
    const startY = window.scrollY
    setTimeout(() => {
      if (Math.abs(window.scrollY - startY) < 4 && Math.abs(el.getBoundingClientRect().top - 16) > 8) {
        window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 16, behavior: 'auto' })
      }
    }, 700)
  }

  const summaryParts = [
    data.sex ? `${String(data.sex).charAt(0).toUpperCase()}${String(data.sex).slice(1)}` : null,
    data.age ? `${data.age}` : null,
    data.heightFeet ? `${data.heightFeet}'${data.heightInches ?? 0}"` : (data.heightCm ? `${data.heightCm} cm` : null),
    data.weight ? `${data.weight} lbs` : null,
    activityLabels[data.lifestyle] || data.lifestyle || null,
    goalLabels[data.goal] || data.goal || null,
  ].filter(Boolean)

  return (
    <div className="space-y-8">
      <div id="free-results" style={{ position: 'relative', top: '-16px' }} />

      {/* ════════════════════════════════════════════
          SECTION 1: Results Header
          ════════════════════════════════════════════ */}
      <div>
        <h2 className="text-2xl md:text-3xl lg:text-4xl" style={{ ...goldHeading, fontWeight: '700', marginBottom: '8px' }}>
          Your Personalized {config.label} Macros
        </h2>
        {/* Phase 1: the six-row profile card became this one line, so the macros
            and the first $29 button sit higher on a phone. */}
        <p style={{ ...bodyFont, fontSize: '15px', color: '#d0d0d0', margin: '0 0 6px', lineHeight: '1.5' }}>
          {summaryParts.join(' · ')}
        </p>
        {/* Restart affordances must be findable WITHOUT scrolling past the
            upsell — returning users land here and the bottom link alone was
            repeatedly missed (Nancy, ISSUE-046 follow-up) */}
        <p style={{ ...bodyFont, fontSize: '14px', color: '#a0a0a0', margin: 0 }}>
          Wrong diet type or details?{' '}
          <button
            onClick={() => {
              const confirmed = window.confirm("Are you sure? This will clear your calculations and reset the form to Step 1.")
              if (confirmed) {
                window.gtag?.('event', 'calculator_start_over_click', {
                  'event_category': 'calculator',
                  'event_label': 'start_over_top_link'
                })
                resetForm()
                setTimeout(() => {
                  const el = document.getElementById('calculator-start')
                  if (!el) return
                  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: 'smooth' })
                  const startY = window.scrollY
                  setTimeout(() => {
                    if (Math.abs(el.getBoundingClientRect().top) > 8 && Math.abs(window.scrollY - startY) < 4) {
                      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: 'auto' })
                    }
                  }, 700)
                }, 150)
              }
            }}
            style={{
              background: 'none', border: 'none', color: '#ffd700', fontSize: '14px', fontWeight: 600,
              textDecoration: 'underline', textUnderlineOffset: '3px', cursor: 'pointer', padding: 0,
              fontFamily: "'Merriweather', Georgia, serif"
            }}
          >
            ↺ Start over
          </button>
          {' '}or{' '}
          <button
            onClick={onBack}
            style={{
              background: 'none', border: 'none', color: '#ffd700', fontSize: '14px', fontWeight: 600,
              textDecoration: 'underline', textUnderlineOffset: '3px', cursor: 'pointer', padding: 0,
              fontFamily: "'Merriweather', Georgia, serif"
            }}
          >
            go back and edit
          </button>
        </p>
      </div>

      {/* ════════════════════════════════════════════
          SECTION 3: Macro Cards
          ════════════════════════════════════════════ */}
      <MacroPreview macros={macros} />

      {/* The requested deficit would have gone under the floor, so the target was
          capped. Say so plainly and stop showing the requested percentage as if
          it had been achieved. Not a medical claim, and not the reader's fault. */}
      {macros.floorApplied && (
        <div style={{ ...sectionCard, borderColor: '#d4a574', padding: '20px 24px' }}>
          <p style={{ ...bodyFont, fontSize: '16px', color: '#f5f5f5', lineHeight: 1.7, margin: '0 0 10px' }}>
            Your selected {macros.requestedDeficitPct}% deficit would put you below the lower
            limit we use for self-guided plans, so we've capped your target at{' '}
            <strong style={{ color: '#ffd700' }}>{macros.calories} calories a day</strong>.
            {' '}That is {Math.max(macros.tdee - (macros.calories || 0), 0)}{' '}
            {Math.max(macros.tdee - (macros.calories || 0), 0) === 1 ? 'calorie' : 'calories'} below your
            estimated maintenance of {macros.tdee}
            {macros.effectiveDeficitPct === 0
              ? ', which is essentially maintenance, so do not expect it to behave like the deficit you picked.'
              : macros.effectiveDeficitPct === macros.requestedDeficitPct
                ? `, so it lands close to the ${macros.requestedDeficitPct}% you picked.`
                : `, about ${macros.effectiveDeficitPct}% rather than the ${macros.requestedDeficitPct}% you picked.`}
          </p>
          <p style={{ ...bodyFont, fontSize: '16px', color: '#f5f5f5', lineHeight: 1.7, margin: 0 }}>
            Eating below this is something to work out with a doctor or registered dietitian
            rather than an automated calculator.
          </p>
        </div>
      )}

      {/* ════════════════════════════════════════════
          SECTION 4: Value Bridge — right after macros
          "Your macros are ready. Now get your 30-day plan."
          ════════════════════════════════════════════ */}
      <div ref={bridgeCardRef} style={{
        background: 'linear-gradient(160deg, #1e1008 0%, #120a02 100%)',
        borderRadius: '12px',
        border: '1px solid rgba(255,215,0,0.2)',
        padding: '28px 24px',
        textAlign: 'center',
      }}>
        <div style={{ height: '2px', background: 'linear-gradient(90deg, transparent, rgba(255,215,0,0.35) 30%, rgba(255,215,0,0.35) 70%, transparent)', marginBottom: '24px', marginTop: '-12px' }} />

        <p style={{ ...bodyFont, color: '#f59e0b', fontSize: '13px', fontWeight: '600', letterSpacing: '0.08em', textTransform: 'uppercase' as const, margin: '0 0 8px 0' }}>
          {outbound?.label || 'Your Next 30 Days'}
        </p>
        <h3 style={{ ...goldHeading, fontSize: '22px', fontWeight: '700', margin: '0 0 10px 0', lineHeight: '1.3' }}>
          {bridgeCopy.headline}
        </h3>
        <p style={{ ...bodyFont, color: '#f4e4d4', fontSize: '17px', lineHeight: '1.5', margin: '0 0 20px 0' }}>
          {bridgeCopy.subline}
        </p>

        {/* Three short lines, large and full contrast for older eyes on a phone. */}
        <div style={{ textAlign: 'left', marginBottom: '22px' }}>
          {bridgeBullets.map((text, i) => (
            <div key={i} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', marginBottom: i < bridgeBullets.length - 1 ? '10px' : 0 }}>
              <span style={{ color: '#ffd700', fontSize: '16px', flexShrink: 0, lineHeight: '1.5' }}>✓</span>
              <p style={{ ...bodyFont, color: '#f4e4d4', fontSize: '16px', margin: 0, lineHeight: '1.5' }}>
                {text}
              </p>
            </div>
          ))}
        </div>

        {!outbound && couponNoteView()}
        <button
          onClick={() => {
            // Fires ONLY from the bridge card's primary CTA. The two other controls that call
            // onUpgrade() already send their own distinct events (calculator_lock_overlay_click
            // at the meal lock, calculator_upgrade_click on the final card), so a bridge click is
            // unambiguous. `source` states that in the payload instead of leaving it implied by
            // the event name, which is what the post-change measurement plan reads.
            // Device segmentation is deliberately omitted: GA4's built-in deviceCategory already
            // provides it, and there is no shared analytics helper here to borrow a field from.
            window.gtag?.('event', 'calculator_bridge_cta_click', {
              'event_category': 'calculator',
              'event_label': 'bridge_cta_clicked',
              'source': 'bridge_offer',
              'diet_type': data.diet,
              ...acquisitionGaParams(),
            })
            if (outbound && !alreadyPaid) {
              window.gtag?.('event', 'calculator_sister_site_click', {
                'event_category': 'calculator',
                'destination': 'pescodial',
                'diet_type': data.diet,
                ...acquisitionGaParams(),
              })
              window.location.assign(outbound.href)
              return
            }
            onUpgrade('offer_bridge')
          }}
          disabled={checkoutBusy}
          aria-busy={checkoutBusySurface === 'offer_bridge'}
          style={{
            background: 'linear-gradient(135deg, #ffd700 0%, #f0c800 100%)',
            color: '#1a0d00',
            fontFamily: "'Playfair Display', Georgia, serif",
            fontSize: '17px',
            fontWeight: '700',
            padding: '16px 32px',
            borderRadius: '10px',
            border: 'none',
            cursor: 'pointer',
            transition: 'all 0.25s ease',
            boxShadow: '0 4px 20px rgba(255,215,0,0.2)',
            width: '100%',
            marginBottom: '10px',
            opacity: checkoutBusy && checkoutBusySurface !== 'offer_bridge' ? 0.6 : 1,
          }}
        >
          {buttonLabel('offer_bridge', outbound?.button || 'Get My 30-Day Plan for $29')}
        </button>
        {checkoutFeedback('offer_bridge')}
        {/* Trust and support lines on the $29 cards: 15px at 0.6 opacity, the same
            colour as each card's body copy (about 5.9:1 here). They were 12px at 0.4
            (about 3.3:1), readable pitch, unreadable reassurance (mobile audit 2026-09-10). */}
        <p style={{ ...bodyFont, color: 'rgba(244,228,212,0.6)', fontSize: '15px', lineHeight: '1.6', margin: 0 }}>
          {alreadyPaid ? 'Already unlocked — no additional charge.' : (outbound?.footnote || "Print it. One time, no subscription. Money back within 30 days if it doesn't help.")}
        </p>
      </div>

      {/* ════════════════════════════════════════════
          SECTION 5: User-Specific Locked Outline
          Uses actual macro numbers, no fictional persona
          ════════════════════════════════════════════ */}
      <div style={{
        background: 'linear-gradient(160deg, #151008 0%, #0f0a04 100%)',
        borderRadius: '14px',
        border: '1px solid rgba(255,215,0,0.15)',
        overflow: 'hidden',
      }}>
        <div style={{ height: '2px', background: 'linear-gradient(90deg, transparent, rgba(255,215,0,0.4) 30%, rgba(255,215,0,0.4) 70%, transparent)' }} />

        <div style={{ padding: '24px 22px' }}>
          <p style={{ ...goldHeading, fontSize: '18px', fontWeight: '700', margin: '0 0 6px 0' }}>
            What's in Your Custom {config.label} Plan
          </p>
          <p style={{ ...bodyFont, color: 'rgba(244,228,212,0.6)', fontSize: '15px', margin: '0 0 20px 0', lineHeight: '1.5' }}>
            Built from your quiz answers. Here's what you'll get:
          </p>

          {/* Visible: user's actual macro targets */}
          <div style={{
            background: 'rgba(255,215,0,0.06)',
            border: '1px solid rgba(255,215,0,0.12)',
            borderRadius: '10px',
            padding: '14px 16px',
            marginBottom: '12px',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <p style={{ ...bodyFont, color: '#f4e4d4', fontSize: '14px', fontWeight: '600', margin: 0 }}>
                Your Macro Targets
              </p>
              <span style={{ ...bodyFont, color: 'rgba(34,197,94,0.8)', fontSize: '11px', fontWeight: '600', textTransform: 'uppercase' as const, letterSpacing: '0.08em' }}>
                Included
              </span>
            </div>
            <p style={{ ...bodyFont, color: 'rgba(244,228,212,0.65)', fontSize: '13px', margin: '6px 0 0 0' }}>
              {macros.calories} cal · {macros.protein}g protein · {macros.fat}g fat · {macros.carbs}g carbs
            </p>
          </div>

          {/* Locked sections — each with teaser description */}
          {[
            {
              title: 'Doctor Conversation Guide',
              desc: 'Plain-English checklist for discussing labs, medications, cholesterol, electrolytes, and diet changes with your clinician.',
              icon: '🩺',
            },
            {
              title: '7-Day Adaptation Plan',
              desc: 'Day-by-day guide for energy dips, cravings, sleep changes, and electrolyte timing during your first week.',
              icon: '📅',
            },
            {
              title: 'Troubleshooting Guide',
              // The stall section is fat-loss only in the report, so only fat-loss
              // readers are told about stalls (resolveGoal, same as the server).
              desc: isFatLoss
                ? 'What to do when weight stalls, digestion changes, energy drops, or cravings spike after the first week.'
                : 'What to do when digestion changes, energy drops, or cravings spike after the first week.',
              icon: '🔧',
            },
            {
              title: `${config.label} Meal Structure`,
              desc: `Meals, portions, and timing built around your ${macros.calories}-calorie target and ${macros.protein}g protein goal.`,
              icon: '🍽️',
            },
            {
              title: 'Shopping Lists & Prep Guide',
              desc: 'Weekly grocery lists with estimated costs and simple prep instructions for each meal.',
              icon: '🛒',
            },
            {
              title: 'Lab Markers to Track',
              desc: 'Which labs to request now and again at your 8-week recheck. What to expect and what ranges to discuss with your doctor.',
              icon: '🧪',
            },
          ].map((section, i) => (
            <div key={i} style={{
              background: 'rgba(255,215,0,0.03)',
              border: '1px solid rgba(255,215,0,0.08)',
              borderRadius: '10px',
              padding: '14px 16px',
              marginBottom: i < 5 ? '8px' : 0,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                  <span style={{ fontSize: '14px' }}>{section.icon}</span>
                  <p style={{ ...bodyFont, color: '#f4e4d4', fontSize: '14px', fontWeight: '600', margin: 0 }}>
                    {section.title}
                  </p>
                </div>
                <span style={{ fontSize: '12px', color: 'rgba(255,215,0,0.5)' }}>🔒</span>
              </div>
              <p style={{ ...bodyFont, color: 'rgba(244,228,212,0.6)', fontSize: '15px', margin: '6px 0 0 26px', lineHeight: '1.5' }}>
                {section.desc}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* ════════════════════════════════════════════
          SECTION 6: Diet-Aware Sample Day
          One visible meal + blurred rest (matched to diet)
          ════════════════════════════════════════════ */}
      <div style={sectionCard}>
        <h3 style={{ ...goldHeading, fontSize: '18px', marginBottom: '16px' }}>
          Your Sample {config.label} Day
        </h3>
        <p style={{ fontSize: '14px', color: '#a0a0a0', marginBottom: '16px', ...bodyFont }}>
          A full day built to your {macros.calories} calorie target. That is {sampleDay.total} calories across {sampleDay.meals.length} meals:
        </p>

        {/* Meal 1 — visible */}
        <div style={{ marginBottom: '16px', paddingLeft: '16px', borderLeft: '3px solid #d4a574' }}>
          <p style={{ fontSize: '13px', color: '#d4a574', fontWeight: '600', marginBottom: '4px', fontFamily: "'Playfair Display', Georgia, serif" }}>{sampleDay.meals[0].label}</p>
          <p style={{ fontSize: '15px', color: '#f5f5f5', ...bodyFont }}>{sampleDay.meals[0].description}</p>
          <p style={{ fontSize: '12px', color: '#666', marginTop: '4px', ...bodyFont }}>~{sampleDay.meals[0].calories} calories</p>
        </div>

        {/* Blurred meals — every one scaled to the same target as meal 1 */}
        <div ref={mealLockRef} style={{ position: 'relative', overflow: 'hidden', borderRadius: '8px', marginTop: '12px' }}>
          <div style={{ filter: 'blur(5px)', userSelect: 'none', pointerEvents: 'none' }}>
            {sampleDay.meals.slice(1).map((meal: any, idx: number) => (
              <div
                key={meal.label}
                style={{
                  paddingLeft: '16px',
                  borderLeft: '3px solid #d4a574',
                  marginBottom: idx === sampleDay.meals.length - 2 ? 0 : '16px',
                }}
              >
                <p style={{ fontSize: '13px', color: '#d4a574', fontWeight: '600', marginBottom: '4px', fontFamily: "'Playfair Display', Georgia, serif" }}>{meal.label}</p>
                <p style={{ fontSize: '15px', color: '#f5f5f5', ...bodyFont }}>{meal.description}</p>
                <p style={{ fontSize: '12px', color: '#666', marginTop: '4px', ...bodyFont }}>~{meal.calories} calories</p>
              </div>
            ))}
          </div>

          {/* Lock Overlay */}
          <div
            onClick={() => {
              window.gtag?.('event', 'calculator_lock_overlay_click', {
                'event_category': 'calculator',
                'event_label': 'lock_overlay_clicked'
              })
              // A buyer coming back still goes straight on to the health profile.
              if (alreadyPaid) { onUpgrade('meal_lock_overlay'); return }
              scrollToFinalCard()
            }}
            role="button"
            aria-label="See what is included in your 30-day plan"
            style={{
              position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              backgroundColor: 'rgba(0, 0, 0, 0.4)', borderRadius: '8px', zIndex: 10, cursor: 'pointer'
            }}
          >
            <span style={{ fontSize: '28px', marginBottom: '8px' }}>🔒</span>
            <p style={{ color: '#ffd700', fontWeight: 600, fontSize: '16px', margin: 0 }}>Your full 30-day meal plan is ready</p>
            {/* Was "4 more meals + snack timing...", which undersold a 30-day plan and
                was not always 4 (Gemini audit, 2026-12-12). */}
            <p style={{ color: '#a3a3a3', fontSize: '13px', marginTop: '6px' }}>Every meal for 30 days, plus weekly grocery lists</p>
            <p style={{ color: 'rgba(245, 158, 11, 0.7)', fontSize: '12px', marginTop: '4px' }}>{alreadyPaid ? 'Already unlocked, tap to continue' : 'Tap to see everything in your plan'}</p>
          </div>
        </div>
      </div>

      {/* ════════════════════════════════════════════
          SECTION 7: Final Upgrade Card
          ════════════════════════════════════════════ */}
      <div id="upgrade-cta" style={{ position: 'relative', top: '-16px' }} />
      <style>{`
        .cw-upgrade-card { animation: cwGlow 5s ease-in-out infinite; }
        @keyframes cwGlow {
          0%, 100% { box-shadow: 0 0 0 1px rgba(255,215,0,0.2), 0 0 40px rgba(255,215,0,0.06), 0 24px 60px rgba(0,0,0,0.55); }
          50%       { box-shadow: 0 0 0 1px rgba(255,215,0,0.35), 0 0 60px rgba(255,215,0,0.13), 0 24px 60px rgba(0,0,0,0.55); }
        }
        .cw-upgrade-item + .cw-upgrade-item { border-top: 1px solid rgba(255,215,0,0.08); padding-top: 14px; margin-top: 14px; }
        .cw-upgrade-btn:hover { background: linear-gradient(135deg,#ffe84d,#ffd700,#e8b800) !important; transform: translateY(-2px) !important; box-shadow: 0 8px 32px rgba(255,215,0,0.35) !important; }
      `}</style>
      <div
        ref={finalCardRef}
        className="cw-upgrade-card"
        style={{ background: 'linear-gradient(160deg,#1e1008 0%,#120a02 55%,#0c0701 100%)', borderRadius: '16px', padding: '0', border: '1px solid rgba(255,215,0,0.28)', overflow: 'hidden', position: 'relative' }}
      >
        <div style={{ height: '3px', background: 'linear-gradient(90deg,transparent,#ffd700 25%,#ffd700 75%,transparent)' }} />

        <div style={{ padding: '28px 28px 28px' }}>
          <p style={{ color: '#f59e0b', fontSize: '12px', fontWeight: '600', letterSpacing: '0.08em', textTransform: 'uppercase' as const, margin: '0 0 6px 0', textAlign: 'center', ...bodyFont }}>
            Built From Your Results
          </p>
          <p style={{ color: '#ffd700', fontFamily: "'Playfair Display', Georgia, serif", fontSize: '24px', fontWeight: '700', margin: '0 0 8px 0', textAlign: 'center', lineHeight: '1.25', letterSpacing: '-0.02em' }}>
            {isFatLoss ? 'Know what to eat, and what to do if the scale stalls.' : 'Know what to eat for all 30 days.'}
          </p>
          <p style={{ color: 'rgba(244,228,212,0.6)', fontSize: '13.5px', textAlign: 'center', margin: '0 0 22px 0', ...bodyFont, lineHeight: '1.6' }}>
            Your plan is built from the answers you just gave. It lays out {config.final.mealsPhrase} for 30 days, writes your grocery lists, and {isFatLoss ? 'tells you what to check, in order, if your weight stops moving.' : 'gives you a simple way to track how you actually feel.'}
          </p>

          <div style={{ height: '1px', background: 'linear-gradient(90deg,transparent,rgba(255,215,0,0.3) 20%,rgba(255,215,0,0.3) 80%,transparent)', margin: '0 0 22px 0' }} />

          {/* Value bullets — differentiated, doctor guide leads */}
          <div style={{ marginBottom: '24px' }}>
            <div className="cw-upgrade-item" style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <span style={{ color: '#ffd700', fontSize: '9px', marginTop: '6px', flexShrink: 0 }}>✦</span>
              <p style={{ color: 'rgba(244,228,212,0.82)', fontSize: '14px', margin: 0, lineHeight: '1.65', ...bodyFont }}>
                <strong style={{ color: '#f4e4d4' }}>Eat to your numbers.</strong> 30 days of {config.final.mealsBullet} built around your {macros.protein}g protein target, with a grocery list for each week.
              </p>
            </div>
            <div className="cw-upgrade-item" style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <span style={{ color: '#ffd700', fontSize: '9px', marginTop: '6px', flexShrink: 0 }}>✦</span>
              <p style={{ color: 'rgba(244,228,212,0.82)', fontSize: '14px', margin: 0, lineHeight: '1.65', ...bodyFont }}>
                {isFatLoss
                  ? <><strong style={{ color: '#f4e4d4' }}>Get past a stall.</strong> Four things to check, in order, if your weight stops moving after week two, {config.final.stallTail}</>
                  : <><strong style={{ color: '#f4e4d4' }}>Know what's normal.</strong> What people commonly report in each of the first four weeks, plus a 30-day tracker for energy, sleep and digestion.</>}
              </p>
            </div>
            <div className="cw-upgrade-item" style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <span style={{ color: '#ffd700', fontSize: '9px', marginTop: '6px', flexShrink: 0 }}>✦</span>
              <p style={{ color: 'rgba(244,228,212,0.82)', fontSize: '14px', margin: 0, lineHeight: '1.65', ...bodyFont }}>
                <strong style={{ color: '#f4e4d4' }}>Keep your doctor in the loop.</strong> A conversation guide to take to your appointment, plus which labs to ask for now and again at 8 weeks.
              </p>
            </div>
          </div>

          {/* Price + CTA */}
          <div style={{ textAlign: 'center', marginBottom: '20px' }}>
            <p style={{ color: '#ffd700', fontSize: '26px', fontWeight: '700', margin: '0 0 4px 0', fontFamily: "'Playfair Display', Georgia, serif", letterSpacing: '-0.02em' }}>{alreadyPaid ? 'Already unlocked' : '$29, one time'}</p>
            <p style={{ color: 'rgba(244,228,212,0.6)', fontSize: '15px', lineHeight: '1.6', margin: 0, ...bodyFont }}>{alreadyPaid ? 'Your purchase covers this — continue below.' : 'No subscription · 30-day money-back guarantee'}</p>
          </div>

          {couponNoteView()}
          <button
            className="cw-upgrade-btn"
            onClick={() => {
              window.gtag?.('event', 'calculator_upgrade_click', {
                'event_category': 'calculator',
                'event_label': 'upgrade_clicked',
                'diet_type': data.diet
              })
              onUpgrade('offer_final_card')
            }}
            disabled={checkoutBusy}
            aria-busy={checkoutBusySurface === 'offer_final_card'}
            style={{
              width: '100%',
              background: 'linear-gradient(135deg,#ffd700 0%,#f0c800 100%)',
              color: '#1a0d00',
              fontFamily: "'Playfair Display', Georgia, serif",
              fontSize: '18px',
              fontWeight: '700',
              padding: '18px 32px',
              borderRadius: '10px',
              border: 'none',
              cursor: 'pointer',
              transition: 'all 0.25s ease',
              marginBottom: '16px',
              letterSpacing: '0.01em',
              boxShadow: '0 4px 20px rgba(255,215,0,0.2), inset 0 1px 0 rgba(255,255,255,0.12)',
              opacity: checkoutBusy && checkoutBusySurface !== 'offer_final_card' ? 0.6 : 1,
            }}
          >
            {buttonLabel('offer_final_card', 'Get My 30-Day Plan for $29')}
          </button>
          {checkoutFeedback('offer_final_card')}

          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'center', gap: '8px' }}>
            <span style={{ fontSize: '15px', flexShrink: 0, marginTop: '1px' }}>🛡️</span>
            <p style={{ color: 'rgba(244,228,212,0.6)', fontSize: '15px', margin: 0, lineHeight: '1.55', ...bodyFont }}>
              Take a full 30 days to use it. If it doesn't help, one email gets you a complete refund, same day.
            </p>
          </div>
          {/* Fine print (Brew, 2026-12-13): readers who declare a medicine or
              condition get a limited report (no stall section, maintenance
              calories), so the card says so instead of promising everything. */}
          <p data-testid="offer-health-fine-print" style={{ color: 'rgba(244,228,212,0.45)', fontSize: '12px', textAlign: 'center', margin: '16px 0 0 0', lineHeight: '1.5', ...bodyFont }}>
            Serious health conditions restrict our advice and may limit parts of the full report. Always consult a professional.
          </p>
        </div>
      </div>

      {/* EXP-004 micro-survey — below the paid card so the $29 CTA never moves */}
      {!alreadyPaid && <MicroSurvey />}

      {/* Start Over */}
      <button
        onClick={() => {
          const confirmed = window.confirm("Are you sure? This will clear your calculations and reset the form to Step 1.")
          if (confirmed) {
            window.gtag?.('event', 'calculator_start_over_click', {
              'event_category': 'calculator',
              'event_label': 'start_over_clicked'
            })
            resetForm()
            // The results page is tall; after reset the page shrinks and the
            // viewport is left stranded below the calculator. The anchor lives
            // in static HTML (calculator.html), so it always exists — but the
            // scroll must wait out the reset re-render, which cancels any
            // smooth scroll started synchronously in this handler.
            setTimeout(() => {
              // Scroll the WINDOW explicitly, with an instant-snap fallback for
              // environments that silently drop smooth programmatic scrolls
              // (same pattern as CalculatorApp's scrollToAnchor)
              const el = document.getElementById('calculator-start')
              if (!el) return
              window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: 'smooth' })
              const startY = window.scrollY
              setTimeout(() => {
                if (Math.abs(el.getBoundingClientRect().top) > 8 && Math.abs(window.scrollY - startY) < 4) {
                  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: 'auto' })
                }
              }, 700)
            }, 150)
          }
        }}
        onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#555'; e.currentTarget.style.color = 'rgba(244,228,212,0.9)' }}
        onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#333'; e.currentTarget.style.color = 'rgba(244,228,212,0.6)' }}
        style={{
          display: 'block',
          margin: '24px auto 0',
          background: 'transparent',
          border: '1px solid #333',
          color: 'rgba(244,228,212,0.6)',
          fontSize: '13.5px',
          padding: '10px 22px',
          borderRadius: '999px',
          cursor: 'pointer',
          fontFamily: "'Merriweather', Georgia, serif",
          transition: 'all 0.15s ease',
        }}
      >
        ↺ Start over
      </button>
    </div>
  )
}
