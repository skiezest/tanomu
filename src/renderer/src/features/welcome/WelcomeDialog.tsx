import type { ReactNode } from 'react'
import { SquareKanban, Laptop, Waypoints } from '@/ds/icons'
import { Button, Dialog } from '@/ds'
import { WelcomeDemo } from './WelcomeDemo'
import './WelcomeDialog.css'

interface WelcomeDialogProps {
  open: boolean
  onClose: () => void
}

const POINTS: { icon: ReactNode; text: string }[] = [
  { icon: <SquareKanban size={16} />, text: 'Delegate tasks on the board' },
  { icon: <Waypoints size={16} />, text: 'Give agents context with mind maps' },
  { icon: <Laptop size={16} />, text: 'Run on your Macs, check in from anywhere' },
]

/** First-run welcome: the board demo on top, what Tanomu does below, one way forward. */
export function WelcomeDialog({ open, onClose }: WelcomeDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} size="lg" label="Welcome to Tanomu">
      <div className="welcome">
        <div className="welcome__demo">
          <WelcomeDemo />
        </div>
        <div className="welcome__body">
          <div className="welcome__title">Welcome to Tanomu</div>
          <ul className="welcome__points">
            {POINTS.map((point) => (
              <li key={point.text} className="welcome__point">
                <span className="welcome__icon">{point.icon}</span>
                {point.text}
              </li>
            ))}
          </ul>
        </div>
        <footer className="welcome__footer">
          <Button variant="primary" size="lg" onClick={onClose}>
            Get started
          </Button>
        </footer>
      </div>
    </Dialog>
  )
}
