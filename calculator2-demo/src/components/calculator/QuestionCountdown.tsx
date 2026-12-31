import { ADULT_MIN_AGE } from '../../lib/calculations'

interface QuestionCountdownProps {
  data: Record<string, any>
}

const between = (value: unknown, low: number, high: number) =>
  Number(value) >= low && Number(value) <= high

// One entry per question in Steps 1 and 2. The limits match each step's own
// Continue check, so an answer that would be refused is never counted as done.
// Height is one question; the deficit or surplus target belongs to the goal.
function answered(data: Record<string, any>): number {
  const metric = data.heightCm !== undefined
  return [
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email || ''),
    !!data.sex,
    between(data.age, ADULT_MIN_AGE, 99),
    metric ? between(data.heightCm, 90, 250) : !!data.heightFeet && between(data.heightInches || 0, 0, 11),
    metric ? between(data.weightKg, 36, 227) : between(data.weight, 80, 500),
    !!data.lifestyle,
    !!data.exercise,
    data.goal === 'maintain' || (!!data.goal && !!data.deficit),
    !!data.diet,
  ].filter(Boolean).length
}

const TOTAL = 9

function message(left: number): string {
  if (left === TOTAL) return '9 quick questions'
  if (left === 0) return 'All done, see your results below'
  if (left === 1) return 'Last question'
  if (left === 2) return 'Almost there, 2 questions left'
  if (left === 4) return 'Past halfway, 4 questions left'
  if (left === 5) return 'Nearly halfway, 5 questions left'
  return `${left} questions left`
}

export default function QuestionCountdown({ data }: QuestionCountdownProps) {
  const done = answered(data)
  return (
    <div
      data-testid="question-countdown"
      // Room on phones for the site's fixed menu button, top right
      className="pr-10 md:pr-0"
      style={{
        position: 'sticky', top: 0, zIndex: 5, backgroundColor: '#1a1a1a',
        paddingTop: '12px', paddingBottom: '12px', marginBottom: '20px', borderBottom: '1px solid #333',
        fontFamily: "'Merriweather', Georgia, serif",
      }}
    >
      <p role="status" style={{ margin: '0 0 8px', fontSize: '15px', lineHeight: 1.4, color: '#f5f5f5' }}>
        {message(TOTAL - done)}
      </p>
      <div aria-hidden="true" style={{ height: '8px', borderRadius: '4px', backgroundColor: '#444', overflow: 'hidden' }}>
        <div className="motion-reduce:transition-none" style={{
          width: `${(done / TOTAL) * 100}%`, height: '100%', backgroundColor: '#ffd700', transition: 'width 0.25s ease',
        }} />
      </div>
    </div>
  )
}
