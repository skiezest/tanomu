import { TextMorph } from 'torph/react'

/**
 * Text that morphs between values letter by letter (torph). Use it where a value
 * changes in place: a status name, a count, the agent's current activity.
 */
export function Morph({ children, className }: { children: string; className?: string }) {
  return (
    <TextMorph as="span" className={className} duration={420} ease="cubic-bezier(0.19, 1, 0.22, 1)">
      {children}
    </TextMorph>
  )
}
