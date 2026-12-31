import { SelectHTMLAttributes } from 'react'

interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label: string
  options: SelectOption[]
  error?: string
  helpText?: string
  placeholder?: string
}

export default function SelectField({
  label,
  options,
  error,
  helpText,
  placeholder,
  className = '',
  ...props
}: SelectFieldProps) {
  return (
    <div className="w-full">
      <label
        htmlFor={props.id || props.name}
        style={{
          display: 'block',
          color: 'var(--ink)',
          fontFamily: "'Merriweather', Georgia, serif",
          fontSize: '16px',
          fontWeight: '500',
          marginBottom: '8px'
        }}
      >
        {label}
        {props.required && <span style={{ color: '#b91c1c', marginLeft: '4px' }}>*</span>}
      </label>

      <select
        {...props}
        style={{
          width: '100%',
          backgroundColor: '#fff',
          border: error ? '1px solid #b91c1c' : '1px solid var(--soft)',
          borderRadius: '8px',
          padding: '12px 16px',
          fontSize: '18px',
          fontFamily: "'Merriweather', Georgia, serif",
          color: 'var(--ink)',
          transition: 'border-color 0.2s, box-shadow 0.2s',
          outline: 'none',
          appearance: 'none',
          backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3E%3Cpath stroke='%231a120b' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3E%3C/svg%3E")`,
          backgroundPosition: 'right 0.5rem center',
          backgroundRepeat: 'no-repeat',
          backgroundSize: '1.5em 1.5em',
          paddingRight: '2.5rem',
          cursor: 'pointer'
        }}
        onFocus={(e) => {
          e.currentTarget.style.borderColor = 'var(--ink)';
          e.currentTarget.style.boxShadow = '0 0 0 3px rgba(26, 18, 11, 0.25)';
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          e.currentTarget.style.borderColor = error ? '#b91c1c' : 'var(--soft)';
          e.currentTarget.style.boxShadow = 'none';
          props.onBlur?.(e);
        }}
        className={className}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((option) => (
          <option
            key={option.value}
            value={option.value}
            disabled={option.disabled}
          >
            {option.label}
          </option>
        ))}
      </select>

      {error && (
        <p style={{ color: '#b91c1c', fontFamily: "'Merriweather', Georgia, serif", fontSize: '16px', marginTop: '6px' }}>
          {error}
        </p>
      )}
      {helpText && !error && (
        <p style={{ color: 'var(--soft)', fontFamily: "'Merriweather', Georgia, serif", fontSize: '16px', marginTop: '6px' }}>
          {helpText}
        </p>
      )}
    </div>
  )
}
