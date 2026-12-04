import type { MindMap } from '@shared/types'
import { Button, Dialog, DialogBody, DialogFooter, DialogHeader } from '@/ds'
import { useActiveProject, useScop } from '@/state/store'
import './DeleteMapDialog.css'

/** Asks before a map goes: a codebase's files stay where they are, a Scop map's notes go with it. */
export function DeleteMapDialog({ map, onClose }: { map?: MindMap; onClose: () => void }) {
  const project = useActiveProject()
  const deleteMap = useScop((s) => s.deleteMap)
  return (
    <Dialog open={!!map} onClose={onClose} size="sm" label="Delete map">
      <DialogHeader>Delete map</DialogHeader>
      <DialogBody>
        <p className="maps-delete__body">
          Delete <strong>{map?.name}</strong>?{' '}
          {map?.rootPath
            ? 'The files stay in the codebase; only the map is removed from Tanomu.'
            : 'Its notes are removed too, and tasks stop using it as context.'}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="danger"
          autoFocus
          onClick={() => {
            if (map) deleteMap(project.id, map.id)
            onClose()
          }}
        >
          Delete
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
