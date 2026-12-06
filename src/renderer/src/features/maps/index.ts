/**
 * Mind maps: Obsidian-like folders of linked markdown notes that agents read as
 * context, including a codebase's own skills (.claude/skills, CLAUDE.md, …).
 */
export { MapsView } from './MapsView'
export { GRAPH_BINDING, GRAPH_PANE, isGraphShowing, toggleGraph, useGraphChoice, useGraphShowing } from './graph/graphPane'
export { MAPS_SIDEBAR_PANE, isMapsSidebarShowing, toggleMapsSidebar } from './sidebar/toggleMapsSidebar'
export { NewMapDialog } from './dialogs/NewMapDialog'
export { AddSkillsMapDialog } from './dialogs/AddSkillsMapDialog'
export { useMapFiles, useProjectFiles, flushWrites, readMapFiles, readNote, removeNote, writeNote, type MapFilesApi } from './useMapFiles'
export { checkMapHealth, describeHealth } from './health'
export { describeMatches, searchNotes } from './search'
export { describeTrace, onTrace, traceNotes, type TraceEvent, type TraceKind } from './trace'
export { selectedNoteText } from './editor/selection'
export { GHOST_PREFIX, buildMapGraph, createLinkIndex, extractWikiLinks, isGhostId, noteTitle } from './links'
export { ensureSkillsMap, useCodebaseSkillsMaps } from './codebaseSkills'
