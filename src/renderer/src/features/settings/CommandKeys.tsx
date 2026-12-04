import { Shortcut } from '@/ds'
import { bindingFor, commands } from '@/app/commands'

/** A command's keys as they are now (Settings › Shortcuts can change them), for a row's hint. Nothing when it has none. */
export function CommandKeys({ id }: { id: string }) {
  const command = commands.find((c) => c.id === id)
  const binding = command && bindingFor(command)
  return binding ? <Shortcut binding={binding} /> : null
}
