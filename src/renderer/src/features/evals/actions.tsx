import { runEffort } from '@shared/effort'
import {
  MAX_RUNS,
  cutOff,
  filesOfSetup,
  judgeModelFor,
  plannedResults,
  runnableTests,
  setupChanges,
  withEvent,
  type Eval,
  type EvalEvent,
  type EvalRun,
  type EvalSetup,
  type MapSource,
  type SetupIndex,
} from '@shared/evals'
import { resolveModel } from '@shared/models'
import type { ID, MindMap, Project } from '@shared/types'
import { Button, toast } from '@/ds'
import { bridge } from '@/bridge'
import { newId, now } from '@/state/ids'
import { useScop } from '@/state/store'
import { readMapFiles } from '@/features/maps/useMapFiles'

/**
 * Evals in the workspace: each project keeps its own (Project.evals), and the main window owns them like the rest of
 * the workspace. The machine runs them (bridge.evals) and streams each answer back as an event.
 */

const state = () => useScop.getState()
const projectOf = (projectId: ID) => state().projects.find((p) => p.id === projectId)

export const evalsOf = (project: Pick<Project, 'evals'> | undefined): Eval[] => project?.evals ?? []

export function findEval(projectId: ID, evalId: ID): Eval | undefined {
  return evalsOf(projectOf(projectId)).find((e) => e.id === evalId)
}

/** The eval on screen, in the active project, if one is open. */
export function openEval(): { projectId: ID; evaluation: Eval } | undefined {
  const s = state()
  if (s.view.kind !== 'maps' || !s.view.evalId) return undefined
  const evaluation = findEval(s.activeProjectId, s.view.evalId)
  return evaluation && { projectId: s.activeProjectId, evaluation }
}

/** Changes one eval of a project. */
export function updateEval(projectId: ID, evalId: ID, fn: (evaluation: Eval) => Eval): void {
  const project = projectOf(projectId)
  if (!project) return
  state().updateProject(projectId, { evals: evalsOf(project).map((e) => (e.id === evalId ? fn(e) : e)) })
}

export function updateSetup(projectId: ID, evalId: ID, index: SetupIndex, fn: (setup: EvalSetup) => EvalSetup): void {
  updateEval(projectId, evalId, (e) => ({ ...e, setups: e.setups.map((setup, i) => (i === index ? fn(setup) : setup)) as Eval['setups'] }))
}

/**
 * A new eval of the project's maps: A and B both hold every map, ready for the usual loop (freeze A, edit the notes,
 * run), with one empty test to fill in. It opens at once.
 */
export function createEval(projectId: ID): Eval | undefined {
  const project = projectOf(projectId)
  if (!project) return undefined
  const maps = project.maps.map((m) => m.id)
  const evaluation: Eval = {
    id: newId(),
    name: nextName(evalsOf(project)),
    setups: [
      { name: 'Before', maps, without: [] },
      { name: 'After', maps, without: [] },
    ],
    tests: [{ id: newId(), prompt: '', criteria: [''] }],
    repeats: 1,
    runs: [],
    createdAt: now(),
  }
  state().updateProject(projectId, { evals: [...evalsOf(project), evaluation] })
  state().navigate({ kind: 'maps', evalId: evaluation.id })
  return evaluation
}

function nextName(evals: readonly Eval[]): string {
  const taken = new Set(evals.map((e) => e.name))
  for (let n = 1; ; n++) if (!taken.has(`Eval ${n}`)) return `Eval ${n}`
}

/** Deletes an eval and its runs, with Undo in the toast. Its view, if open, falls back to the maps. */
export function deleteEval(projectId: ID, evalId: ID): void {
  const project = projectOf(projectId)
  const evals = evalsOf(project)
  const index = evals.findIndex((e) => e.id === evalId)
  if (!project || index < 0) return
  const removed = evals[index]
  const running = removed.runs.find((r) => r.state === 'running')
  if (running) void bridge.evals.stop(running.id)
  state().updateProject(projectId, { evals: evals.filter((e) => e.id !== evalId) })
  const view = state().view
  if (view.kind === 'maps' && view.evalId === evalId) state().navigate({ kind: 'maps', allMaps: true }, { replace: true })
  toast({
    title: `Deleted ${removed.name}`,
    action: (
      <Button size="sm" variant="secondary" onClick={() => restoreEval(projectId, removed, index)}>
        Undo
      </Button>
    ),
  })
}

function restoreEval(projectId: ID, evaluation: Eval, index: number): void {
  const evals = [...evalsOf(projectOf(projectId))]
  evals.splice(index, 0, { ...evaluation, runs: evaluation.runs.map((run) => cutOff(run, now())) })
  state().updateProject(projectId, { evals })
}

/* ───────── Setups ───────── */

/** The maps' files as they are now, for the setups that read them. Notes waiting to save are saved first. */
export async function readSources(maps: readonly MindMap[]): Promise<MapSource[]> {
  return Promise.all(maps.map(async (map) => ({ id: map.id, name: map.name, kind: map.kind, files: await readMapFiles(map) })))
}

