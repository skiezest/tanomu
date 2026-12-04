import { useId } from 'react'
import './Slider.css'

interface SliderProps {
  label: string
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step?: number
  /** Formats the value shown at the end of the row; omit to hide it. */
  format?: (value: number) => string
}

/** A labelled range input: thin monochrome track, small round thumb. */
export function Slider({ label, value, onChange, min, max, step = 0.01, format }: SliderProps) {
  const id = useId()
  const fill = ((value - min) / (max - min)) * 100
  return (
    <div className="maps-slider">
      <label className="maps-slider__label" htmlFor={id}>
        {label}
        {format && <span className="maps-slider__value">{format(value)}</span>}
      </label>
      <input
        id={id}
        className="maps-slider__input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ['--fill' as string]: `${fill}%` }}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  )
}
