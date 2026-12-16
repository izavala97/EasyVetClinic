import { Cat, Dog, PawPrint } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { apiFetch, ensureSuccess, type Patient } from '../api'
import { useTranslation } from '../useTranslation'

export function PetPortrait({ patient }: { patient: Patient }) {
  return <Portrait key={`${patient.id}:${patient.photoUrl}`} patient={patient} />
}

function Portrait({ patient }: { patient: Patient }) {
  const { t } = useTranslation()
  const frame = useRef<HTMLSpanElement>(null)
  const [image, setImage] = useState('')
  const [failed, setFailed] = useState(false)
  const { photoUrl, id, species } = patient
  const Icon = species === 'Feline' ? Cat : species === 'Canine' ? Dog : PawPrint

  useEffect(() => {
    if (!frame.current || !photoUrl?.startsWith(`/api/patients/${id}/files/`)) return
    const controller = new AbortController()
    let url = ''
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      void apiFetch(photoUrl, { signal: controller.signal }).then(async response => {
        await ensureSuccess(response)
        const blob = await response.blob()
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setImage(url)
      }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    })
    observer.observe(frame.current)
    return () => {
      observer.disconnect()
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [id, photoUrl])

  return <span ref={frame} className={`pet-picture ${Icon === Cat ? 'feline' : ''}`}
    role="img" aria-label={failed ? t("Photo unavailable") : patient.name}>
    {image && !failed
      ? <img src={image} alt="" onError={() => setFailed(true)} onLoad={event => {
          if (event.currentTarget.naturalWidth <= 1 || event.currentTarget.naturalHeight <= 1) setFailed(true)
        }} />
      : <Icon strokeWidth={1.7} aria-hidden="true" />}
    {failed && <small title={t("Photo unavailable")}>!</small>}
  </span>
}
