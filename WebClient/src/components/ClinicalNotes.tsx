import { useEffect, useState } from 'react'
import { apiFetch, ensureSuccess } from '../api'
import { noteBlocks, noteTokens } from '../notes'
import { useTranslation } from '../useTranslation'

export function NotePhoto({ path, name }: { path: string; name: string }) {
  const { t } = useTranslation()
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    let source = ''
    void apiFetch(path, { signal: controller.signal }).then(async response => {
      await ensureSuccess(response)
      const blob = await response.blob()
      if (!['image/png', 'image/jpeg'].includes(blob.type)) throw new Error('Image unavailable')
      if (controller.signal.aborted) return
      source = URL.createObjectURL(blob)
      setUrl(source)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    const deleted = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === path) {
        controller.abort()
        if (source) URL.revokeObjectURL(source)
        setFailed(true)
      }
    }
    window.addEventListener('photo-deleted', deleted)
    return () => {
      window.removeEventListener('photo-deleted', deleted)
      controller.abort()
      if (source) URL.revokeObjectURL(source)
    }
  }, [path])
  if (failed) return <span role="status">{t("Image unavailable")} ({name})</span>
  return url ? <img src={url} alt={name} onError={() => setFailed(true)} /> : <span>{t("Loading...")}</span>
}

export function ClinicalNotes({ text, patientId }: { text: string; patientId: string }) {
  function inline(line: string) {
    return noteTokens(line).map(({ text, bold, photo }, index) => {
      if (photo) return <NotePhoto key={`${index}:${patientId}:${photo}`} path={`/api/patients/${patientId}/files/${photo}`} name={text} />
      return bold ? <strong key={index}>{text}</strong> : text
    })
  }
  return <div className="note-preview">{noteBlocks(text).map(({ kind, lines, start }, index) => {
    if (kind === 'line') return <div key={index}>{inline(lines[0])}</div>
    const items = lines.map((line, i) => <li key={i}>{inline(line)}</li>)
    return kind === 'ol' ? <ol key={index} start={start}>{items}</ol> : <ul key={index}>{items}</ul>
  })}</div>
}
