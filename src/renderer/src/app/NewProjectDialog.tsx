import { useState } from 'react'
import { Button, Dialog, DialogBody, DialogFooter, DialogHeader, Field, Input } from '@/ds'
import { useScop } from '@/state/store'

/** Creates an isolated project with its own board, statuses and maps. One for the app, opened with `newProjectOpen`. */
export function NewProjectDialog() {
  const open = useScop((s) => s.newProjectOpen)
  const setUi = useScop((s) => s.setUi)
  const onClose = () => setUi({ newProjectOpen: false })
  const [name, setName] = useState('')
  const [key, setKey] = useState('')
  const addProject = useScop((s) => s.addProject)
  const derivedKey = key || name.replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase()

  const create = () => {
    if (!name.trim() || !derivedKey) return
    addProject(name.trim(), derivedKey)
    setName('')
    setKey('')
    onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} size="sm" label="New project">
      <DialogHeader>New project</DialogHeader>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          create()
        }}
      >
        <DialogBody>
          <div style={{ display: 'grid', gap: 12 }}>
            <Field label="Name">
              <Input autoFocus value={name} placeholder="Opal iOS" onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Identifier" hint={`Tasks will be numbered ${derivedKey || 'KEY'}-1, ${derivedKey || 'KEY'}-2…`}>
              <Input value={key} placeholder={derivedKey || 'KEY'} maxLength={5} onChange={(e) => setKey(e.target.value.toUpperCase())} />
            </Field>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!name.trim()}>
            Create project
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
