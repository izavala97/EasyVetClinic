import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { apiFetch, ensureSuccess, getJson, type Consultation, type ConsultationDraftSummary, type PrescriptionItem } from './api.ts'

export type ClinicalDraft = {
  chiefComplaint: string
  clinicalNotes: string
  diagnosis: string
  instructions: string
  prescriptionItems: PrescriptionItem[]
}

export type SavedClinicalDraft = ConsultationDraftSummary
export type ClinicalSaveKind = 'draft' | 'clinical-progress' | 'record'

export function clinicalLastSavedAt(record: Pick<Consultation, 'prescriptionLastUpdatedAt'>,
  saved: Pick<SavedClinicalDraft, 'updatedAt'> | null) {
  return saved?.updatedAt ?? record.prescriptionLastUpdatedAt
}

export function toClinicalDraft(record: Consultation): ClinicalDraft {
  return {
    chiefComplaint: record.chiefComplaint, clinicalNotes: record.clinicalNotes, diagnosis: record.diagnosis,
    instructions: record.instructions,
    prescriptionItems: record.prescriptionItems.map(item => ({ ...item, clientKey: item.id ?? crypto.randomUUID() })),
  }
}

export function completeClinicalDraft(draft: ClinicalDraft) {
  return draft.prescriptionItems.every(item =>
    item.medicationName.trim() && item.presentation.trim() && item.dosageDirections.trim())
}

function draftKey(draft: ClinicalDraft) {
  return JSON.stringify({
    ...draft, prescriptionItems: draft.prescriptionItems.map(item => ({
      id: item.id ?? null, clientKey: item.clientKey ?? null, medicationName: item.medicationName,
      presentation: item.presentation, concentration: item.concentration, dosageDirections: item.dosageDirections,
      sortOrder: item.sortOrder,
    })),
  })
}

function clinicalKey(draft: ClinicalDraft) {
  return JSON.stringify({ ...draft, prescriptionItems: draft.prescriptionItems.map(item => ({
    id: item.id ?? null, medicationName: item.medicationName, presentation: item.presentation,
    concentration: item.concentration, dosageDirections: item.dosageDirections, sortOrder: item.sortOrder,
  })) })
}

export function sameClinicalContent(first: ClinicalDraft, second: ClinicalDraft) {
  return clinicalKey(first) === clinicalKey(second)
}

export function sameClinicalRecordFields(first: ClinicalDraft, second: ClinicalDraft) {
  return first.chiefComplaint.trim() === second.chiefComplaint.trim() &&
    first.clinicalNotes.trim() === second.clinicalNotes.trim() &&
    first.diagnosis.trim() === second.diagnosis.trim() &&
    first.instructions.trim() === second.instructions.trim()
}

function publishedMatches(snapshot: ClinicalDraft, record: Consultation) {
  const normalize = (draft: ClinicalDraft) => JSON.stringify({
    chiefComplaint: draft.chiefComplaint.trim(), clinicalNotes: draft.clinicalNotes.trim(),
    diagnosis: draft.diagnosis.trim(), instructions: draft.instructions.trim(),
    prescriptionItems: [...draft.prescriptionItems].sort((a, b) => a.sortOrder - b.sortOrder).map(item => ({
      medicationName: item.medicationName.trim(), presentation: item.presentation.trim(),
      concentration: item.concentration.trim(), dosageDirections: item.dosageDirections.trim(), sortOrder: item.sortOrder,
    })),
  })
  return normalize(snapshot) === normalize(toClinicalDraft(record))
}

