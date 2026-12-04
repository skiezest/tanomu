import type { Project } from '@shared/types'
import { Button, ProjectMark, Tooltip } from '@/ds'
import { PROJECT_IMAGE_BINDING, REMOVE_PROJECT_IMAGE_BINDING, chooseProjectImage, removeProjectImage, useProjectImageDrop } from '@/app/projectImage'
import './ProjectImageField.css'

/**
 * The project's image in its settings: the mark as it shows on the rail, which opens the picker and takes a
 * dropped picture, then Choose or Replace, and Remove once there is one.
 */
export function ProjectImageField({ project }: { project: Project }) {
  const drop = useProjectImageDrop(project.id)
  const choose = () => void chooseProjectImage(project.id)
  return (
    <>
      <Tooltip label={project.image ? 'Replace image' : 'Choose image'} shortcut={PROJECT_IMAGE_BINDING}>
        <button
          type="button"
          className="project-image-field"
          data-dropping={drop.over || undefined}
          aria-label={project.image ? `Replace the image of ${project.name}` : `Choose an image for ${project.name}`}
          onClick={choose}
          {...drop.handlers}
        >
          <ProjectMark name={project.name} color={project.color} image={project.image} size="lg" />
        </button>
      </Tooltip>
      {project.image && (
        <Tooltip label="Remove image" shortcut={REMOVE_PROJECT_IMAGE_BINDING}>
          <Button variant="ghost" onClick={() => removeProjectImage(project.id)}>
            Remove
          </Button>
        </Tooltip>
      )}
      <Button variant="secondary" onClick={choose}>
        {project.image ? 'Replace…' : 'Choose image…'}
      </Button>
    </>
  )
}
