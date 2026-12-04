import { useCallback, useState, type SyntheticEvent } from 'react'
import { deviceGeometry, matchDevice, type DeviceMatch } from '@/ds'

export interface DeviceScreen {
  match: DeviceMatch
  screen: { width: number; height: number }
  /** The framed device's width over its height. */
  ratio: number
}

/** Natural sizes of images already loaded, so a reopened image is framed from its first paint. */
const sizes = new Map<string, { width: number; height: number }>()

/** The device an image of this size comes from. `loose` also takes near matches (known simulator images). */
export function deviceScreen(size: { width: number; height: number } | undefined, loose = false): DeviceScreen | undefined {
  if (!size) return undefined
  const match = matchDevice(size.width, size.height, { loose })
  if (!match) return undefined
  const { outer } = deviceGeometry(match, size.width, size.height)
  return { match, screen: size, ratio: outer.width / outer.height }
}

/**
 * Whether to frame the image at `src` as a device. Returns undefined until the
 * image has loaded once (pass the handler to its onLoad), and for images that
 * aren't a device's screen.
 */
export function useDeviceScreen(src: string, loose = false): [DeviceScreen | undefined, (event: SyntheticEvent<HTMLImageElement>) => void] {
  const [size, setSize] = useState(() => sizes.get(src))
  const onLoad = useCallback(
    (event: SyntheticEvent<HTMLImageElement>) => {
      const { naturalWidth: width, naturalHeight: height } = event.currentTarget
      if (!width || !height) return
      sizes.set(src, { width, height })
      setSize((current) => (current?.width === width && current.height === height ? current : { width, height }))
    },
    [src],
  )
  return [deviceScreen(size ?? sizes.get(src), loose), onLoad]
}
