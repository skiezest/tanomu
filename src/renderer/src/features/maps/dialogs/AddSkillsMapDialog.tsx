import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { FolderSearch, Monitor, SearchX, Sparkles } from '@/ds/icons'
import type { ID, MapFile } from '@shared/types'
import { bridge } from '@/bridge'
import { Button, Dialog, DialogBody, DialogFooter, DialogHeader, Field, Input, Spinner, Switch, motionPresets } from '@/ds'
import { useScop } from '@/state/store'
import { FileIcon } from '../icons'
import { fileName, isInstructionFile, isSkillFile, noteTitle, parseFrontMatter } from '../links'
import { primeDiskFiles } from '../useMapFiles'
import './NewMapDialog.css'
import './AddSkillsMapDialog.css'

interface AddSkillsMapDialogProps {
  open: boolean
  onClose: () => void
  projectId: ID
}

type Scan = { state: 'idle' } | { state: 'scanning' } | { state: 'done'; files: MapFile[] } | { state: 'error'; message: string }

const SCAN_DELAY = 350

/**
 * Turns a codebase's skills (.claude/skills, .agents/skills, .cursor/rules,
 * CLAUDE.md, AGENTS.md) into a mind map. Previews what it found before adding.
 */
export function AddSkillsMapDialog({ open, onClose, projectId }: AddSkillsMapDialogProps) {
  const project = useScop((s) => s.projects.find((p) => p.id === projectId))
  const { addMap, updateProject, navigate } = useScop.getState()
  const [path, setPath] = useState('')
  const [name, setName] = useState('')
  const [nameEdited, setNameEdited] = useState(false)
  const [useAsRepo, setUseAsRepo] = useState(true)
  const [scan, setScan] = useState<Scan>({ state: 'idle' })
  const isWeb = bridge.platform === 'web'

  useEffect(() => {
    if (!open) return
    setPath(project?.repoPath ?? '')
    setNameEdited(false)
    setUseAsRepo(true)
    setScan({ state: 'idle' })
  }, [open, project?.repoPath])

  const folder = path.trim()
  useEffect(() => {
    if (!nameEdited) setName(folder ? `${fileName(folder.replace(/\/+$/, ''))} skills` : '')
  }, [folder, nameEdited])

  // Scan as the path settles.
  useEffect(() => {
    if (!open || !folder) return setScan({ state: 'idle' })
    let cancelled = false
    setScan({ state: 'scanning' })
    const timer = window.setTimeout(() => {
      bridge.maps
        .scanSkills(folder)
        .then((files) => !cancelled && setScan({ state: 'done', files }))
        .catch((error: unknown) => !cancelled && setScan({ state: 'error', message: error instanceof Error ? error.message : String(error) }))
    }, SCAN_DELAY)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, folder])

  const pick = async () => {
    const picked = await bridge.files.pickFolder()
    if (picked) setPath(picked)
  }

  const files = scan.state === 'done' ? scan.files : []
  const offerRepo = !project?.repoPath

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    if (!folder || !name.trim()) return
    const map = addMap(projectId, { name: name.trim(), kind: 'skills', rootPath: folder })
    if (scan.state === 'done') primeDiskFiles(map.id, scan.files)
    if (offerRepo && useAsRepo) updateProject(projectId, { repoPath: folder })
    onClose()
    navigate({ kind: 'maps', mapId: map.id, path: entryFile(files)?.path })
  }

  return (
    <Dialog open={open} onClose={onClose} size="md" label="Add codebase skills">
      <form
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit(event)
        }}
      >
        <DialogHeader>
          <Sparkles className="maps-dialog__glyph" />
          Add codebase skills
        </DialogHeader>
        <DialogBody>
          <p className="maps-dialog__hint maps-skills__intro">
            Show a repository’s skills and agent instructions as a mind map. Files stay where they are; edits save back to the repo.
          </p>

          <div className="maps-skills__fields">
            <Field label="Codebase folder">
              <div className="maps-skills__path">
                <Input
                  autoFocus={!folder}
                  className="maps-skills__path-input"
                  placeholder="~/Developer/my-ios-app"
                  value={path}
                  spellCheck={false}
                  onChange={(event) => setPath(event.target.value)}
                />
                <Button variant="secondary" icon={<FolderSearch />} onClick={() => void pick()} disabled={isWeb}>
                  Choose…
                </Button>
              </div>
            </Field>
            <Field label="Map name">
              <Input
                value={name}
                placeholder="Skills"
                onChange={(event) => {
                  setName(event.target.value)
                  setNameEdited(true)
                }}
              />
            </Field>
          </div>

          <ScanResult scan={scan} isWeb={isWeb} hasPath={!!folder} />

          {offerRepo && folder && (
            <label className="maps-skills__repo">
              <span>
                <span className="maps-skills__repo-title">Use as {project?.name ?? 'the project'}’s codebase</span>
                <span className="maps-skills__repo-hint">Agents for this project run in this folder.</span>
              </span>
              <Switch checked={useAsRepo} onChange={setUseAsRepo} label="Use as the project's codebase" />
            </label>
          )}
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!folder || !name.trim()} shortcut="↵">
            {files.length ? `Add ${files.length} file${files.length === 1 ? '' : 's'}` : 'Add map'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

function ScanResult({ scan, isWeb, hasPath }: { scan: Scan; isWeb: boolean; hasPath: boolean }) {
  const groups = useMemo(() => (scan.state === 'done' ? groupFiles(scan.files) : []), [scan])
  const key = scan.state === 'done' ? (scan.files.length ? 'files' : 'none') : scan.state

  return (
    <div className="maps-skills__result">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={key} variants={motionPresets.fade} initial="hidden" animate="visible" exit="exit">
          {!hasPath && (
            <Notice icon={<FolderSearch />} title="Pick a folder to scan">
              Tanomu looks in <code>.claude/skills</code>, <code>.agents/skills</code> and <code>.cursor/rules</code>, and for{' '}
              <code>CLAUDE.md</code> and <code>AGENTS.md</code> anywhere in the repo.
            </Notice>
          )}
          {hasPath && scan.state === 'scanning' && (
            <div className="maps-skills__scanning">
              <Spinner /> Scanning for skills…
            </div>
          )}
          {hasPath && scan.state === 'error' && (
            <Notice icon={<SearchX />} title="Couldn’t scan that folder">
              {scan.message}
            </Notice>
          )}
          {hasPath && scan.state === 'done' && scan.files.length === 0 && isWeb && (
            <Notice icon={<Monitor />} title="Scanning needs the desktop app">
              The browser can’t read folders on your Mac. Add the map now and open Tanomu on your Mac to load its skills, or create a notes map
              instead.
            </Notice>
          )}
          {hasPath && scan.state === 'done' && scan.files.length === 0 && !isWeb && (
            <Notice icon={<SearchX />} title="No skills in this folder">
              Nothing in <code>.claude/skills</code>, <code>.agents/skills</code> or <code>.cursor/rules</code>, and no <code>CLAUDE.md</code>{' '}
              or <code>AGENTS.md</code>. You can still add it and write the first skill from Tanomu.
            </Notice>
          )}
          {groups.length > 0 && (
            <motion.div className="maps-skills__groups" variants={motionPresets.stagger(0.02)} initial="hidden" animate="visible">
              {groups.map((group) => (
                <section key={group.title}>
                  <h3 className="maps-skills__group-title">
                    {group.title} <span>{group.files.length}</span>
                  </h3>
                  {group.files.map((file) => (
                    <motion.div key={file.path} className="maps-skills__file" variants={motionPresets.item}>
                      <FileIcon path={file.path} className="maps-skills__file-icon" />
                      <span className="maps-skills__file-name">{noteTitle(file)}</span>
                      <span className="maps-skills__file-detail">{fileDetail(file)}</span>
                    </motion.div>
                  ))}
                </section>
              ))}
            </motion.div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

function Notice({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="maps-skills__notice">
      <span className="maps-skills__notice-icon">{icon}</span>
      <div>
        <div className="maps-skills__notice-title">{title}</div>
        <div className="maps-skills__notice-body">{children}</div>
      </div>
    </div>
  )
}

/** A skill's description, else where the file sits when its title doesn't already say. */
function fileDetail(file: MapFile): string {
  const description = parseFrontMatter(file.content).data.description
  if (description) return description
  return file.path === noteTitle(file) ? '' : file.path
}

function groupFiles(files: MapFile[]) {
  const skills = files.filter((f) => isSkillFile(f.path))
  const instructions = files.filter((f) => isInstructionFile(f.path))
  const other = files.filter((f) => !isSkillFile(f.path) && !isInstructionFile(f.path))
  return [
    { title: 'Instructions', files: instructions },
    { title: 'Skills', files: skills },
    { title: 'Rules and references', files: other },
  ].filter((g) => g.files.length > 0)
}

/** The note to open first: the root CLAUDE.md / AGENTS.md, else the first skill. */
function entryFile(files: MapFile[]): MapFile | undefined {
  return files.find((f) => f.path === 'CLAUDE.md') ?? files.find((f) => f.path === 'AGENTS.md') ?? files.find((f) => isSkillFile(f.path)) ?? files[0]
}
