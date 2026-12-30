import { useState } from 'react'
// @ts-ignore — shared plain-JS module, the approved copy lives there
import { CHECKLIST_COPY, checklistStopCopy } from '../../../../api/health-checklist.js'

interface TurnedAwayScreenProps {
  stop: { groups: string[]; ticked: string[] } | null
  refunded: boolean
  /** Resolves to null when the refund went through, or to the message to show. */
  onRefund: () => Promise<string | null>
  onGoBack: () => void
}

const serif = "'Merriweather', Georgia, serif"
const display = "'Playfair Display', Georgia, serif"
const text = { fontSize: '17px', lineHeight: 1.65, margin: '0 0 14px 0' }
const button = {
  width: '100%', minHeight: '54px', borderRadius: '8px', fontSize: '17px', fontWeight: 'bold' as const,
  fontFamily: display, cursor: 'pointer',
}

/** The kind note and its two buttons (Brew, 2026-12-29): the money back, or the way back. */
export default function TurnedAwayScreen({ stop, refunded, onRefund, onGoBack }: TurnedAwayScreenProps) {
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const done = refunded || !stop
  const copy = done
    ? { heading: CHECKLIST_COPY.refundedHeading, paragraphs: [CHECKLIST_COPY.refundedBody] }
    : checklistStopCopy(stop)

  const refund = async () => {
    setWorking(true)
    setMessage(null)
    setMessage(await onRefund())
    setWorking(false)
  }

  return (
    <section
      id="turned-away"
      aria-live="polite"
      style={{ background: '#fffaf0', border: '2px solid #d4a574', borderRadius: '10px', padding: '22px 18px', color: '#1a120b', fontFamily: serif }}
    >
      <h2 style={{ fontSize: '24px', fontWeight: 'bold', color: '#6b3410', margin: '0 0 12px 0', fontFamily: display }}>{copy.heading}</h2>
      {copy.paragraphs.map((p: string) => <p key={p} style={text}>{p}</p>)}
      {!done && (
        <>
          <p style={{ ...text, borderTop: '1px solid #d4a574', paddingTop: '14px' }}>{CHECKLIST_COPY.refundNote}</p>
          {message && <p role="alert" style={{ ...text, color: '#b91c1c', fontSize: '16px' }}>{message}</p>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '20px' }}>
            <button
              type="button"
              id="turned-away-refund"
              disabled={working}
              onClick={refund}
              style={{ ...button, background: '#8b4513', color: '#ffffff', border: 'none', opacity: working ? 0.7 : 1 }}
            >
              {working ? CHECKLIST_COPY.refundWorking : CHECKLIST_COPY.refundButton}
            </button>
            <button
              type="button"
              id="turned-away-back"
              disabled={working}
              onClick={onGoBack}
              style={{ ...button, background: '#ffffff', color: '#6b3410', border: '2px solid #8b4513' }}
            >
              {CHECKLIST_COPY.backButton}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
