import type { AccentName, StatusCategory } from '@shared/types'
import { accent } from './Badge'

interface StatusIconProps {
  category: StatusCategory
  color: AccentName
  size?: number
}

/** Linear-style status glyphs: the circle fills as work progresses. */
export function StatusIcon({ category, color, size = 14 }: StatusIconProps) {
  const stroke = accent(color)
  const c = 7
  const r = 6
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden style={{ flex: 'none' }}>
      {category === 'backlog' && <circle cx={c} cy={c} r={r} stroke={stroke} strokeWidth="1.5" strokeDasharray="1.4 1.74" />}
      {(category === 'todo' || category === 'active' || category === 'input' || category === 'review') && (
        <circle cx={c} cy={c} r={r} stroke={stroke} strokeWidth="1.5" />
      )}
      {category === 'active' && <Pie fraction={0.5} color={stroke} />}
      {category === 'input' && <path d="M7 4.2v3.2" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" />}
      {category === 'input' && <circle cx={c} cy="9.6" r="0.9" fill={stroke} />}
      {category === 'review' && <Pie fraction={0.75} color={stroke} />}
      {category === 'done' && (
        <>
          <circle cx={c} cy={c} r={7} fill={stroke} />
          <path d="M4.2 7.2 6.1 9l3.7-4" stroke="var(--bg-island-solid)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {category === 'canceled' && (
        <>
          <circle cx={c} cy={c} r={7} fill={stroke} />
          <path d="m4.9 4.9 4.2 4.2m0-4.2L4.9 9.1" stroke="var(--bg-island-solid)" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  )
}

/** A pie wedge from 12 o'clock, clockwise. */
function Pie({ fraction, color }: { fraction: number; color: string }) {
  const r = 3.5
  const angle = fraction * 2 * Math.PI
  const x = 7 + r * Math.sin(angle)
  const y = 7 - r * Math.cos(angle)
  const large = fraction > 0.5 ? 1 : 0
  return <path d={`M7 7V${7 - r}A${r} ${r} 0 ${large} 1 ${x} ${y}Z`} fill={color} />
}
