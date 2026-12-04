import type { Priority } from '@shared/types'

export const priorityLabels: Record<Priority, string> = {
  0: 'No priority',
  1: 'Urgent',
  2: 'High',
  3: 'Medium',
  4: 'Low',
}

/** Signal-bar priority glyph; urgent is a filled alert square. */
export function PriorityIcon({ priority, size = 14 }: { priority: Priority; size?: number }) {
  if (priority === 1) {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden style={{ flex: 'none' }}>
        <rect x="1" y="1" width="12" height="12" rx="3" fill="var(--accent-orange)" />
        <path d="M7 4v3.6" stroke="var(--bg-island-solid)" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="7" cy="10" r="0.9" fill="var(--bg-island-solid)" />
      </svg>
    )
  }
  if (priority === 0) {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden style={{ flex: 'none' }}>
        {[2, 6, 10].map((x) => (
          <rect key={x} x={x} y="6.4" width="2" height="1.2" rx="0.6" fill="var(--fg-quaternary)" />
        ))}
      </svg>
    )
  }
  const lit = 5 - priority // high 3 bars, medium 2, low 1
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden style={{ flex: 'none' }}>
      {[0, 1, 2].map((i) => (
        <rect
          key={i}
          x={1.5 + i * 4}
          y={9 - i * 3}
          width="3"
          height={3 + i * 3}
          rx="1"
          fill={i < lit ? 'var(--fg-secondary)' : 'var(--border-strong)'}
        />
      ))}
    </svg>
  )
}
