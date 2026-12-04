import { AnimatePresence, motion } from 'motion/react'
import { Mic } from '@/ds/icons'
import { IconButton, Tooltip, cx, ease } from '@/ds'
import { DICTATE_BINDING } from './session'
import type { Dictation } from './useDictation'
import { VoiceWave } from './VoiceWave'
import './DictateButton.css'

/** Mic toggle for a message box. While listening, a small wave beside it follows your voice. */
export function DictateButton({ dictation, className }: { dictation: Dictation; className?: string }) {
  const on = dictation.status !== 'idle'
  return (
    <span className={cx('dictate', className)} data-status={dictation.status}>
      <Tooltip label={on ? 'Stop dictating' : 'Dictate, or hold Space'} shortcut={on ? 'escape' : DICTATE_BINDING}>
        <IconButton
          className="dictate-button"
          data-status={dictation.status}
          size="sm"
          variant="ghost"
          active={on}
          aria-pressed={on}
          icon={<Mic />}
          label={on ? 'Stop dictating' : 'Dictate'}
          onClick={dictation.toggle}
        />
      </Tooltip>
      <AnimatePresence initial={false}>
        {dictation.status === 'listening' && (
          <motion.span
            className="dictate__wave"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 'auto', opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: ease.out }}
          >
            <VoiceWave />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}
