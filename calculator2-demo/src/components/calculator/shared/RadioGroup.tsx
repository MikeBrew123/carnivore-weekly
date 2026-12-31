import { ReactNode } from 'react'

interface RadioOption {
  value: string
  label: string
  description?: string
}

interface RadioGroupProps {
  name: string
  label: string
  options: RadioOption[]
  value: string
  onChange: (value: string) => void
  error?: string
  required?: boolean
  helpText?: string
}

export default function RadioGroup({
  name,
  label,
  options,
  value,
  onChange,
  error,
  required,
  helpText,
}: RadioGroupProps) {
  return (
    <fieldset className="w-full">
      <legend
        style={{
          display: 'block',
          color: 'var(--ink)',
          fontFamily: "'Merriweather', Georgia, serif",
          fontSize: '16px',
          fontWeight: '500',
          marginBottom: '1px'
        }}
      >
        {label}
        {required && <span style={{ color: '#b91c1c', marginLeft: '4px' }}>*</span>}
      </legend>

      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {options.map((option) => (
          <label key={option.value} style={{ display: 'flex', alignItems: 'flex-start', cursor: 'pointer', gap: '12px', padding: '11px 0' }}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={(e) => onChange(e.target.value)}
              required={required}
              style={{
                marginTop: '1px',
                width: '24px',
                height: '24px',
                cursor: 'pointer',
                accentColor: 'var(--brown)'
              }}
            />
            <div style={{ flex: 1 }}>
              <span
                style={{
                  fontSize: '16px',
                  fontWeight: '500',
                  color: 'var(--ink)',
                  fontFamily: "'Merriweather', Georgia, serif"
                }}
              >
                {option.label}
              </span>
              {option.description && (
                <p style={{ fontSize: '16px', color: 'var(--soft)', marginTop: '4px', fontFamily: "'Merriweather', Georgia, serif" }}>
                  {option.description}
                </p>
              )}
            </div>
          </label>
        ))}
      </div>

      {error && (
        <p style={{ color: '#b91c1c', fontFamily: "'Merriweather', Georgia, serif", fontSize: '16px', marginTop: '8px' }}>
          {error}
        </p>
      )}
      {helpText && !error && (
        <p style={{ color: 'var(--soft)', fontFamily: "'Merriweather', Georgia, serif", fontSize: '16px', marginTop: '8px' }}>
          {helpText}
        </p>
      )}
    </fieldset>
  )
}
