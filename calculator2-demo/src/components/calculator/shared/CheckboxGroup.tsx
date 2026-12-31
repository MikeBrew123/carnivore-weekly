interface CheckboxOption {
  value: string
  label: string
  description?: string
}

interface CheckboxGroupProps {
  name: string
  label: string
  options: CheckboxOption[]
  values: string[]
  onChange: (values: string[]) => void
  error?: string
  required?: boolean
  helpText?: string
}

export default function CheckboxGroup({
  name,
  label,
  options,
  values,
  onChange,
  error,
  required,
  helpText,
}: CheckboxGroupProps) {
  const toggleValue = (value: string) => {
    const newValues = values.includes(value)
      ? values.filter(v => v !== value)
      : [...values, value]
    onChange(newValues)
  }

  return (
    <fieldset className="w-full" style={{ paddingLeft: '16px' }}>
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
              type="checkbox"
              name={name}
              value={option.value}
              checked={values.includes(option.value)}
              onChange={() => toggleValue(option.value)}
              required={required && values.length === 0}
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
