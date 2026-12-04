import { PROJECT_IMAGE_TYPES } from '@shared/project-image'

/**
 * The browser build's image picker: a hidden file input. It opens from a click or a key press (the palette, a
 * shortcut, a context menu), which is the user activation browsers ask for. Resolves undefined when cancelled.
 */
export function pickImageInBrowser(): Promise<{ name: string; mime: string; data: ArrayBuffer } | undefined> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = PROJECT_IMAGE_TYPES.join(',')
    input.addEventListener('cancel', () => resolve(undefined), { once: true })
    input.addEventListener(
      'change',
      () => {
        const file = input.files?.[0]
        if (!file) return resolve(undefined)
        file.arrayBuffer().then(
          (data) => resolve({ name: file.name, mime: file.type, data }),
          () => resolve(undefined),
        )
      },
      { once: true },
    )
    input.click()
  })
}
