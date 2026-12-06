import { useState, type RefObject } from 'react'
import { SendButton, TextArea } from '@/ds'
import { AttachButton, AttachmentStrip } from '@/features/board/Attachments'
import { DictateButton, DictationOverlay, useDictation } from '@/features/dictation'
import { LinkChips } from '@/features/links'
import { ModelPicker } from '@/features/board/ModelPicker'
import { isEffort } from '@shared/effort'
import { delegateFallbackModel } from '@shared/lean-runs'
import { isPanel } from '@/state/owner'
import { useScop } from '@/state/store'
import { replyKeys } from './keys'
import { ViewChip } from './ViewChip'
import type { ViewContext } from './context'
import type { Draft } from './useDraft'
import './DelegateComposer.css'

interface DelegateComposerProps {
  draft: Draft
  busy: boolean
  onSend: () => void
  /** ⌘⇧↵ while the Delegate works: send what's typed now, interrupting it. */
  onSendNow: () => void
  onStop: () => void
  inputRef: RefObject<HTMLTextAreaElement | null>
  /** What the empty box says; the Delegate's usual line unless given. */
  placeholder?: string
  /** What you have open, which goes with the message unless its chip leaves it out. */
  context?: ViewContext
}

/**
 * Message box at the foot of the Delegate. ↵ sends, ⇧↵ adds a line, ⌘⇧D dictates. While the Delegate works, ↵ queues
 * the message for when its turn ends, ⌘⇧↵ sends it now (interrupting), and with the box empty the button stops it.
 */
export function DelegateComposer({ draft, busy, onSend, onSendNow, onStop, inputRef, context, placeholder = 'Tell the Delegate what needs doing…' }: DelegateComposerProps) {
  const dictation = useDictation(inputRef, draft.text, draft.setText)
  const [sent, setSent] = useState(0)
  const send = () => {
    if (draft.isEmpty) return
    dictation.cancel()
    onSend()
    setSent((n) => n + 1)
  }
  const sendNow = () => {
    if (!busy || draft.isEmpty) return false
    dictation.cancel()
    onSendNow()
    setSent((n) => n + 1)
    return true
  }

  const onPaste = (event: React.ClipboardEvent) => {
    const pasted = Array.from(event.clipboardData.files)
    if (!pasted.length) return
    event.preventDefault()
    void draft.addFiles(pasted)
  }

  return (
    <div className="delegate-composer">
      <div className="delegate-composer__box">
        {context && <ViewChip context={context} />}
        <TextArea
          ref={inputRef}
          bare
          rows={1}
          className="delegate-composer__input"
          placeholder={dictation.status === 'listening' ? 'Listening…' : busy ? 'Queue a message for when it finishes…' : placeholder}
          value={draft.text}
          onChange={(event) => draft.setText(event.target.value)}
          onKeyDown={replyKeys(send, sendNow)}
          onPaste={onPaste}
        />
        <DictationOverlay field={inputRef} dictation={dictation} value={draft.text} />
        {draft.links.links.length > 0 && (
          <div className="delegate-composer__files">
            <LinkChips links={draft.links} />
          </div>
        )}
        {draft.files.length > 0 && (
          <div className="delegate-composer__files">
            <AttachmentStrip attachments={draft.files} size="sm" onRemove={draft.removeFile} />
          </div>
        )}
        <div className="delegate-composer__bar">
          <div className="delegate-composer__tools">
            <AttachButton onFiles={(list) => void draft.addFiles(list)} />
            {/* Dictation belongs to the window that holds the microphone; the menu bar panel goes away when you look elsewhere. */}
            {!isPanel && <DictateButton dictation={dictation} />}
            <DelegateModelPicker />
          </div>
          {/* While the Delegate works, the same button queues what's typed, or stops it with the box empty. */}
          <SendButton ready={!draft.isEmpty} sent={sent} shortcut="enter" onSend={send} working={busy} onStop={onStop} queues stopLabel="Stop the Delegate" queueLabel="Queue for when it finishes" />
        </div>
      </div>
    </div>
  )
}

/** The Delegate always runs on Claude Code; its model and effort apply from its next message. */
function DelegateModelPicker() {
  const settings = useScop((s) => s.settings)
  const update = useScop((s) => s.updateSettings)
  return (
    <ModelPicker
      provider="claude"
      fallback={delegateFallbackModel(settings.model)}
      value={settings.delegateModel}
      subject="the Delegate"
      onChange={(delegateModel) => update({ delegateModel })}
      effort={{ value: settings.delegateEffort, fallback: settings.effort, onChange: (picked) => update({ delegateEffort: isEffort(picked) ? picked : undefined }) }}
    />
  )
}
