import { BookOpen, FileText, Sparkles, Waypoints } from '@/ds/icons'
import type { MindMap } from '@shared/types'
import { isInstructionFile, isSkillFile } from './links'

/** Skills maps mirror a codebase, so they get the skill glyph; notes maps the graph glyph. */
export function MapIcon({ map, className }: { map: Pick<MindMap, 'kind'>; className?: string }) {
  return map.kind === 'skills' ? <Sparkles className={className} /> : <Waypoints className={className} />
}

export function FileIcon({ path, className }: { path: string; className?: string }) {
  if (isSkillFile(path)) return <Sparkles className={className} />
  if (isInstructionFile(path)) return <BookOpen className={className} />
  return <FileText className={className} />
}
