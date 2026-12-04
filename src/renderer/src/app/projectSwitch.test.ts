import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PROJECT_SWITCH_PLACES, projectCounts, projectForCommand, projectPlace, projectStatus, projectSwitchId } from './projectSwitch'

const projects = ['Kettle iOS', 'Kettle Web', 'Growth']

test('the nine commands map to places one to nine in the project list', () => {
  assert.equal(projectSwitchId(0), 'project.switch.1')
  assert.equal(projectSwitchId(8), 'project.switch.9')
  for (let place = 0; place < PROJECT_SWITCH_PLACES; place++) assert.equal(projectPlace(projectSwitchId(place)), place)
})

test('other commands, and ids past the ninth place, have no place', () => {
  assert.equal(projectPlace('project.next'), undefined)
  assert.equal(projectPlace('project.switch.0'), undefined)
  assert.equal(projectPlace('project.switch.10'), undefined)
  assert.equal(projectPlace('project.switch.x'), undefined)
})

test('a command names the project at its place, and nothing when the place is empty', () => {
  assert.equal(projectForCommand('project.switch.1', projects), 'Kettle iOS')
  assert.equal(projectForCommand('project.switch.3', projects), 'Growth')
  assert.equal(projectForCommand('project.switch.4', projects), undefined)
  assert.equal(projectForCommand('go.board', projects), undefined)
})

test('a project’s status names who waits on you and who works, and says nothing when all is quiet', () => {
  assert.equal(projectStatus({ waiting: 0, working: 0 }), '')
  assert.equal(projectStatus({ waiting: 1, working: 0 }), '1 needs you')
  assert.equal(projectStatus({ waiting: 3, working: 0 }), '3 need you')
  assert.equal(projectStatus({ waiting: 0, working: 2 }), '2 working')
  assert.equal(projectStatus({ waiting: 2, working: 1 }), '2 need you, 1 working')
})

test('counts are per project, every project has one, and tasks of a deleted project are left out', () => {
  const list = [{ id: 'ios' }, { id: 'web' }]
  const tasks = [
    { projectId: 'ios', state: 'waiting' as const },
    { projectId: 'ios', state: 'working' as const },
    { projectId: 'ios', state: 'waiting' as const },
    { projectId: 'ios', state: undefined },
    { projectId: 'gone', state: 'waiting' as const },
  ]
  const counts = projectCounts(list, tasks, (task) => task.state)
  assert.deepEqual(counts.get('ios'), { waiting: 2, working: 1 })
  assert.deepEqual(counts.get('web'), { waiting: 0, working: 0 })
  assert.equal(counts.has('gone'), false)
})