function reconcileItems(current: ClinicalDraft, sent: ClinicalDraft, record: Consultation): ClinicalDraft {
  const sentItems = [...sent.prescriptionItems].sort((a, b) => a.sortOrder - b.sortOrder)
  const saved = new Map(sentItems.map((item, index) => [item.clientKey, { sent: item, saved: record.prescriptionItems[index] }]))
  const value = (currentValue: string, sentValue: string, savedValue: string) =>
    currentValue === sentValue ? savedValue : currentValue
  return {
    chiefComplaint: value(current.chiefComplaint, sent.chiefComplaint, record.chiefComplaint),
    clinicalNotes: value(current.clinicalNotes, sent.clinicalNotes, record.clinicalNotes),
    diagnosis: value(current.diagnosis, sent.diagnosis, record.diagnosis),
    instructions: value(current.instructions, sent.instructions, record.instructions),
    prescriptionItems: current.prescriptionItems.map(item => {
      const match = saved.get(item.clientKey)
      if (!match?.saved) return item
      return { ...item, id: match.saved.id,
        medicationName: value(item.medicationName, match.sent.medicationName, match.saved.medicationName),
        presentation: value(item.presentation, match.sent.presentation, match.saved.presentation),
        concentration: value(item.concentration, match.sent.concentration, match.saved.concentration),
        dosageDirections: value(item.dosageDirections, match.sent.dosageDirections, match.saved.dosageDirections) }
    }),
  }
}

export async function fetchClinicalDraft(id: string): Promise<SavedClinicalDraft | null> {
  const response = await apiFetch(`/api/consultations/${id}/draft`)
  await ensureSuccess(response)
  return response.status === 204 ? null : response.json() as Promise<SavedClinicalDraft>
}

