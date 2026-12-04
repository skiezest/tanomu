/** The parts of a command (commands.ts) that say whether it can run. */
export interface Runnable {
  when?: () => boolean
  notWhileTyping?: boolean
}

/**
 * Whether a command can run now; `typing` when a text field has the keyboard. The keyboard
 * and the menu bar both ask this, so a key that belongs to the text field while typing
 * (⌘← is Home there) dims its menu item too, and the menu doesn't take the key.
 */
export const canRun = (command: Runnable, typing: boolean): boolean => (command.when?.() ?? true) && !(typing && command.notWhileTyping)
