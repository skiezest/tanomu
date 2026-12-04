import { useEffect, useState } from 'react'
import { revealDuration } from './pointer'

/**
 * Text that types itself out, for what the agent typed. The full text is laid
 * out invisibly underneath, so the label is its final width from the first
 * letter and nothing around it shifts.
 */
export function Typed({ text, play }: { text: string; play: boolean }) {
  const [count, setCount] = useState(play ? 0 : text.length)

  useEffect(() => {
    if (!play) {
      setCount(text.length)
      return
    }
    const total = revealDuration(text)
    const start = performance.now()
    let frame = 0
    const step = (now: number) => {
      const shown = total === 0 ? text.length : Math.min(text.length, Math.ceil(((now - start) / total) * text.length))
      setCount(shown)
      if (shown < text.length) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [text, play])

  return (
    <span className="stage-typed">
      <span className="stage-typed__full">{text}</span>
      <span className="stage-typed__shown">
        {text.slice(0, count)}
        <span className="stage-typed__caret" />
      </span>
    </span>
  )
}
