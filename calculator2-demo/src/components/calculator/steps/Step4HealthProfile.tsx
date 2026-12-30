import GoalConflictResolver from '../GoalConflictResolver'
import { FormData } from '../../../types/form'
import FormField from '../shared/FormField'
import TextArea from '../shared/TextArea'
import CheckboxGroup from '../shared/CheckboxGroup'
import SelectField from '../shared/SelectField'
import { useFormStore } from '../../../stores/formStore'
// @ts-ignore — shared plain-JS module, same pattern as api/goal-semantics.js
import { CHECKLIST_COPY, CHECKLIST_GROUPS, toggleChecklist } from '../../../../../api/health-checklist.js'
// @ts-ignore — shared plain-JS module
import { needsKidneyAck, KIDNEY_ACK_SCREEN, KIDNEY_ACK_VERSION } from '../../../../../api/medical-context.js'

interface Step4HealthProfileProps {
  data: FormData
  onDataChange: (data: FormData) => void
  onSubmit: () => void
  onBack: () => void
  onFieldChange?: (fieldName: string) => void
  onSetErrors?: (errors: Record<string, string>) => void
  errors: Record<string, string>
}

export default function Step4HealthProfile({
  data,
  onDataChange,
  onSubmit,
  onBack,
  onFieldChange,
  onSetErrors,
  errors,
}: Step4HealthProfileProps) {
  const { resetForm } = useFormStore()
  /**
   * Apply a patch of one or more fields as a SINGLE update.
   *
   * The stale-closure footgun this removes: the old helper sent
   * `onDataChange({ ...data, [field]: value })`, where `data` is the props object
   * from the current render. The parent merges whatever it receives into the store,
   * so re-sending a whole stale snapshot reverts every field that changed after that
   * render. Two calls in one handler was the visible case (the second discarded the
   * first, so ticking a motivation set `goals` and instantly reverted it), but any
   * update racing a state change had the same defect.
   *
   * Sending a PATCH rather than a snapshot removes the class: nothing unmentioned is
   * ever written back, so an update cannot undo one it does not know about. Multi-field
   * handlers still pass one patch, which keeps the intent obvious and keeps the
   * regression assertion simple.
   */
  const handleInputChanges = (patch: Partial<FormData>) => {
    onDataChange(patch as FormData)
    if (!onFieldChange) return
    // Clear the error for each field the patch actually gives a value to. Fields set
    // to undefined (such as clearing a stale goal resolution) are deliberately not
    // treated as answered.
    for (const [field, value] of Object.entries(patch)) {
      if (value !== '' && value !== undefined && value !== null) {
        onFieldChange(field)
      }
    }
  }

  const handleInputChange = (field: string, value: any) =>
    handleInputChanges({ [field]: value } as Partial<FormData>)

  // Kidney "I understand" (Brew, 2026-10-12). Shown ONLY to a reader whose answers
  // mention their kidneys, decided by the same classifier the report uses. Everyone
  // else never sees it. The copy is the approved text, imported, never retyped here.
  const showKidneyScreen = needsKidneyAck(data)
  const kidneyAcked = showKidneyScreen && data.kidneyRiskAcknowledged === true &&
    data.kidneyAckVersion === KIDNEY_ACK_VERSION
  const setKidneyAck = (checked: boolean) => {
    handleInputChanges({
      kidneyRiskAcknowledged: checked,
      kidneyAckVersion: checked ? KIDNEY_ACK_VERSION : undefined,
    })
    window.gtag?.('event', checked ? 'calculator_kidney_ack_ticked' : 'calculator_kidney_ack_unticked', {
      'event_category': 'calculator',
    })
  }

  // Validate email on blur
  const validateEmail = () => {
    if (data.email) {
      const newErrors = { ...errors }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
        newErrors.email = 'Please enter a valid email'
      } else {
        delete newErrors.email
      }
      onSetErrors?.(newErrors)
    }
  }

  // The health check comes first (Brew, 2026-12-28). A tick on one of the three groups
  // folds the rest of the form away behind one Continue button, which leads to the
  // two-button screen. Unticking brings everything back with its answers in place.
  const checklist: string[] = Array.isArray(data.healthChecklist) ? data.healthChecklist : []
  const checklistStops = checklist.some(v => CHECKLIST_GROUPS.includes(v))

  const handleSubmit = (e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.preventDefault() // Prevent form submission/page reload
    console.log('========== Step4HealthProfile handleSubmit CALLED ==========')
    console.log('[Step4HealthProfile] Email:', data.email)

    const newErrors: Record<string, string> = {}

    if (!data.email) {
      newErrors.email = 'Email is required'
      console.log('[Step4HealthProfile] Validation failed: Email is required')
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      newErrors.email = 'Please enter a valid email'
      console.log('[Step4HealthProfile] Validation failed: Invalid email format')
    }

    if (Object.keys(newErrors).length > 0) {
      onSetErrors?.(newErrors)
      return
    }

    console.log('[Step4HealthProfile] Validation passed, calling onSubmit()')
    onSubmit()
  }

  return (
    <div className="space-y-8">
      {/* The "$29 unlocks your full protocol" callout was removed 2026-12-11 (Brew):
          this step renders only for buyers who have already paid. */}
      <div>
        <h2 style={{ fontSize: '24px', fontWeight: 'bold', color: '#d4a574', marginBottom: '8px', fontFamily: "'Playfair Display', Georgia, serif" }}>
          Tell us more about you
        </h2>
        <p style={{ color: '#666666' }}>
          {/* Sarah, 2026-09-09. The line this replaces promised that the finished
              protocol would be sent to this address. Nothing performs that: the report
              opens on screen, and the only email of it is the one the reader asks for
              by pressing the button. */}
          We emailed your return link to <strong style={{ color: '#d4a574' }}>{data.email}</strong>.
          {' '}Nothing else is sent there unless you press Email My Report.
        </p>
      </div>

      <section
        id="health-checklist"
        aria-labelledby="health-checklist-heading"
        style={{ background: '#fffaf0', border: `2px solid ${errors.healthChecklist ? '#b91c1c' : '#d4a574'}`, borderRadius: '10px', padding: '18px 16px', color: '#1a120b', fontFamily: "'Merriweather', Georgia, serif" }}
      >
        <h3 id="health-checklist-heading" style={{ fontSize: '20px', fontWeight: 'bold', color: '#6b3410', margin: '0 0 8px 0', fontFamily: "'Playfair Display', Georgia, serif" }}>
          {CHECKLIST_COPY.heading}
        </h3>
        <p style={{ fontSize: '17px', lineHeight: 1.6, margin: '0 0 12px 0' }}>{CHECKLIST_COPY.intro}</p>
        {CHECKLIST_COPY.options.map((o: { value: string; label: string; description?: string }) => (
          <label
            key={o.value}
            htmlFor={`health-checklist-${o.value}`}
            style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', padding: '10px 0', fontSize: '17px', lineHeight: 1.5, cursor: 'pointer' }}
          >
            <input
              id={`health-checklist-${o.value}`}
              type="checkbox"
              name="healthChecklist"
              value={o.value}
              checked={checklist.includes(o.value)}
              onChange={() => handleInputChange('healthChecklist', toggleChecklist(checklist, o.value))}
              style={{ width: '26px', height: '26px', flex: '0 0 26px', marginTop: '1px', accentColor: '#8b4513', cursor: 'pointer' }}
            />
            <span>
              {o.label}
              {o.description && (
                <span style={{ display: 'block', fontSize: '15px', color: '#5c4433', marginTop: '4px' }}>{o.description}</span>
              )}
            </span>
          </label>
        ))}
        {errors.healthChecklist && (
          <p role="alert" style={{ color: '#b91c1c', fontSize: '16px', fontWeight: 600, margin: '8px 0 0 0' }}>{errors.healthChecklist}</p>
        )}
        {checklistStops && (
          <button
            type="button"
            id="health-checklist-continue"
            onClick={() => onSubmit()}
            style={{ marginTop: '12px', width: '100%', minHeight: '52px', background: 'linear-gradient(135deg, #ffd700 0%, #e6c200 100%)', color: '#1a120b', fontWeight: 'bold', fontSize: '17px', borderRadius: '8px', border: 'none', cursor: 'pointer', fontFamily: "'Playfair Display', Georgia, serif" }}
          >
            Continue
          </button>
        )}
      </section>

      {!checklistStops && <>
      {/* SECTION 1: Contact Information */}
      <section className="border-t pt-6">
        <h3 style={{ fontSize: '18px', fontWeight: '600', color: '#d4a574', marginBottom: '16px', fontFamily: "'Playfair Display', Georgia, serif" }}>📋 Contact Information</h3>
        <div className="space-y-4">
          <FormField
            id="email"
            name="email"
            type="email"
            label="Email Address"
            value={data.email || ''}
            onChange={(e) => handleInputChange('email', e.target.value)}
            onBlur={validateEmail}
            error={errors.email}
            placeholder="your@email.com"
            required
          />
          <FormField
            id="firstName"
            name="firstName"
            type="text"
            label="First Name"
            value={data.firstName || ''}
            onChange={(e) => handleInputChange('firstName', e.target.value)}
            placeholder="John"
          />
          <FormField
            id="lastName"
            name="lastName"
            type="text"
            label="Last Name"
            value={data.lastName || ''}
            onChange={(e) => handleInputChange('lastName', e.target.value)}
            placeholder="Doe"
          />
        </div>
      </section>

      {/* Personalization sections - always visible (this is the $29 value) */}

      {/* SECTION 2: Health & Medical */}
      <section className="border-t pt-6">
        <h3 style={{ fontSize: '18px', fontWeight: '600', color: '#d4a574', marginBottom: '16px', fontFamily: "'Playfair Display', Georgia, serif" }}>🏥 Health & Medical</h3>
        <div className="space-y-6">
          {/* Medications Textarea */}
          <TextArea
            id="medications"
            name="medications"
            label="Current Medications"
            value={data.medications || ''}
            onChange={(e) => handleInputChange('medications', e.target.value)}
            placeholder="e.g., Metformin, Lisinopril, etc."
            rows={4}
            maxLength={5000}
            helpText="Optional - Helps us provide safe dietary recommendations"
          />

          {/* Health Conditions Checkboxes */}
          <CheckboxGroup
            name="conditions"
            label="Health Conditions (select all that apply)"
            options={[
              { value: 'diabetes', label: 'Diabetes' },
              { value: 'heart-disease', label: 'Heart Disease' },
              { value: 'thyroid', label: 'Thyroid Disorder' },
              { value: 'pcos', label: 'PCOS' },
              { value: 'arthritis', label: 'Joint Pain/Arthritis' },
              { value: 'none', label: 'None of the above' },
            ]}
            values={data.conditions || []}
            onChange={(values) => handleInputChange('conditions', values)}
            helpText="Optional - Select all that apply"
          />

          {/* Other Conditions Text Input */}
          <FormField
            id="otherConditions"
            name="otherConditions"
            type="text"
            label="Other Conditions"
            value={data.otherConditions || ''}
            onChange={(e) => handleInputChange('otherConditions', e.target.value)}
            placeholder="Specify others not listed above"
          />

          {/* Symptoms Checkboxes */}
          <CheckboxGroup
            name="symptoms"
            label="Current Symptoms (select all that apply)"
            options={[
              { value: 'fatigue', label: 'Fatigue/Low Energy' },
              { value: 'brain-fog', label: 'Brain Fog' },
              { value: 'digestive-issues', label: 'Digestive Issues' },
              { value: 'joint-pain', label: 'Joint Pain' },
              { value: 'muscle-soreness', label: 'Muscle Soreness' },
              { value: 'headaches', label: 'Headaches/Migraines' },
              { value: 'skin-issues', label: 'Skin Problems (acne, rashes)' },
              { value: 'sleep-problems', label: 'Sleep Issues' },
              { value: 'mood-changes', label: 'Mood Changes (anxiety, depression)' },
              { value: 'hormonal-issues', label: 'Hormonal Issues' },
              { value: 'weight-issues', label: 'Weight Management' },
              { value: 'none', label: 'None of the above' },
            ]}
            values={Array.isArray(data.symptoms) ? data.symptoms : []}
            onChange={(values) => handleInputChange('symptoms', values)}
            helpText="Optional - Select all that apply"
          />

          {/* Other Symptoms Text Input */}
          <TextArea
            id="otherSymptoms"
            name="otherSymptoms"
            label="Any Other Symptoms Not Listed Above"
            value={data.otherSymptoms || ''}
            onChange={(e) => handleInputChange('otherSymptoms', e.target.value)}
            placeholder="Describe any other symptoms you experience..."
            rows={3}
            helpText="Optional - Tell us about any symptoms not listed above"
          />
        </div>
      </section>

      {/* SECTION 3: Dietary Restrictions */}
      <section className="border-t pt-6">
        <h3 style={{ fontSize: '18px', fontWeight: '600', color: '#d4a574', marginBottom: '16px', fontFamily: "'Playfair Display', Georgia, serif" }}>🍖 Dietary Restrictions</h3>
        <div className="space-y-4">
          <TextArea
            id="allergies"
            name="allergies"
            label="Allergies"
            value={data.allergies || ''}
            onChange={(e) => handleInputChange('allergies', e.target.value)}
            placeholder="List any food allergies (e.g., shellfish, tree nuts)..."
            rows={2}
          />

          <TextArea
            id="avoidFoods"
            name="avoidFoods"
            label="Foods to Avoid"
            value={data.avoidFoods || ''}
            onChange={(e) => handleInputChange('avoidFoods', e.target.value)}
            placeholder="Any foods you want to avoid (preferences, intolerances, etc.)..."
            rows={2}
          />

          <SelectField
            name="dairyTolerance"
            label="Dairy Tolerance"
            options={[
              { value: '', label: 'Select dairy tolerance', disabled: true },
              { value: 'none', label: 'No dairy at all' },
              { value: 'butter-only', label: 'Butter only' },
              { value: 'some', label: 'Some dairy (cheese, heavy cream)' },
              { value: 'full', label: 'Full dairy tolerance' },
            ]}
            value={data.dairyTolerance || ''}
            onChange={(e) => handleInputChange('dairyTolerance', e.target.value)}
          />
        </div>
      </section>

      {/* SECTION 4: Diet History */}
      <section className="border-t pt-6">
        <h3 style={{ fontSize: '18px', fontWeight: '600', color: '#d4a574', marginBottom: '16px', fontFamily: "'Playfair Display', Georgia, serif" }}>📖 Your Diet Journey</h3>
        <div className="space-y-4">
          <TextArea
            id="previousDiets"
            name="previousDiets"
            label="Previous Diets Tried"
            value={data.previousDiets || ''}
            onChange={(e) => handleInputChange('previousDiets', e.target.value)}
            placeholder="What diets have you tried before? How long? Results?..."
            rows={3}
          />

          <TextArea
            id="whatWorked"
            name="whatWorked"
            label="What Worked for You"
            value={data.whatWorked || ''}
            onChange={(e) => handleInputChange('whatWorked', e.target.value)}
            placeholder="Which approaches gave you the best results?..."
            rows={3}
          />

          <SelectField
            name="carnivoreExperience"
            label="Carnivore Experience"
            options={[
              { value: '', label: 'Select your experience level', disabled: true },
              { value: 'new', label: 'Completely new to carnivore' },
              { value: 'weeks', label: 'A few weeks' },
              { value: 'months', label: 'Several months' },
              { value: 'years', label: 'Over a year' },
            ]}
            value={data.carnivoreExperience || ''}
            onChange={(e) => handleInputChange('carnivoreExperience', e.target.value)}
          />
        </div>
      </section>

      {/* SECTION 5: Lifestyle & Preferences */}
      <section className="border-t pt-6">
        <h3 style={{ fontSize: '18px', fontWeight: '600', color: '#d4a574', marginBottom: '16px', fontFamily: "'Playfair Display', Georgia, serif" }}>🏠 Lifestyle & Preferences</h3>
        <div className="space-y-4">
          <SelectField
            name="cookingSkill"
            label="Cooking Skill"
            options={[
              { value: '', label: 'Select your skill level', disabled: true },
              { value: 'beginner', label: 'Beginner (basic cooking)' },
              { value: 'intermediate', label: 'Intermediate (comfortable in kitchen)' },
              { value: 'advanced', label: 'Advanced (experienced cook)' },
            ]}
            value={data.cookingSkill || ''}
            onChange={(e) => handleInputChange('cookingSkill', e.target.value)}
          />

          <SelectField
            name="mealPrepTime"
            label="Meal Prep Time Available"
            options={[
              { value: '', label: 'Select time availability', disabled: true },
              { value: 'minimal', label: 'Minimal (quick meals only)' },
              { value: 'some', label: 'Some (30-60 min/day)' },
              { value: 'lots', label: 'Plenty (enjoy meal prep)' },
            ]}
            value={data.mealPrepTime || ''}
            onChange={(e) => handleInputChange('mealPrepTime', e.target.value)}
          />

          <SelectField
            name="budget"
            label="Budget"
            options={[
              { value: '', label: 'Select your budget level', disabled: true },
              { value: 'tight', label: 'Tight budget' },
              { value: 'moderate', label: 'Moderate budget' },
              { value: 'flexible', label: 'Flexible budget' },
            ]}
            value={data.budget || ''}
            onChange={(e) => handleInputChange('budget', e.target.value)}
          />

          <SelectField
            name="familySituation"
            label="Family Situation"
            options={[
              { value: '', label: 'Select your situation', disabled: true },
              { value: 'solo', label: 'Cooking for myself' },
              { value: 'partner', label: 'Partner/spouse' },
              { value: 'family-with-kids', label: 'Family with kids' },
              { value: 'large-household', label: 'Large household (4+)' },
            ]}
            value={data.familySituation || ''}
            onChange={(e) => handleInputChange('familySituation', e.target.value)}
          />

          <SelectField
            name="workTravel"
            label="Work Schedule"
            options={[
              { value: '', label: 'Select your schedule', disabled: true },
              { value: 'office', label: 'Regular office hours' },
              { value: 'remote', label: 'Work from home' },
              { value: 'shift-work', label: 'Shift work' },
              { value: 'travel', label: 'Frequent travel' },
            ]}
            value={data.workTravel || ''}
            onChange={(e) => handleInputChange('workTravel', e.target.value)}
          />
        </div>
      </section>

      {/* SECTION 6: Goals & Challenges */}
      <section className="border-t pt-6">
        <h3 style={{ fontSize: '18px', fontWeight: '600', color: '#d4a574', marginBottom: '16px', fontFamily: "'Playfair Display', Georgia, serif" }}>🎯 Your Goals</h3>
        <div className="space-y-4">
          <div style={{ paddingLeft: '8px' }}>
            <CheckboxGroup
              name="goals"
              label="What are you hoping to achieve?"
              options={[
                { value: 'weightloss', label: 'Weight loss / fat loss' },
                { value: 'mental', label: 'Mental clarity / focus' },
                { value: 'guthealth', label: 'Gut health / digestion' },
                { value: 'inflammation', label: 'Reduce inflammation' },
                { value: 'energy', label: 'More energy' },
                { value: 'athletic', label: 'Athletic performance' },
                { value: 'hormones', label: 'Hormone balance' },
              ]}
              values={data.goals || []}
              error={errors.goals}
              onChange={(values) =>
                // Changing the motivations can create a brand new contradiction, or
                // remove the one that was already answered. Either way the previous
                // answer no longer describes the current selection, so it is cleared
                // in the SAME patch and asked again rather than carried forward stale.
                handleInputChanges({ goals: values, primaryGoalConfirmed: undefined })
              }
            />
            <GoalConflictResolver
              data={data}
              onResolve={(primaryGoal) =>
                // The customer's explicit choice becomes the authoritative goal, the
                // confirmation and its timestamp land with it in one patch. The
                // motivations they ticked are kept exactly as they are: they are still
                // true things the customer wants, they just do not set the calories.
                handleInputChanges({
                  goal: primaryGoal,
                  primaryGoalConfirmed: true,
                  primaryGoalConfirmedAt: new Date().toISOString(),
                })
              }
            />
          </div>

          <TextArea
            id="biggestChallenge"
            name="biggestChallenge"
            label="Biggest Challenge"
            value={data.biggestChallenge || ''}
            onChange={(e) => handleInputChange('biggestChallenge', e.target.value)}
            placeholder="What's your biggest obstacle to sticking with a diet?..."
            rows={3}
          />

          <TextArea
            id="additionalNotes"
            name="additionalNotes"
            label="Anything Else?"
            value={data.additionalNotes || ''}
            onChange={(e) => handleInputChange('additionalNotes', e.target.value)}
            placeholder="Anything else we should know to personalize your protocol?..."
            rows={3}
          />
        </div>
      </section>

      {/* Submit Section */}
      <section className="border-t pt-8 space-y-4">
        <p className="text-sm text-gray-600">
          Your information is secure and will be used only to generate your personalized nutrition protocol.
        </p>

        {showKidneyScreen && (
          <div
            id="kidney-understand"
            role="group"
            aria-labelledby="kidney-understand-heading"
            style={{
              background: '#fff4f2',
              border: '2px solid #b91c1c',
              borderRadius: '10px',
              padding: '18px 16px',
              color: '#1a120b',
              fontFamily: "'Merriweather', Georgia, serif",
            }}
          >
            <h3
              id="kidney-understand-heading"
              style={{ fontSize: '20px', fontWeight: 'bold', color: '#991b1b', margin: '0 0 10px 0', fontFamily: "'Playfair Display', Georgia, serif" }}
            >
              {KIDNEY_ACK_SCREEN.heading}
            </h3>
            <p style={{ fontSize: '17px', lineHeight: 1.6, margin: '0 0 16px 0' }}>{KIDNEY_ACK_SCREEN.body}</p>
            <label
              htmlFor="kidneyRiskAcknowledged"
              style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', fontSize: '17px', lineHeight: 1.5, fontWeight: 600, cursor: 'pointer' }}
            >
              <input
                id="kidneyRiskAcknowledged"
                type="checkbox"
                checked={kidneyAcked}
                onChange={(e) => setKidneyAck(e.target.checked)}
                style={{ width: '26px', height: '26px', flex: '0 0 26px', marginTop: '2px', accentColor: '#b91c1c', cursor: 'pointer' }}
              />
              <span>{KIDNEY_ACK_SCREEN.checkbox}</span>
            </label>
            {!kidneyAcked && (
              <p style={{ fontSize: '16px', lineHeight: 1.55, color: '#5c4433', margin: '12px 0 0 38px' }}>
                {KIDNEY_ACK_SCREEN.unchecked}
              </p>
            )}
          </div>
        )}

        {/* Submission errors (e.g. report generation failed) must be visible —
            they used to be set in state but never rendered, leaving paying
            users with a button that silently did nothing */}
        {errors.submit && (
          <div
            id="step4-submit-error"
            role="alert"
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid #ef4444',
              borderRadius: '8px',
              padding: '14px 16px',
              color: '#b91c1c',
              fontSize: '14px',
              lineHeight: 1.6,
              fontFamily: "'Merriweather', Georgia, serif",
            }}
          >
            {errors.submit}
          </div>
        )}

        <div style={{ display: 'flex', gap: '12px' }}>
          <button
            type="button"
            onClick={() => {
              window.gtag?.('event', 'calculator_step4_back_click', {
                'event_category': 'calculator',
                'event_label': 'step4_back_clicked'
              })
              onBack()
            }}
            style={{
              flex: '0 0 30%',
              backgroundColor: 'transparent',
              border: '2px solid #ffd700',
              color: '#ffd700',
              fontFamily: "'Playfair Display', Georgia, serif",
              fontSize: '16px',
              fontWeight: '600',
              padding: '14px 16px',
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
            type="button"
            onClick={handleSubmit}
            style={{
              flex: 1,
              background: 'linear-gradient(135deg, #ffd700 0%, #e6c200 100%)',
              color: '#1a120b',
              fontWeight: 'bold',
              padding: '14px 24px',
              fontSize: '16px',
              borderRadius: '8px',
              border: 'none',
              cursor: 'pointer',
              transition: 'all 0.2s',
              fontFamily: "'Playfair Display', Georgia, serif",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.boxShadow = '0 6px 20px rgba(255, 215, 0, 0.3)';
              e.currentTarget.style.transform = 'translateY(-2px)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.boxShadow = '0 4px 15px rgba(255, 215, 0, 0.2)';
              e.currentTarget.style.transform = 'translateY(0)';
            }}
          >
            {kidneyAcked ? KIDNEY_ACK_SCREEN.button : 'Generate My Protocol'}
          </button>
        </div>

        {/* Start Over — paid users keep their purchase (isPremium + assessmentId
            survive resetForm); the server still allows only one generated
            report per purchase */}
        <div style={{ textAlign: 'center' }}>
          <button
            type="button"
            onClick={() => {
              const confirmed = window.confirm("Are you sure? This clears your answers and returns to Step 1. Your purchase stays attached to this browser.")
              if (confirmed) {
                window.gtag?.('event', 'calculator_start_over_click', {
                  'event_category': 'calculator',
                  'event_label': 'start_over_step4'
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
              background: 'none', border: 'none', color: '#8b7355', fontSize: '14px',
              textDecoration: 'underline', cursor: 'pointer', padding: '8px', marginTop: '4px',
              fontFamily: "'Playfair Display', Georgia, serif"
            }}
          >
            ↺ Start Over (wrong diet type or details?)
          </button>
        </div>
      </section>
      </>}
    </div>
  )
}
