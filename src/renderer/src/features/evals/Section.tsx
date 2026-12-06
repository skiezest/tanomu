import type { ReactNode } from 'react'

/** One of an eval's sections: a heading, what it holds in a line, and anything that acts on it at the heading's end. */
export function Section({ title, hint, aside, children }: { title: string; hint?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="eval__section" aria-label={title}>
      <div className="eval__section-head">
        <h2 className="eval__heading">{title}</h2>
        {aside}
      </div>
      {hint && <p className="eval__hint">{hint}</p>}
      {children}
    </section>
  )
}
