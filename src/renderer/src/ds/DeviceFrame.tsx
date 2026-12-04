import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from 'react'
import { cx } from './cx'
import { deviceGeometry, type DeviceMatch } from './device'
import './DeviceFrame.css'

interface DeviceFrameProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>
  match: DeviceMatch
  /** The screen's size in any unit; only its proportions matter. */
  screen: { width: number; height: number }
  /**
   * `full` draws the device with `children` as its screen. The live Stage paints
   * its own screen on a canvas, so it draws the `body` under the canvas and the
   * `overlay` (the Dynamic Island or notch) over it.
   */
  layer?: 'full' | 'body' | 'overlay'
  children?: ReactNode
}

/**
 * A screen inside an iPhone or iPad: Scop's own drawing of the hardware, sized
 * by its container (set a width, the height follows). Everything inside is in
 * container units, so it scales with zoom and stays crisp.
 */
export function DeviceFrame({ ref, match, screen, layer = 'full', children, className, style, ...rest }: DeviceFrameProps) {
  const { vars } = deviceGeometry(match, screen.width, screen.height)
  const { cutout, family } = match.device
  return (
    <div
      ref={ref}
      {...rest}
      className={cx('device', className)}
      data-family={family}
      data-cutout={cutout}
      data-landscape={match.landscape || undefined}
      data-layer={layer}
      style={{ ...(vars as CSSProperties), ...style }}
    >
      {layer !== 'overlay' && <div className="device__body" />}
      {layer === 'full' && <div className="device__screen">{children}</div>}
      {layer !== 'body' && cutout !== 'none' && <span className="device__cutout" />}
    </div>
  )
}
