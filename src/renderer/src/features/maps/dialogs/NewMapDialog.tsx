import { useEffect, useState, type FormEvent } from 'react'
import { Waypoints } from '@/ds/icons'
import type { ID, MindMap } from '@shared/types'
import { Button, Dialog, DialogBody, DialogFooter, DialogHeader, Input } from '@/ds'
import { useScop } from '@/state/store'
import './NewMapDialog.css'

interface NewMapDialogProps {
  open: boolean
  onClose: () => void
  projectId: ID
  /** Called with the new map; by default the view opens its index note. */
  onCreated?: (map: MindMap) => void
}

/** Names a new notes map and creates it with an index note. */
export function NewMapDialog({ open, onClose, projectId, onCreated }: NewMapDialogProps) {
  const [name, setName] = useState('')
  const addMap = useScop((s) => s.addMap)
  const navigate = useScop((s) => s.navigate)

  useEffect(() => {
    if (open) setName('')
  }, [open])

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    const clean = name.trim()
    if (!clean) return
    const map = addMap(projectId, { name: clean, kind: 'notes' }, [{ path: 'index.md', content: `# ${clean}\n` }])
    onClose()
    if (onCreated) onCreated(map)
    else navigate({ kind: 'maps', mapId: map.id, path: 'index.md' })
  }

  return (
    <Dialog open={open} onClose={onClose} size="sm" label="New map">
      <form
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit(event)
        }}
      >
        <DialogHeader>
          <Waypoints className="maps-dialog__glyph" />
          New map
        </DialogHeader>
        <DialogBody>
          <Input
            bare
            autoFocus
            className="maps-dialog__title"
            placeholder="Map name, e.g. iOS playbook"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <p className="maps-dialog__hint">A folder of linked notes your agents read as context. It starts with an index note.</p>
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!name.trim()} shortcut="↵">
            Create map
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
