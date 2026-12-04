import type { AccentName } from '@shared/types'
import { shownProjectImage } from '@shared/project-image'
import { accent } from './Badge'
import { cx } from './cx'
import './ProjectMark.css'

interface ProjectMarkProps {
  name: string
  color: AccentName
  /** The project's own picture (Project.image). Without one, its first letter on its colour. */
  image?: string
  /** "lg" in the project's settings, "md" in the project switcher, "sm" inline with text (the Delegate's header). */
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

/** A project's picture, or its first letter on its colour: how a project is recognised at a glance. */
export function ProjectMark({ name, color, image, size = 'md', className }: ProjectMarkProps) {
  const src = shownProjectImage(image)
  if (src) return <img className={cx('ds-project-mark', 'ds-project-mark--image', `ds-project-mark--${size}`, className)} src={src} alt="" draggable={false} aria-hidden />
  return (
    <span className={cx('ds-project-mark', `ds-project-mark--${size}`, className)} style={{ ['--mark-color' as string]: accent(color) }} aria-hidden>
      {name[0]?.toUpperCase()}
    </span>
  )
}
