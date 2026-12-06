import type { DelegateScope } from '@shared/product'

/** What the Delegate says it is for when its conversation is empty, and a few things to say to it. */
export interface DelegateIntro {
  title: string
  body: string
  /** One of each kind of thing it does. */
  examples: string[]
}

const INTROS: Record<DelegateScope, DelegateIntro> = {
  board: {
    title: 'What should get done?',
    body: 'Throw work at it and tickets come out, already running. Questions and reviews wait at the top. Ask it to change anything in Tanomu; small jobs it just does.',
    // Capture work, ask what's waiting, change the app.
    examples: ['Find out why the app starts slowly, and fix it', 'What’s blocked?', 'Switch to light mode'],
  },
  maps: {
    title: 'What should agents know?',
    body: 'Ask it about this project’s skills and notes. It finds and reads them, writes and links new ones, and points out gaps, orphans and duplicates. Anything it changes can be undone.',
    // Look the map over, find what's written twice, write something new.
    examples: ['What’s missing from our skills?', 'Find notes that say the same thing', 'Write a skill for how we release'],
  },
}

export const delegateIntro = (scope: DelegateScope): DelegateIntro => INTROS[scope]

/** What the message box asks: for work with the board, about skills and notes without it. With several projects, it names this one. */
export function composerPlaceholder(scope: DelegateScope, projectName: string, several: boolean): string | undefined {
  if (scope === 'maps') return several ? `Ask about ${projectName}’s skills and notes…` : 'Ask about your skills and notes…'
  // One project: the composer's own default.
  return several ? `What needs doing in ${projectName}?` : undefined
}