/** Freezes a setup: the files it holds now are kept with it, so editing the maps afterwards doesn't change it. */
export async function freezeSetup(projectId: ID, evalId: ID, index: SetupIndex): Promise<void> {
  const project = projectOf(projectId)
  const setup = findEval(projectId, evalId)?.setups[index]
  if (!project || !setup) return
  try {
    const sources = await readSources(project.maps.filter((m) => setup.maps.includes(m.id)))
    const files = filesOfSetup({ ...setup, frozen: undefined }, sources)
    updateSetup(projectId, evalId, index, (s) => ({ ...s, frozen: { at: now(), files } }))
  } catch (error) {
    toast({ title: 'Couldn’t read the maps', body: error instanceof Error ? error.message : String(error) })
  }
}

/** Back to the maps as they are now. */
export function thawSetup(projectId: ID, evalId: ID, index: SetupIndex): void {
  updateSetup(projectId, evalId, index, ({ frozen: _frozen, ...setup }) => setup)
}

/* ───────── Running ───────── */

export const runningRun = (evaluation: Eval | undefined): EvalRun | undefined => evaluation?.runs.find((run) => run.state === 'running')

/** Why an eval can't run yet, or undefined when it can. */
export function cannotRun(evaluation: Eval): string | undefined {
  if (runningRun(evaluation)) return 'It is running.'
  if (!runnableTests(evaluation.tests).length) return 'Write a test first: what to ask, and at least one thing a good answer must do.'
  return undefined
}

/**
 * Runs every test on both setups. The setups' files are read now (frozen ones are kept as they are), the models are
 * settled now, and the run keeps the tests as they were, so later edits don't change what its results mean.
 */
export async function runEval(projectId: ID, evalId: ID): Promise<void> {
  const project = projectOf(projectId)
  const evaluation = findEval(projectId, evalId)
  if (!project || !evaluation) return
  const blocked = cannotRun(evaluation)
  if (blocked) {
    if (!runningRun(evaluation)) toast({ title: 'Nothing to run yet', body: blocked })
    return
  }

  let sources: MapSource[]
  try {
    const needed = new Set(evaluation.setups.flatMap((setup) => (setup.frozen ? [] : setup.maps)))
    sources = await readSources(project.maps.filter((m) => needed.has(m.id)))
  } catch (error) {
    toast({ title: 'Couldn’t read the maps', body: error instanceof Error ? error.message : String(error) })
    return
  }
  const files = [filesOfSetup(evaluation.setups[0], sources), filesOfSetup(evaluation.setups[1], sources)] as [ReturnType<typeof filesOfSetup>, ReturnType<typeof filesOfSetup>]
  const settings = state().settings
  const model = resolveModel('claude', evaluation.model, settings.model)!
  const effort = runEffort(model, evaluation.effort, settings.effort)
  const tests = runnableTests(evaluation.tests)
  const run: EvalRun = {
    id: newId(),
    startedAt: now(),
    state: 'running',
    model,
    ...(effort && { effort }),
    judgeModel: judgeModelFor(model),
    repeats: evaluation.repeats,
    setups: [
      { name: evaluation.setups[0].name, files: files[0].length },
      { name: evaluation.setups[1].name, files: files[1].length },
    ],
    changes: setupChanges(files[0], files[1]),
    tests,
    results: plannedResults(tests, evaluation.repeats),
  }
  updateEval(projectId, evalId, (e) => ({ ...e, runs: [...e.runs, run].slice(-MAX_RUNS) }))
  try {
    await bridge.evals.run({ runId: run.id, evalId, tests, setups: files, repeats: run.repeats, model, effort, judgeModel: run.judgeModel })
  } catch (error) {
    applyEvalEvent({ type: 'done', runId: run.id, evalId, state: 'error', error: error instanceof Error ? error.message : String(error) })
  }
}

export function stopEval(projectId: ID, evalId: ID): void {
  const run = runningRun(findEval(projectId, evalId))
  if (run) void bridge.evals.stop(run.id)
}

/** An event from the machine, applied to the run it belongs to, wherever its eval is. */
export function applyEvalEvent(event: EvalEvent): void {
  const at = now()
  for (const project of state().projects) {
    const evaluation = evalsOf(project).find((e) => e.runs.some((run) => run.id === event.runId))
    if (!evaluation) continue
    updateEval(project.id, evaluation.id, (e) => ({ ...e, runs: e.runs.map((run) => withEvent(run, event, at)) }))
    return
  }
}

/** Runs saved as running that the machine isn't running (Tanomu quit or the window reloaded): stopped. */
export function settleInterrupted(running: readonly ID[]): void {
  const at = now()
  for (const project of state().projects) {
    const evals = evalsOf(project)
    if (!evals.some((e) => e.runs.some((run) => run.state === 'running' && !running.includes(run.id)))) continue
    state().updateProject(project.id, {
      evals: evals.map((e) => ({ ...e, runs: e.runs.map((run) => (running.includes(run.id) ? run : cutOff(run, at))) })),
    })
  }
}
