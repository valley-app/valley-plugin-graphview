import { React, api } from './runtime'
import type { CSSProperties, ReactElement, ReactNode } from 'react'

export const Switch = ({
  label,
  checked,
  onChange,
  trailing
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  trailing?: ReactNode
}): ReactElement => {
  const { Toggle } = api.ui.settings
  return (
    <div className="graphview-row">
      <span className="graphview-row-label">{label}</span>
      {trailing}
      <Toggle checked={checked} onChange={onChange} label={label} />
    </div>
  )
}

export const Slider = ({
  label,
  value,
  min,
  max,
  step,
  onChange
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (v: number) => void
}): ReactElement => {
  const fill = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100
  return (
    <div className="graphview-slider-row">
      <div className="graphview-slider-head">
        <span>{label}</span>
        <span className="graphview-value">{step >= 1 ? value : value.toFixed(1)}</span>
      </div>
      <input
        type="range"
        className="graphview-slider"
        style={{ '--slider-fill': `${fill}%` } as CSSProperties}
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </div>
  )
}