export function useClinicalDraft(
  editable: boolean,
  setConsultation: Dispatch<SetStateAction<Consultation | null>>,
  onSaved: (kind: ClinicalSaveKind) => void,
) {
  const [draft, setDraftState] = useState<ClinicalDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [tick, setTick] = useState(0)
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null)
  const [safeKey, setSafeKey] = useState('')
  const [hasSavedDraft, setHasSavedDraft] = useState(false)
  const state = useRef<{
    record: Consultation | null; draft: ClinicalDraft | null; saved: SavedClinicalDraft | null
    safeKey: string; flight: Promise<boolean> | null; exclusive: boolean; failed: boolean; conflict: boolean
  }>({ record: null, draft: null, saved: null, safeKey: '', flight: null, exclusive: false, failed: false, conflict: false })
  const onSavedRef = useRef(onSaved)
  useEffect(() => { onSavedRef.current = onSaved }, [onSaved])

  const setDraft = useCallback<Dispatch<SetStateAction<ClinicalDraft | null>>>((update) => {
    const next = typeof update === 'function' ? update(state.current.draft) : update
    state.current.draft = next
    setDraftState(next)
  }, [])

  const initialize = useCallback((record: Consultation, saved: SavedClinicalDraft | null) => {
    const content = saved ? { ...saved.content, prescriptionItems: saved.content.prescriptionItems.map(item =>
      ({ ...item, clientKey: item.clientKey ?? item.id ?? crypto.randomUUID() })) } : toClinicalDraft(record)
    state.current = { record, draft: content, saved, safeKey: draftKey(content), flight: null, exclusive: false,
      failed: false, conflict: !!saved && saved.baseVersion !== record.version }
    setDraftState(content)
    setSafeKey(draftKey(content))
    setHasSavedDraft(!!saved)
    setLastSavedAt(clinicalLastSavedAt(record, saved))
    setConflict(state.current.conflict)
    setError('')
  }, [])

  const persist = useCallback(async function persist(status?: 'InProgress' | 'Completed'): Promise<boolean> {
    if (state.current.exclusive) return false
    if (state.current.flight) {
      if (!await state.current.flight) return false
      return persist(status)
    }
    const run = async () => {
      const current = state.current
      const record = current.record
      const snapshot = current.draft
      if (!record || !snapshot) return false
      const path = `/api/consultations/${record.id}`
      const snapshotKey = draftKey(snapshot)
      const needsDraft = snapshotKey !== current.safeKey ||
        (!current.saved && clinicalKey(snapshot) !== clinicalKey(toClinicalDraft(record)))
      if (needsDraft) {
        const response = await apiFetch(`${path}/draft`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: snapshot, baseVersion: current.saved?.baseVersion ?? record.version,
            expectedDraftVersion: current.saved?.version ?? 0 }),
        })
        if (response.status === 409) {
          const remote = await fetchClinicalDraft(record.id)
          if (!remote || remote.baseVersion !== (current.saved?.baseVersion ?? record.version) ||
              remote.version !== (current.saved?.version ?? 0) + 1 || draftKey(remote.content) !== snapshotKey) {
            current.conflict = true; setConflict(true)
            await ensureSuccess(response)
          }
          current.saved = remote
        } else {
          await ensureSuccess(response)
          current.saved = await response.json() as SavedClinicalDraft
        }
        setLastSavedAt(clinicalLastSavedAt(record, current.saved))
        current.safeKey = snapshotKey
      }
      if (draftKey(current.draft!) !== snapshotKey) return true
      if (!current.conflict && status === 'InProgress' && record.status === 'InProgress' &&
          !completeClinicalDraft(snapshot) && !sameClinicalRecordFields(snapshot, toClinicalDraft(record))) {
        const previousDraft = current.saved
        if (!previousDraft) throw new Error('The private draft must be saved before updating clinical progress.')
        let updated: Consultation
        let preservedDraft: SavedClinicalDraft
        try {
          const response = await apiFetch(path, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...snapshot, status: 'InProgress', expectedVersion: record.version,
              expectedDraftVersion: previousDraft.version, preserveIncompletePrescriptionDraft: true }),
          })
          if (response.status === 409) { current.conflict = true; setConflict(true) }
          await ensureSuccess(response)
          updated = await response.json() as Consultation
          if (!updated.draft) throw new Error('The server did not return the preserved clinical draft.')
          preservedDraft = updated.draft
        } catch (cause) {
          const latest = await getJson<Consultation>(path)
          const remote = await fetchClinicalDraft(record.id)
          if (!remote || latest.version !== record.version + 1 || latest.status !== 'InProgress' ||
              remote.baseVersion !== latest.version || remote.version !== previousDraft.version + 1 ||
              !sameClinicalRecordFields(snapshot, toClinicalDraft(latest)) ||
              !sameClinicalContent(snapshot, remote.content)) throw cause
          updated = latest
          preservedDraft = remote
        }
        if (preservedDraft.baseVersion !== updated.version || preservedDraft.version !== previousDraft.version + 1 ||
            !sameClinicalContent(snapshot, preservedDraft.content))
          throw new Error('The saved clinical draft could not be reconciled with the updated record.')
        current.conflict = false
        current.record = updated
        current.saved = preservedDraft
        setLastSavedAt(clinicalLastSavedAt(updated, preservedDraft))
        current.safeKey = draftKey(preservedDraft.content)
        current.draft = preservedDraft.content
        setConsultation(updated)
        setDraftState(preservedDraft.content)
        onSavedRef.current('clinical-progress')
        return true
      }
      if (current.conflict || !completeClinicalDraft(snapshot)) {
        if (needsDraft) onSavedRef.current('draft')
        return !current.conflict
      }
      if (!current.saved && (!status || status === record.status)) return true
      let updated: Consultation
      try {
        const response = await apiFetch(path, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...snapshot, status: status ?? record.status, expectedVersion: record.version,
            expectedDraftVersion: current.saved?.version ?? null }),
        })
        if (response.status === 409) { current.conflict = true; setConflict(true) }
        await ensureSuccess(response)
        updated = await response.json() as Consultation
      } catch (cause) {
        const latest = await getJson<Consultation>(path)
        const remote = await fetchClinicalDraft(record.id)
        if (remote || latest.version !== record.version + 1 || latest.status !== (status ?? record.status) ||
            !publishedMatches(snapshot, latest)) throw cause
        current.conflict = false
        setConflict(false)
        updated = latest
      }
      const latest = reconcileItems(current.draft!, snapshot, updated)
      const savedSnapshot = reconcileItems(snapshot, snapshot, updated)
      current.record = updated
      current.saved = null
      setLastSavedAt(clinicalLastSavedAt(updated, null))
      current.safeKey = draftKey(savedSnapshot)
      current.draft = latest
      setConsultation(updated)
      setDraftState(latest)
      if (draftKey(latest) === draftKey(savedSnapshot)) onSavedRef.current('record')
      return true
    }
    setBusy(true)
    const flight = run().catch((cause: unknown) => {
      state.current.failed = true
      setError(cause instanceof Error ? cause.message : 'The clinical draft could not be saved.')
      return false
    })
    state.current.flight = flight
    const result = await flight
    state.current.flight = null
    setSafeKey(state.current.safeKey)
    setHasSavedDraft(!!state.current.saved)
    setBusy(false)
    setTick(value => value + 1)
    return result
  }, [setConsultation])

  const retry = useCallback(() => {
    state.current.failed = false
    setError('')
    void persist()
  }, [persist])

  useEffect(() => {
    const current = state.current
    if (!editable || !draft || !current.record || current.flight || current.exclusive || current.failed) return
    if (draftKey(draft) === current.safeKey && (!current.saved || current.conflict || !completeClinicalDraft(draft))) return
    const timer = window.setTimeout(() => { void persist() }, 2000)
    return () => window.clearTimeout(timer)
  }, [draft, editable, persist, tick])

  const discard = useCallback(async () => {
    const current = state.current
    if (current.exclusive) return false
    current.exclusive = true
    setBusy(true)
    try {
      if (current.flight && !await current.flight) return false
      if (current.saved) {
        const response = await apiFetch(`/api/consultations/${current.record!.id}/draft?expectedVersion=${current.saved.version}`, { method: 'DELETE' })
        await ensureSuccess(response)
      }
      const content = toClinicalDraft(current.record!)
      current.saved = null; current.safeKey = draftKey(content); current.failed = false; current.conflict = false
      setLastSavedAt(clinicalLastSavedAt(current.record!, null))
      setSafeKey(current.safeKey); setHasSavedDraft(false)
      setError(''); setConflict(false); setDraft(content)
      return true
    } finally { current.exclusive = false; setBusy(false); setTick(value => value + 1) }
  }, [setDraft])

  const rebase = useCallback(async () => {
    const current = state.current
    if (!current.record || !current.draft || current.flight || current.exclusive) return false
    current.exclusive = true
    setBusy(true)
    try {
      const record = await getJson<Consultation>(`/api/consultations/${current.record.id}`)
      const remote = await fetchClinicalDraft(record.id)
      if (!remote) throw new Error('The saved draft is no longer available. Reload the consultation.')
      if (!current.saved || remote.version !== current.saved.version)
        throw new Error('The saved draft changed in another tab. Reload the consultation before applying it.')
      const snapshot = current.draft
      const response = await apiFetch(`/api/consultations/${record.id}/draft`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: snapshot, baseVersion: record.version, expectedDraftVersion: remote.version, rebase: true }),
      })
      await ensureSuccess(response)
      current.saved = await response.json() as SavedClinicalDraft
      setLastSavedAt(clinicalLastSavedAt(record, current.saved))
      current.record = record; current.safeKey = draftKey(snapshot)
      setSafeKey(current.safeKey); setHasSavedDraft(true)
      current.failed = false; current.conflict = false
      setConsultation(record); setError(''); setConflict(false)
      setTick(value => value + 1)
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The clinical draft could not be updated.')
      return false
    } finally { current.exclusive = false; setBusy(false); setTick(value => value + 1) }
  }, [setConsultation])

  const unsaved = !!draft && draftKey(draft) !== safeKey
  return { draft, setDraft, initialize, persist, discard, rebase, retry, busy, error, conflict, unsaved,
    hasSavedDraft, lastSavedAt }
}
