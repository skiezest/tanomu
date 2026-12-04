import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildMapGraph } from '../maps/links'
import { demoChangeFor, demoWorkspace } from './workspace'

const { workspace, live, permissions } = demoWorkspace(Date.parse('2026-11-12T09:00:00Z'))

test('every task sits in a column, labels and maps of its own project', () => {
  for (const task of workspace.tasks) {
    const project = workspace.projects.find((p) => p.id === task.projectId)
    assert.ok(project, task.id)
    assert.ok(project.statuses.some((s) => s.id === task.statusId), `${task.id} column`)
    for (const label of task.labelIds) assert.ok(project.labels.some((l) => l.id === label), `${task.id} label`)
    for (const map of task.mapIds) assert.ok(project.maps.some((m) => m.id === map), `${task.id} map`)
    for (const entry of task.thread) if (entry.kind === 'status') assert.ok(project.statuses.some((s) => s.id === entry.to) && project.statuses.some((s) => s.id === entry.from), `${task.id} move`)
  }
})

test('ids are unique, and task numbers are unique per project', () => {
  const ids = workspace.tasks.map((t) => t.id)
  assert.equal(new Set(ids).size, ids.length)
  const entries = workspace.tasks.flatMap((t) => t.thread.map((e) => e.id))
  assert.equal(new Set(entries).size, entries.length)
  for (const project of workspace.projects) {
    const numbers = workspace.tasks.filter((t) => t.projectId === project.id).map((t) => t.number)
    assert.equal(new Set(numbers).size, numbers.length)
    assert.ok(Math.max(...numbers) <= project.taskCounter, project.key)
  }
})

test('the board shows every state: running, waiting on you, in review, done', () => {
  const category = (statusId: string) => workspace.projects.flatMap((p) => p.statuses).find((s) => s.id === statusId)!.category
  const running = workspace.tasks.filter((t) => t.agent.state === 'running')
  assert.ok(running.length >= 4)
  for (const task of running) {
    assert.ok(task.agent.activity, `${task.id} activity`)
    assert.ok(live[task.id]?.steps.length, `${task.id} has a live script`)
    assert.equal(category(task.statusId), 'active')
  }
  for (const [taskId, script] of Object.entries(live)) {
    const subagents = new Set(workspace.tasks.find((t) => t.id === taskId)!.thread.flatMap((e) => (e.kind === 'subagent' ? [e.agent.id] : [])))
    for (const step of script.steps) assert.ok(step.agent === 'lead' || subagents.has(step.agent), `${taskId} step by ${step.agent}`)
  }
  assert.ok(workspace.tasks.some((t) => category(t.statusId) === 'input' && t.thread.some((e) => e.kind === 'message' && e.choices)))
  assert.equal(permissions.length, 1)
  assert.ok(workspace.tasks.some((t) => t.agent.permission?.id === permissions[0].requestId))
  const inReview = workspace.tasks.filter((t) => category(t.statusId) === 'review')
  assert.ok(inReview.length >= 4)
  for (const task of inReview) assert.ok(demoChangeFor(task.id), `${task.id} has a diff`)
  assert.ok(workspace.tasks.some((t) => category(t.statusId) === 'done'))
})

test('it never starts real work: PR watching is off', () => {
  assert.equal(workspace.settings.prReviewMode, 'off')
})

test('every link in the maps resolves, and the skills map is one connected web', () => {
  for (const project of workspace.projects) {
    for (const map of project.maps) {
      const files = workspace.mapFiles[map.id]
      assert.ok(files?.length, map.name)
      const graph = buildMapGraph(files, map.kind)
      assert.deepEqual([...graph.ghosts.keys()], [], `${map.name} has broken links`)
      if (map.kind !== 'skills') continue
      const linked = new Set(graph.edges.flatMap((e) => [e.source, e.target]))
      for (const file of files) assert.ok(linked.has(file.path), `${file.path} is linked`)
    }
  }
})

test('the demo names no real people, companies or tickets', () => {
  const text = JSON.stringify(workspace).toLowerCase()
  for (const word of ['opal', 'alex', 'ios-1', 'linear.app', 'scop-demo']) assert.ok(!text.includes(word), word)
})
