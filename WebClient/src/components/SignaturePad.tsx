import { useRef, useState, type PointerEvent } from 'react'
import type { Signature } from '../consents'
import { useTranslation } from '../useTranslation'

export function SignatureInk({ strokes }: { strokes: Signature }) {
  return <g fill="none" stroke="#17334d" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
    {strokes.map((points, index) => <polyline key={index} points={points.join(' ')} />)}
  </g>
}

export function SignaturePad({ label, name, value, onChange, disabled }: {
  label: string; name: string; value: Signature; onChange: (value: Signature) => void; disabled: boolean
}) {
  const { t } = useTranslation()
  const pointer = useRef<number | null>(null)
  const [drawing, setDrawing] = useState<number[]>([])
  const [limit, setLimit] = useState(false)

  function point(event: PointerEvent<SVGSVGElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    return [
      Math.max(0, Math.min(600, Math.round(600 * (event.clientX - bounds.left) / bounds.width))),
      Math.max(0, Math.min(180, Math.round(180 * (event.clientY - bounds.top) / bounds.height))),
    ]
  }

  return <div className="signature-pad">
    <strong>{label}</strong><span>{name}</span>
    <svg role="img" aria-label={label} viewBox="0 0 600 180" preserveAspectRatio="none"
      onPointerDown={event => {
        if (disabled || limit || event.button !== 0 || pointer.current !== null) return
        pointer.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId)
        setDrawing(point(event))
      }}
      onPointerMove={event => {
        if (event.pointerId !== pointer.current || disabled || drawing.length >= 20000) return
        const next = point(event)
        setDrawing(stroke => [...stroke, ...next])
      }}
      onPointerUp={event => {
        if (event.pointerId !== pointer.current || disabled) return
        const stroke = [...drawing, ...point(event)]
        pointer.current = null
        setDrawing([])
        if (value.length >= 100 || value.reduce((size, line) => size + line.length, stroke.length) > 20000) {
          onChange([])
          setLimit(true)
          return
        }
        onChange([...value, stroke])
      }}
      onLostPointerCapture={event => {
        if (pointer.current === event.pointerId) { pointer.current = null; setDrawing([]) }
      }}>
      {!value.length && !drawing.length && <text x="300" y="98" fill="#52655e" textAnchor="middle" fontSize="26">{t("Sign here")}</text>}
      <SignatureInk strokes={value} />
      {drawing.length >= 4 && <SignatureInk strokes={[drawing]} />}
    </svg>
    {limit && <p role="alert">{t("Too many strokes. Clear the signature and sign again.")}</p>}
    <button type="button" className="secondary-action" disabled={disabled || (!value.length && !limit)}
      aria-label={t("Clear signature: {{name}}", { name })} onClick={() => { setLimit(false); onChange([]) }}>{t("Clear signature")}</button>
  </div>
}
