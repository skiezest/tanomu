/**
 * Mind maps: Obsidian-like folders of linked markdown notes that agents read as
 * context, including a codebase's own skills (.claude/skills, CLAUDE.md, …).
 */
export { MapsView } from './MapsView'
export { GRAPH_BINDING, GRAPH_PANE, isGraphShowing, toggleGraph, useGraphChoice, useGraphShowing } from './graph/graphPane'
export { MAPS_SIDEBAR_PANE, isMapsSidebarShowing, toggleMapsSidebar } from './sidebar/toggleMapsSidebar'
export { NewMapDialog } from './dialogs/NewMapDialog'
export { AddSkillsMapDialog } from './dialogs/AddSkillsMapDialog'
export { useMapFiles, useProjectFiles, flushWrites, readNote, writeNote, type MapFilesApi } from './useMapFiles'
export { buildMapGraph, createLinkIndex, extractWikiLinks, noteTitle } from './links'
export { ensureSkillsMap, useCodebaseSkillsMaps } from './codebaseSkills'
