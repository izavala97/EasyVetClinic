import { useEffect, useState } from 'react'
import { apiFetch, ensureSuccess } from '../api'
import { clinicLogo, type documentHeader } from '../printing'
import { useTranslation } from '../useTranslation'

export function ClinicHeading({ header }: { header: ReturnType<typeof documentHeader> }) {
  return <div>
    <strong>{header.clinicName}</strong>
    {header.description && <p className="clinic-description">{header.description}</p>}
    {header.address && <p>{header.address}</p>}
  </div>
}

export function ClinicLogo({ path, onStatus, forArchive = false }: {
  path: string; onStatus?: (state: 'ready' | 'failed') => void; forArchive?: boolean
}) {
  const { t } = useTranslation()
  const [source, setSource] = useState<string | null>(null)
  const url = clinicLogo(path)
  const uploaded = url.startsWith('/api/')
  useEffect(() => {
    if (!uploaded) return
    const controller = new AbortController()
    let objectUrl = ''
    void apiFetch(url, { signal: controller.signal }).then(async response => {
      await ensureSuccess(response)
      const image = await response.blob()
      if (controller.signal.aborted) return
      objectUrl = URL.createObjectURL(image)
      setSource(objectUrl)
    }).catch(() => {
      if (!controller.signal.aborted) { setSource(''); onStatus?.('failed') }
    })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [url, uploaded, onStatus])

  if (!url || source === '') return <span role="status">{t("Clinic logo unavailable")}</span>
  if (uploaded && !source) return <span role="status">{t("Loading...")}</span>
  return <img src={source ?? url} crossOrigin={forArchive && !uploaded ? 'anonymous' : undefined} alt={t("Clinic logo")} referrerPolicy="no-referrer"
    onLoad={() => onStatus?.('ready')} onError={() => { setSource(''); onStatus?.('failed') }} />
}
