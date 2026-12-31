import { FormData } from '../../../types/form'
import SelectField from '../shared/SelectField'
import RadioGroup from '../shared/RadioGroup'
import FormField from '../shared/FormField'
import { imperialToCm, suggestedGoalWeightLb, isGoalWeightBelowRange } from '../../../lib/calculations'

interface Step2FitnessDietProps {
  data: FormData
  onDataChange: (data: FormData) => void
  onContinue: () => void
  onBack: () => void
  onFieldChange?: (fieldName: string) => void
  onSetErrors?: (errors: Record<string, string>) => void
  errors: Record<string, string>
}

export default function Step2FitnessDiet({
  data,
  onDataChange,
  onContinue,
  onBack,
  onFieldChange,
  onSetErrors,
  errors,
}: Step2FitnessDietProps) {
  // Goal weight is optional, but when it is given it becomes the protein basis,
  // so the reader gets a suggested range to anchor on first.
  const isMetric = data.heightCm !== undefined
  const heightCm = data.heightCm || imperialToCm(data.heightFeet || 0, data.heightInches || 0)
  const suggested = suggestedGoalWeightLb(heightCm)
  const goalBelowRange = isGoalWeightBelowRange(Number(data.goalWeight) || 0, heightCm)

  const handleInputChange = (field: string, value: any) => {
    onDataChange({ ...data, [field]: value })
    // Clear error for this field if it has a value
    if (value !== '' && value !== undefined && value !== null && onFieldChange) {
      onFieldChange(field)
    }
  }

  const handleContinue = () => {
    console.log('[Step2] Continue clicked. Current data:', data)
    const newErrors: Record<string, string> = {}

    if (!data.lifestyle) newErrors.lifestyle = 'Please select your activity level'
    if (!data.exercise) newErrors.exercise = 'Please select your exercise frequency'
    if (!data.goal) newErrors.goal = 'Please select your goal'
    if ((data.goal === 'lose' || data.goal === 'gain') && !data.deficit) newErrors.deficit = 'Please select your deficit percentage'
    if (!data.diet) newErrors.diet = 'Please select your diet type'

    console.log('[Step2] Validation errors:', newErrors)

    if (Object.keys(newErrors).length > 0) {
      console.log('[Step2] Validation failed, setting errors')
      onSetErrors?.(newErrors)
      return
    }

    console.log('[Step2] Validation passed, calling onContinue()')
    onContinue()
  }

  return (
    <div className="space-y-8">
      <div className="mb-8">
        <h2 style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: '28px', color: 'var(--ink)', fontWeight: '600', marginBottom: '8px' }}>Your Activity & Goals</h2>
        <p style={{ fontFamily: "'Merriweather', Georgia, serif", fontSize: '18px', color: 'var(--ink)' }}>These help us tailor your macros to your lifestyle.</p>
      </div>

      {/* Lifestyle Activity Level */}
      <SelectField
        name="lifestyle"
        label="Activity Level"
        options={[
          { value: '', label: 'Select activity level', disabled: true },
          { value: 'sedentary', label: '🪑 Sedentary (desk job, little exercise)' },
          { value: 'light', label: '🚶 Lightly Active (light exercise 1-3 days/week)' },
          { value: 'moderate', label: '🏃 Moderately Active (exercise 3-5 days/week)' },
          { value: 'very', label: '💪 Very Active (hard exercise 6-7 days/week)' },
          { value: 'extreme', label: '🔥 Extremely Active (physical job + hard exercise)' },
        ]}
        value={data.lifestyle || ''}
        onChange={(e) => handleInputChange('lifestyle', e.target.value)}
        error={errors.lifestyle}
        required
      />

      {/* Exercise Frequency */}
      <SelectField
        name="exercise"
        label="Exercise Frequency"
        options={[
          { value: '', label: 'Select frequency', disabled: true },
          { value: 'none', label: 'No structured exercise' },
          { value: '1-2', label: '1-2 days per week' },
          { value: '3-4', label: '3-4 days per week' },
          { value: '5-6', label: '5-6 days per week' },
          { value: '7', label: '7 days per week' },
        ]}
        value={data.exercise || ''}
        onChange={(e) => handleInputChange('exercise', e.target.value)}
        error={errors.exercise}
        required
      />

      {/* Goal */}
      <div style={{ marginTop: '12px' }}>
        <RadioGroup
          name="goal"
          label="What's Your Goal?"
        options={[
          { value: 'lose', label: 'Fat Loss', description: 'Lose weight while preserving muscle' },
          { value: 'maintain', label: 'Maintenance', description: 'Maintain current weight' },
          { value: 'gain', label: 'Muscle Gain', description: 'Build muscle mass' },
        ]}
        value={data.goal || ''}
          onChange={(value) => handleInputChange('goal', value)}
          error={errors.goal}
          required
        />
      </div>

      {/* Deficit/Surplus Percentage */}
      {(data.goal === 'lose' || data.goal === 'gain') && (
        <SelectField
          name="deficit"
          label={data.goal === 'lose' ? 'Deficit Target' : 'Surplus Target'}
          options={[
            { value: '', label: `Select ${data.goal === 'lose' ? 'deficit' : 'surplus'}`, disabled: true },
            { value: '10', label: '10% (Conservative, sustainable)' },
            { value: '15', label: '15% (Moderate)' },
            { value: '20', label: '20% (Aggressive)' },
            { value: '25', label: '25% (Very aggressive)' },
          ]}
          value={data.deficit?.toString() || ''}
          onChange={(e) => handleInputChange('deficit', parseInt(e.target.value) || '')}
          error={errors.deficit}
          required
        />
      )}

      {/* Goal Weight (optional) - the protein basis when provided */}
      {(data.goal === 'lose' || data.goal === 'gain') && (
        <div style={{ maxWidth: '280px' }}>
          {isMetric ? (
            <FormField
              id="goalWeightKg"
              name="goalWeightKg"
              type="number"
              label="Goal Weight (kg, optional)"
              value={data.goalWeightKg || ''}
              onChange={(e) => {
                const kg = parseInt(e.target.value) || undefined
                onDataChange({
                  ...data,
                  goalWeightKg: kg,
                  goalWeight: kg ? Math.round(kg * 2.205) : undefined,
                })
              }}
              placeholder="e.g., 70"
              min={30}
              max={250}
            />
          ) : (
            <FormField
              id="goalWeight"
              name="goalWeight"
              type="number"
              label="Goal Weight (lbs, optional)"
              value={data.goalWeight || ''}
              onChange={(e) => handleInputChange('goalWeight', parseInt(e.target.value) || '')}
              placeholder={suggested ? `e.g., ${suggested.low}` : 'e.g., 165'}
              min={60}
              max={500}
            />
          )}

          <p style={{ fontFamily: "'Merriweather', Georgia, serif", fontSize: '16px', color: 'var(--soft)', marginTop: '8px', lineHeight: '1.5' }}>
            {suggested
              ? `We set your protein off this number, not your current weight. Most people your height land somewhere between ${suggested.low} and ${suggested.high} lbs. Leave it blank and we will use your current weight.`
              : 'We set your protein off this number, not your current weight. Leave it blank and we will use your current weight.'}
          </p>

          {goalBelowRange && (
            <div style={{ backgroundColor: '#fff', border: '1px solid var(--tan)', borderRadius: '8px', padding: '12px', marginTop: '10px' }}>
              <p style={{ fontFamily: "'Merriweather', Georgia, serif", fontSize: '16px', color: 'var(--ink)', margin: 0, lineHeight: '1.5' }}>
                That is below the healthy range for your height. We will keep your protein at the floor for that range so you are not under-eating it, and this is worth a conversation with your doctor.
              </p>
            </div>
          )}
        </div>
      )}

      {data.goal === 'maintain' && (
        <div style={{ backgroundColor: '#fff', border: '1px solid var(--line)', borderRadius: '8px', padding: '16px' }}>
          <p style={{ fontSize: '16px', color: 'var(--ink)', fontFamily: "'Merriweather', Georgia, serif" }}>
            ℹ️ At maintenance, you'll eat at your TDEE (Total Daily Energy Expenditure).
          </p>
        </div>
      )}

      {/* Diet Type */}
      <div style={{ marginTop: '12px' }}>
        <SelectField
          name="diet"
          label="Diet Preference"
        options={[
          { value: '', label: 'Select diet type', disabled: true },
          { value: 'carnivore', label: '🥩 Carnivore (beef, lamb, eggs, organs)' },
          { value: 'pescatarian', label: '🐟 Pescatarian (fish & seafood only)' },
          { value: 'keto', label: '⚡ Keto (low-carb, fat-focused)' },
          { value: 'lowcarb', label: '🥕 Low-Carb (moderate carbs)' },
        ]}
        value={data.diet || ''}
          onChange={(e) => handleInputChange('diet', e.target.value)}
          error={errors.diet}
          required
        />
      </div>

      {/* The next tap is what subscribes them (CalculatorApp, step 3), so say so
          here and on the button, and name the sender (Brew, 2026-12-31). */}
      <p style={{ fontFamily: "'Merriweather', Georgia, serif", fontSize: '16px', lineHeight: 1.6, color: 'var(--ink)', margin: '28px 0 0' }}>
        This signs you up for our starter emails, weekly newsletter and the odd offer. Unsubscribe anytime and keep your macros.{' '}
        <span style={{ display: 'block', marginTop: '8px' }}>
          Sent by Carnivore Weekly, or our sister site for your diet. Whistler, BC &middot; <a href="mailto:support@carnivoreweekly.com" style={{ color: 'inherit', textDecoration: 'underline' }}>Email us</a> &middot; <a href="/privacy.html" target="_blank" rel="noopener" style={{ color: 'inherit', textDecoration: 'underline' }}>Privacy</a>
        </span>
      </p>

      {/* Navigation Buttons */}
      <div style={{ paddingTop: '24px', display: 'flex', gap: '12px' }}>
        <button
          onClick={onBack}
          style={{
            flex: 1,
            backgroundColor: 'transparent',
            border: '2px solid var(--ink)',
            color: 'var(--ink)',
            fontFamily: "'Playfair Display', Georgia, serif",
            fontSize: '16px',
            fontWeight: '600',
            padding: '12px 16px',
            borderRadius: '8px',
            cursor: 'pointer',
            transition: 'all 0.2s'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'rgba(255, 215, 0, 0.1)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent';
          }}
        >
          Back
        </button>
        <button
          onClick={handleContinue}
          style={{
            flex: 1,
            backgroundColor: '#ffd700',
            color: '#1a120b',
            fontFamily: "'Playfair Display', Georgia, serif",
            fontSize: '16px',
            fontWeight: '600',
            padding: '12px 16px',
            borderRadius: '8px',
            border: 'none',
            cursor: 'pointer',
            transition: 'all 0.2s'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = '#e6c200';
            e.currentTarget.style.transform = 'translateY(-1px)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = '#ffd700';
            e.currentTarget.style.transform = 'translateY(0)';
          }}
        >
          Subscribe &amp; See My Macros
        </button>
      </div>
    </div>
  )
}
