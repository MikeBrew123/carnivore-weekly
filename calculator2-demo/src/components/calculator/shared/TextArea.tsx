import { TextareaHTMLAttributes } from 'react'

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string
  error?: string
  helpText?: string
  characterCount?: boolean
}

export default function TextArea({
  label,
  error,
  helpText,
  characterCount,
  className = '',
  maxLength,
  value,
  ...props
}: TextAreaProps) {
  const characterLength = typeof value === 'string' ? value.length : 0

  return (
    <div className="w-full">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px' }}>
        <label
          htmlFor={props.id || props.name}
          style={{
            display: 'block',
            color: 'var(--ink)',
            fontFamily: "'Merriweather', Georgia, serif",
            fontSize: '16px',
            fontWeight: '500'
          }}
        >
          {label}
          {props.required && <span style={{ color: '#b91c1c', marginLeft: '4px' }}>*</span>}
        </label>
        {characterCount && maxLength && (
          <span style={{ fontSize: '15px', color: 'var(--soft)', fontFamily: "'Merriweather', Georgia, serif" }}>
            {characterLength}/{maxLength}
          </span>
        )}
      </div>

      <textarea
        {...props}
        value={value}
        maxLength={maxLength}
        style={{
          width: '100%',
          backgroundColor: '#fff',
          border: error ? '1px solid #b91c1c' : '1px solid var(--soft)',
          borderRadius: '8px',
          padding: '12px 16px',
          fontSize: '16px',
          fontFamily: "'Merriweather', Georgia, serif",
          color: 'var(--ink)',
          transition: 'border-color 0.2s, box-shadow 0.2s',
          outline: 'none',
          resize: 'none',
          minHeight: '120px'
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
      />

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
