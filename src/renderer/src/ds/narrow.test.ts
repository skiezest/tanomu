import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PANE_ROOM, isNarrow, paneMode, togglePeek } from './narrow'

test('a roomy view shows its pane where the user left it, beside the content or not at all', () => {
  assert.equal(paneMode({ narrow: false, open: true, peeking: false }), 'split')
  assert.equal(paneMode({ narrow: false, open: false, peeking: false }), 'hidden')
  // A leftover peek doesn't matter once there is room again.
  assert.equal(paneMode({ narrow: false, open: false, peeking: true }), 'hidden')
})

test('a narrow view hides its pane whatever the user chose, and shows it over the content only while it peeks', () => {
  assert.equal(paneMode({ narrow: true, open: true, peeking: false }), 'hidden')
  assert.equal(paneMode({ narrow: true, open: false, peeking: false }), 'hidden')
  assert.equal(paneMode({ narrow: true, open: true, peeking: true }), 'peek')
  assert.equal(paneMode({ narrow: true, open: false, peeking: true }), 'peek')
})

test('a view is narrow below the room its pane needs, and an unmeasured one never is', () => {
  assert.equal(isNarrow(739, PANE_ROOM.taskProperties), true)
  assert.equal(isNarrow(740, PANE_ROOM.taskProperties), false)
  assert.equal(isNarrow(0, PANE_ROOM.taskProperties), false)
})

test('one pane peeks at a time: toggling another replaces it, toggling the same one closes it', () => {
  assert.equal(togglePeek(undefined, 'sidebar'), 'sidebar')
  assert.equal(togglePeek('sidebar', 'sidebar'), undefined)
  assert.equal(togglePeek('sidebar', 'stage'), 'stage')
})

test('the maps sidebar stays in the smallest window, and steps aside once a docked Delegate takes the room', () => {
  // The window's 960 less its insets.
  assert.equal(isNarrow(960 - 8, PANE_ROOM.mapsSidebar), false)
  // A docked Delegate at its narrowest (320) leaves the maps too little for the sidebar beside a map.
  assert.equal(isNarrow(960 - 8 - 320, PANE_ROOM.mapsSidebar), true)
})

test('a map keeps its graph beside the note in the smallest window, and gives it up before the sidebar', () => {
  // The smallest window's maps (960 less insets) less a 248px sidebar still hold the note and the graph.
  assert.equal(isNarrow(960 - 8 - 248, PANE_ROOM.mapGraph), false)
  // A 1200 window with a docked Delegate (380): the graph steps aside while the sidebar (measured on the whole maps area) stays.
  const maps = 1200 - 8 - 380
  assert.equal(isNarrow(maps - 248, PANE_ROOM.mapGraph), true)
  assert.equal(isNarrow(maps, PANE_ROOM.mapsSidebar), false)
})
