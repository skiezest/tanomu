import { motion } from 'motion/react'
import { Link2, TextQuote } from '@/ds/icons'
import { motionPresets } from '@/ds'
import { FileIcon } from '../icons'
import { WIKI_LINK, type Backlink } from '../links'
import './Backlinks.css'

interface BacklinksProps {
  backlinks: Backlink[]
  /** Files that name this note without linking it. */
  mentions: Backlink[]
  titles: Map<string, string>
  onOpen: (path: string) => void
}

/** "Linked mentions": notes that link here, each with the line that links. Unlinked mentions follow. */
export function Backlinks({ backlinks, mentions, titles, onOpen }: BacklinksProps) {
  return (
    <section className="maps-backlinks" aria-label="Linked mentions">
      <h2 className="maps-backlinks__title">
        <Link2 />
        Linked mentions
        <span className="maps-backlinks__count">{backlinks.length}</span>
      </h2>
      {backlinks.length === 0 ? (
        <p className="maps-backlinks__empty">No notes link here yet.</p>
      ) : (
        <MentionList items={backlinks} titles={titles} onOpen={onOpen} />
      )}
      {mentions.length > 0 && (
        <>
          <h2 className="maps-backlinks__title maps-backlinks__title--unlinked">
            <TextQuote />
            Unlinked mentions
            <span className="maps-backlinks__count">{mentions.length}</span>
          </h2>
          <MentionList items={mentions} titles={titles} onOpen={onOpen} />
        </>
      )}
    </section>
  )
}

function MentionList({ items, titles, onOpen }: { items: Backlink[]; titles: Map<string, string>; onOpen: (path: string) => void }) {
  return (
    <motion.ul className="maps-backlinks__list" variants={motionPresets.stagger()} initial="hidden" animate="visible">
      {items.map((link) => (
        <motion.li key={link.from} variants={motionPresets.item}>
          <button className="maps-backlinks__item" onClick={() => onOpen(link.from)}>
            <span className="maps-backlinks__from">
              <FileIcon path={link.from} />
              {titles.get(link.from) ?? link.from}
            </span>
            <span className="maps-backlinks__excerpt">{renderExcerpt(link.excerpt)}</span>
          </button>
        </motion.li>
      ))}
    </motion.ul>
  )
}

/** Shows the excerpt as plain text with its wiki links emphasised. */
function renderExcerpt(excerpt: string) {
  const parts: (string | React.ReactElement)[] = []
  let last = 0
  for (const match of excerpt.matchAll(WIKI_LINK)) {
    parts.push(excerpt.slice(last, match.index))
    parts.push(<mark key={match.index}>{match[2] ?? match[1]}</mark>)
    last = match.index + match[0].length
  }
  parts.push(excerpt.slice(last))
  return parts
}
