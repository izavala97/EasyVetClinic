import { useEffect, useState } from 'react'
import { apiFetch, ensureSuccess } from '../api'
import { noteBlocks, noteTokens } from '../notes'
import { useTranslation } from '../useTranslation'

export function NoteFile({ patientId, id, name }: { patientId: string; id: string; name: string }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function download() {
    setBusy(true)
    setError('')
    try {
      const response = await apiFetch(`/api/patients/${patientId}/files/${id}`)
      await ensureSuccess(response)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(await response.blob())
      link.download = name
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'File could not be opened.')
    } finally { setBusy(false) }
  }
  return <span contentEditable={false}>
    <a href={`/patients/${patientId}`} aria-busy={busy} onClick={event => {
      event.preventDefault()
      if (!busy) void download()
    }}>{name}</a>
    {error && <span role="alert"> {t(error)}</span>}
  </span>
}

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

export function ClinicalNotes({ text, patientId, attachments = true }: { text: string; patientId: string; attachments?: boolean }) {
  function inline(line: string) {
    return noteTokens(line).map(({ text, bold, photo, file }, index) => {
      if (file && attachments) return <NoteFile key={`${index}:${patientId}:${file}`} patientId={patientId} id={file} name={text} />
      if (photo && attachments) return <NotePhoto key={`${index}:${patientId}:${photo}`} path={`/api/patients/${patientId}/files/${photo}`} name={text} />
      return bold ? <strong key={index}>{text}</strong> : text
    })
  }
  return <div className="note-preview">{noteBlocks(text).map(({ kind, lines, start }, index) => {
    if (kind === 'line') return <div key={index}>{inline(lines[0])}</div>
    const items = lines.map((line, i) => <li key={i}>{inline(line)}</li>)
    return kind === 'ol' ? <ol key={index} start={start}>{items}</ol> : <ul key={index}>{items}</ul>
  })}</div>
}
