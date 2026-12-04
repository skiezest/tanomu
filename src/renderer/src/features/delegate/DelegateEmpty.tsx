import { ArrowUpRight } from '@/ds/icons'
import './DelegateEmpty.css'

/** One of each: capture work, ask what's waiting, change the app. */
const EXAMPLES = ['Find out why the app starts slowly, and fix it', 'What’s blocked?', 'Switch to light mode']

/** First open: what the Delegate is for, and a few things to say to it. */
export function DelegateEmpty({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="delegate-empty">
      <h2 className="delegate-empty__title">What should get done?</h2>
      <p className="delegate-empty__body">
        Throw work at it and tickets come out, already running. Questions and reviews wait at the top. Ask it to change anything in Tanomu; small jobs it just does.
      </p>
      <div className="delegate-empty__examples">
        {EXAMPLES.map((prompt) => (
          <button key={prompt} type="button" className="delegate-empty__example" onClick={() => onPick(prompt)}>
            <span>{prompt}</span>
            <ArrowUpRight size={13} />
          </button>
        ))}
      </div>
    </div>
  )
}
