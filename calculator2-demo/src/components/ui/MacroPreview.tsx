import { MacroResults } from '../../types/form'
import { motion } from 'framer-motion'

interface MacroPreviewProps {
  macros: MacroResults | null
  loading?: boolean
}

export default function MacroPreview({ macros, loading }: MacroPreviewProps) {
  if (!macros) return null

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1,
      },
    },
  }

  const fatShare = macros.calories > 0 ? Math.round((macros.fat * 9 / macros.calories) * 100) : 0
  const card = { backgroundColor: '#fff', borderRadius: '8px', padding: '12px 10px', textAlign: 'center' as const, border: '1px solid var(--line)' }
  const label = { fontSize: '15px', color: 'var(--soft)', margin: '0 0 4px', fontFamily: "'Merriweather', Georgia, serif" }
  const value = { fontSize: '24px', fontWeight: 'bold', color: 'var(--ink)', margin: 0, lineHeight: 1.2, fontFamily: "'Playfair Display', Georgia, serif" }
  const unit = { fontSize: '15px', color: 'var(--soft)', margin: '2px 0 0', fontFamily: "'Merriweather', Georgia, serif" }

  const itemVariants = {
    hidden: { opacity: 0, y: 10 },
    visible: { opacity: 1, y: 0 },
  }

  return (
    <motion.div
      style={{
        backgroundColor: '#fff',
        borderRadius: '12px',
        padding: '18px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        border: '1px solid var(--line)',
        boxShadow: '0 4px 20px rgba(0, 0, 0, 0.15)'
      }}
      className="cw-macro-preview"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      <h3 style={{ fontFamily: "'Playfair Display', Georgia, serif", color: 'var(--ink)', textAlign: 'center', margin: 0, fontSize: '20px', fontWeight: '600' }}>Your Macros Preview</h3>

      {/* Phase 1 (2026-12-11): two columns at every width. On a phone the old
          one-column stack was six cards tall and pushed the first $29 button about
          two screens down. Calories spans the full row; the fat share of calories
          now sits inside the fat card instead of its own card. */}
      <div className="grid grid-cols-2 gap-3">
        <motion.div className="col-span-2" style={{ ...card, padding: '14px 12px' }} variants={itemVariants}>
          <p style={label}>Daily Calories</p>
          <p style={{ ...value, fontSize: '30px' }}>{macros.calories}</p>
          <p style={unit}>kcal a day</p>
        </motion.div>

        <motion.div style={card} variants={itemVariants}>
          <p style={label}>Maintenance</p>
          <p style={value}>{macros.tdee}</p>
          <p style={unit}>TDEE</p>
        </motion.div>

        <motion.div style={{ ...card, borderLeft: '4px solid #166534' }} variants={itemVariants}>
          <p style={label}>🥩 Protein</p>
          <p style={{ ...value, color: '#166534' }}>{macros.protein}g</p>
        </motion.div>

        <motion.div style={{ ...card, borderLeft: '4px solid #f59e0b' }} variants={itemVariants}>
          <p style={label}>🧈 Fat</p>
          <p style={{ ...value, color: '#8a4b08' }}>{macros.fat}g</p>
          <p style={unit}>{fatShare}% of calories</p>
        </motion.div>

        <motion.div style={card} variants={itemVariants}>
          <p style={label}>Carbs</p>
          <p style={value}>{macros.carbs}g</p>
        </motion.div>
      </div>

      {loading && (
        <div className="text-center py-4">
          <div className="inline-block animate-spin rounded-full h-6 w-6 border-b-2 border-primary" />
        </div>
      )}
    </motion.div>
  )
}
