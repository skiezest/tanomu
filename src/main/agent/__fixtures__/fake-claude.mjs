// A stand-in for `claude -p --input-format stream-json`: one turn per message on stdin, exits when stdin closes.
// "bg" starts a background job that finishes 2.2 s later (past the idle close) and gets its own turn, as Claude Code does.
// "stubborn" ignores SIGINT and starts a long job sharing its output; "orphan" starts that job, then exits without it.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const out = (message) => process.stdout.write(`${JSON.stringify({ session_id: 's1', ...message })}\n`)
const turn = (text, extra = []) => {
  out({ type: 'system', subtype: 'init' })
  out({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
  extra.forEach(out)
  out({ type: 'result', subtype: 'success', result: text, total_cost_usd: 0.01 })
}
let background = 0
let inputClosed = false
const maybeExit = () => inputClosed && background === 0 && process.exit(0)

createInterface({ input: process.stdin })
  .on('line', (line) => {
    const text = JSON.parse(line).message.content
    if (text === 'stubborn' || text === 'orphan') {
      const job = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: ['ignore', 'inherit', 'inherit'] })
      out({ type: 'system', subtype: 'job', pid: job.pid })
      if (text === 'orphan') return process.exit(0)
      process.on('SIGINT', () => undefined)
      return turn('working', [{ type: 'system', subtype: 'background_tasks_changed', tasks: [{ id: 'b1' }] }])
    }
    if (text !== 'bg') return turn(`echo: ${text}`)
    background++
    turn('started', [{ type: 'system', subtype: 'background_tasks_changed', tasks: [{ id: 'b1' }] }])
    setTimeout(() => {
      background--
      out({ type: 'system', subtype: 'background_tasks_changed', tasks: [] })
      turn('background finished')
      maybeExit()
    }, 2200)
  })
  .on('close', () => {
    inputClosed = true
    maybeExit()
  })
