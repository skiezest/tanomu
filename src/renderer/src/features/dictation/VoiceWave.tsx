import { useEffect, useRef } from 'react'
import { subscribeVoiceLevel } from './levels'

const BARS = 15
const BAR_WIDTH = 2
const GAP = 2
const HEIGHT = 16
/** A new bar enters from the right this often; between samples the newest one follows the level. */
const STEP_MS = 70

/**
 * A small scrolling waveform of the microphone's loudness: the newest bar at
 * the right, older ones drifting left and fading. Drawn on a canvas in the
 * text colour, so it follows the theme.
 */
export function VoiceWave() {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = canvas.current
    const context = el?.getContext('2d')
    if (!el || !context) return
    const ratio = window.devicePixelRatio || 1
    const width = BARS * (BAR_WIDTH + GAP) - GAP
    el.width = width * ratio
    el.height = HEIGHT * ratio
    context.scale(ratio, ratio)

    const bars = new Array<number>(BARS).fill(0)
    const shown = new Array<number>(BARS).fill(0)
    let level = 0
    let lastStep = performance.now()
    let frame = 0
    const unsubscribe = subscribeVoiceLevel((value) => (level = value))

    const draw = (now: number) => {
      if (now - lastStep >= STEP_MS) {
        bars.shift()
        bars.push(level)
        lastStep = now
      } else {
        bars[BARS - 1] = Math.max(bars[BARS - 1]!, level)
      }
      const color = getComputedStyle(el).color
      context.clearRect(0, 0, width, HEIGHT)
      context.fillStyle = color
      for (let index = 0; index < BARS; index++) {
        shown[index]! += (bars[index]! - shown[index]!) * 0.35
        // Room noise sits near 0.1 and speech mostly between 0.4 and 0.8: stretch that band.
        const loudness = Math.min(1, Math.max(0, (shown[index]! - 0.12) / 0.7)) ** 1.3
        const height = Math.max(BAR_WIDTH, loudness * HEIGHT)
        context.globalAlpha = 0.25 + 0.75 * ((index + 1) / BARS)
        context.beginPath()
        context.roundRect(index * (BAR_WIDTH + GAP), (HEIGHT - height) / 2, BAR_WIDTH, height, BAR_WIDTH / 2)
        context.fill()
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      unsubscribe()
    }
  }, [])

  return <canvas ref={canvas} className="voice-wave" aria-hidden style={{ width: BARS * (BAR_WIDTH + GAP) - GAP, height: HEIGHT }} />
}
