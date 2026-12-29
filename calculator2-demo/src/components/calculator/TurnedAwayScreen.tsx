// @ts-ignore — shared plain-JS module, the approved copy lives there
import { CHECKLIST_COPY, CHECKLIST_CONTACT_EMAIL, checklistStopCopy } from '../../../../api/health-checklist.js'

interface TurnedAwayScreenProps {
  stop: { groups: string[]; ticked: string[] }
  onGoBack: () => void
}

const serif = "'Merriweather', Georgia, serif"
const display = "'Playfair Display', Georgia, serif"
const text = { fontSize: '17px', lineHeight: 1.65, margin: '0 0 14px 0' }
const button = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' as const,
  width: '100%', minHeight: '54px', borderRadius: '8px', fontSize: '17px', fontWeight: 'bold' as const,
  fontFamily: display, cursor: 'pointer', textDecoration: 'none',
}
const mailto = `mailto:${CHECKLIST_CONTACT_EMAIL}?subject=${encodeURIComponent(CHECKLIST_COPY.emailSubject)}` +
  `&body=${encodeURIComponent(CHECKLIST_COPY.emailBody)}`

/** The kind note, how to get the money back, and the way back for a mis-click (Brew, 2026-12-28). */
export default function TurnedAwayScreen({ stop, onGoBack }: TurnedAwayScreenProps) {
  const copy = checklistStopCopy(stop)
  return (
    <section
      id="turned-away"
      aria-live="polite"
      style={{ background: '#fffaf0', border: '2px solid #d4a574', borderRadius: '10px', padding: '22px 18px', color: '#1a120b', fontFamily: serif }}
    >
      <h2 style={{ fontSize: '24px', fontWeight: 'bold', color: '#6b3410', margin: '0 0 12px 0', fontFamily: display }}>{copy.heading}</h2>
      {copy.paragraphs.map((p: string) => <p key={p} style={text}>{p}</p>)}
      <p style={{ ...text, borderTop: '1px solid #d4a574', paddingTop: '14px' }}>{CHECKLIST_COPY.refundNote}</p>
      <p style={{ ...text, fontSize: '15px', color: '#5c4433' }}>{CHECKLIST_COPY.giftNote}</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '20px' }}>
        <a id="turned-away-email" href={mailto} style={{ ...button, background: '#8b4513', color: '#ffffff' }}>
          {CHECKLIST_COPY.emailButton}
        </a>
        <button
          type="button"
          id="turned-away-back"
          onClick={onGoBack}
          style={{ ...button, background: '#ffffff', color: '#6b3410', border: '2px solid #8b4513' }}
        >
          {CHECKLIST_COPY.backButton}
        </button>
      </div>
    </section>
  )
}
