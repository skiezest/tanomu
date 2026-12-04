import type { StageAction } from '@shared/bridge'
import { describeTarget, hasTarget, parseClickTarget, type BrowserStep } from './args'
import type { BrowserDriver, Found } from './browser-driver'

/**
 * The steps an agent takes in its browser, one per scop_browser_* tool or
 * several in one scop_browser_act. Each step waits for its target and then for
 * the page to settle; the answer ends with what changed on the page, so the
 * agent doesn't have to read it or take a screenshot to see what happened.
 * Knows nothing about Electron, so the bench (scripts/stage-bench) runs it too.
 */
export type { BrowserStep }

/** What the Stage draws for a step: its pointer travels there and leaves a mark. */
export type StageMark = Omit<StageAction, 'id' | 'at' | 'by'>

/** The most steps one scop_browser_act takes. */
export const MAX_STEPS = 20
const MAX_WAIT_MS = 10_000

function what(found: Found, fallback: string): string {
  const name = found.name ? `"${found.name.length > 60 ? `${found.name.slice(0, 60)}…` : found.name}"` : fallback
  return found.ref ? `${name} [${found.ref}]` : name
}

const quote = (text: string) => JSON.stringify(text.length > 60 ? `${text.slice(0, 60)}…` : text)

/** Runs one step; answers with a line saying what it did. `mark` shows it on the Stage as it happens. */
export async function runStep(driver: BrowserDriver, step: BrowserStep, mark: (fields: StageMark) => void): Promise<string> {
  switch (step.action) {
    case 'click': {
      const target = parseClickTarget(step)
      const found = await driver.click(target, step.double ? 2 : 1)
      mark({ kind: 'click', x: found.x, y: found.y })
      await driver.settle()
      return `${step.double ? 'Double-clicked' : 'Clicked'} ${what(found, describeTarget(target))}.`
    }
    case 'type': {
      const target = hasTarget(step) ? parseClickTarget(step) : undefined
      const found = await driver.type(step.text, target, step.replace)
      mark({ kind: 'type', label: step.text, x: found?.x, y: found?.y })
      const into = target && found ? ` into ${what(found, describeTarget(target))}` : found ? '' : ' (no field was focused; give the field by name or ref)'
      if (step.submit) {
        await driver.key('Enter')
        mark({ kind: 'key', label: 'Enter' })
      }
      await driver.settle()
      return `${step.replace ? 'Replaced the text with' : 'Typed'} ${quote(step.text)}${into}${step.submit ? ', then pressed Enter' : ''}.`
    }
    case 'key': {
      await driver.key(step.key)
      mark({ kind: 'key', label: step.key })
      await driver.settle()
      return `Pressed ${step.key}.`
    }
    case 'scroll': {
      const point = await driver.scroll(step)
      const dy = step.dy ?? (step.dx === undefined ? 1 : 0)
      const direction = dy < 0 ? 'up' : dy > 0 ? 'down' : (step.dx ?? 0) < 0 ? 'left' : 'right'
      mark({ kind: 'scroll', ...point, label: direction })
      await driver.settle()
      return `Scrolled ${direction}.`
    }
    case 'wait': {
      if (step.text) {
        await driver.waitForText(step.text, Math.min(MAX_WAIT_MS, step.ms ?? MAX_WAIT_MS))
        await driver.settle()
        return `${quote(step.text)} is on the page.`
      }
      const ms = Math.max(0, Math.min(MAX_WAIT_MS, step.ms ?? 500))
      await new Promise((resolve) => setTimeout(resolve, ms))
      return `Waited ${ms} ms.`
    }
  }
}

/**
 * Runs steps in order and answers with a line for each, then what changed on
 * the page. Stops at the first step that fails, saying which and what changed
 * up to there, so the agent can carry on from where it stopped.
 */
export async function runSteps(driver: BrowserDriver, steps: readonly BrowserStep[], mark: (fields: StageMark) => void): Promise<string> {
  if (!steps.length) throw new Error('Give at least one step.')
  if (steps.length > MAX_STEPS) throw new Error(`Give at most ${MAX_STEPS} steps at a time.`)
  const single = steps.length === 1
  const lines: string[] = []
  for (const [index, step] of steps.entries()) {
    try {
      const line = await runStep(driver, step, mark)
      lines.push(single ? line : `${index + 1}. ${line}`)
    } catch (error) {
      const changes = await driver.changes().catch(() => '')
      const failed = single ? (error as Error).message : `Step ${index + 1} (${step.action}) failed: ${(error as Error).message}${lines.length ? '' : ' Nothing before it ran.'}`
      throw new Error([...lines, failed, changes && `\n${changes}`].filter(Boolean).join('\n'), { cause: error })
    }
  }
  return `${lines.join('\n')}\n\n${await driver.changes()}`
}
