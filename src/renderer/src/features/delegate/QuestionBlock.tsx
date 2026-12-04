import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, CornerDownRight } from '@/ds/icons'
import type { DelegateMessage, Project, Task } from '@shared/types'
import { SendButton, StatusIcon, TextArea, ease } from '@/ds'
import { sendToAgent } from '@/features/board'
import { Markdown } from '@/features/board/Markdown'
import { parseQuestion } from '@/features/board/question'
import { ChoiceList } from '@/features/board/ChoiceList'
import { needsInput } from '@/features/board/taskMeta'
import { fullDate, timeAgo, useNow } from '@/features/board/time'
import { taskKey, useScop } from '@/state/store'
import { replyKeys } from './keys'
import { openTask } from './openTask'
import { answerOf } from './questions'
import { SnippetView, answerSnippet } from '@/features/snippets'
import './QuestionBlock.css'

type QuestionMessage = DelegateMessage & { question: NonNullable<DelegateMessage['question']> }

/**
 * A task agent's question, relayed into the Delegate conversation. It is a view
 * of the same question the board card and the ticket show: answering here posts
 * the reply on the task's thread and resumes its agent, and an answer given on
 * the card or in the ticket settles it here too. Once settled it folds to a line.
 */
export function QuestionBlock({ message }: { message: QuestionMessage }) {
  const { taskId, entryId } = message.question
  const task = useScop((s) => s.tasks.find((t) => t.id === taskId))
  const project = useScop((s) => s.projects.find((p) => p.id === task?.projectId))
  if (!task || !project) return <div className="delegate-question__settled">This task was deleted</div>

  const entry = task.thread.find((e) => e.id === entryId)
  const snippet = entry?.kind === 'message' ? entry.snippet : undefined
  const question = entry?.kind === 'message' ? entry.text || snippet?.title || '' : 'Needs your input.'
  const { prompt, options, multiple } = parseQuestion(question, entry?.kind === 'message' ? entry.choices : undefined)
  const answer = answerOf(task, entryId)
  // With a snippet, its own title heads it: only the agent's words go above.
  const body = snippet ? (entry?.kind === 'message' ? entry.text : '') : prompt || question
  const open = !answer && needsInput(task, project)
  const key = taskKey(project, task)

  return (
    <AnimatePresence mode="wait" initial={false}>
      {open ? (
        <motion.div key="open" className="delegate-question" exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.14, ease: ease.out }}>
          <QuestionHeader task={task} project={project} at={message.createdAt} />
          {body && <Markdown text={body} className="delegate-question__body" />}
          {snippet ? (
            // The task asked with a snippet: answering it here is answering it on the task.
            <SnippetView snippet={snippet} draftKey={entryId} onAnswer={(action, picks) => void answerSnippet({ kind: 'task', taskId, entryId }, action, picks)} />
          ) : options.length > 0 ? (
            <ChoiceList className="delegate-question__options" id={entryId} options={options} multiple={multiple} skippable onAnswer={(text) => void sendToAgent(task.id, text)} />
          ) : (
            <QuickReply placeholder={`Answer ${key}…`} onSend={(text) => void sendToAgent(task.id, text)} />
          )}
        </motion.div>
      ) : (
        <motion.button
          key="settled"
          type="button"
          className="delegate-question__settled"
          title={question}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: ease.out }}
          onClick={() => openTask(project, task.id)}
        >
          {answer ? <Check size={12} className="delegate-question__check" /> : <CornerDownRight size={12} />}
          <span className="delegate-question__key">{key}</span>
          {answer ? (
            <span className="delegate-question__answer">
              You answered · <Markdown text={answer.text} inline />
            </span>
          ) : (
            <span className="delegate-question__answer">Handled on the task</span>
          )}
        </motion.button>
      )}
    </AnimatePresence>
  )
}

function QuestionHeader({ task, project, at }: { task: Task; project: Project; at: string }) {
  const now = useNow()
  return (
    <button type="button" className="delegate-question__head" title={task.title} onClick={() => openTask(project, task.id)}>
      <StatusIcon category="input" color="orange" size={12} />
      <span className="delegate-question__who">
        <span className="delegate-question__key">{taskKey(project, task)}</span> needs you
      </span>
      <span className="delegate-question__title">{task.title}</span>
      <time className="delegate-question__time" dateTime={at} title={fullDate(at)}>
        {timeAgo(at, now)}
      </time>
    </button>
  )
}

function QuickReply({ placeholder, onSend }: { placeholder: string; onSend: (text: string) => void }) {
  const [text, setText] = useState('')
  const send = () => {
    if (!text.trim()) return
    onSend(text.trim())
    setText('')
  }
  return (
    <div className="delegate-question__reply">
      <TextArea bare rows={1} className="delegate-question__input" placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={replyKeys(send)} />
      <SendButton ready={text.trim().length > 0} label="Send answer" shortcut="enter" onSend={send} />
    </div>
  )
}
