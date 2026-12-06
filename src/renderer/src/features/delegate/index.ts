/**
 * The Delegate: the central agent you talk to. With the board, a capture bar (throw
 * anything in, tickets come out), an inbox (questions and reviews waiting on you) and
 * a command line for the whole app (settings, projects, boards, maps, views). Without
 * it (shared/product), the keeper of the project's mind maps and skills. Either way,
 * every change it makes shows as a row you can undo.
 */
export { DelegateIsland } from './DelegateIsland'
export { DelegateMark } from './DelegateMark'
export { useDelegateTurn, useDelegateWatcher, startDelegate, sendToDelegate, sendDelegateQueuedNow, wakeDelegateForSetup, useDelegateUnread, delegateSeen, useDelegateNews, nextDelegateNews, revealDelegate } from './delegate'
export { startPanelMirror, startPanelOwner } from './mirror'
export { waitingItems } from './inbox-items'
export { provideCommands } from './tools'
export { undoLastChange } from './changes'
export { delegatePlacement, toggleDelegatePlacement, openDockedDelegate, toggleDockedDelegate, useDelegatePlacement } from './placement'
export { addDraftFiles } from './useDraft'
export { askAboutSelection } from './context'
