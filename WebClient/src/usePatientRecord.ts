import { useEffect, useState } from 'react'
import { getJson, type Patient } from './api'

export function usePatientRecord(editing = false) {
  const [patient, setPatient] = useState<Patient | null>(null)
  const [refreshError, setRefreshError] = useState('')

  useEffect(() => {
    if (!patient || editing) return
    let sequence = 0
    const refresh = async () => {
      const request = ++sequence
      try {
        const updated = await getJson<Patient>(`/api/patients/${patient.id}`)
        if (request !== sequence) return
        setPatient(current => current === patient ? updated : current)
        setRefreshError('')
      } catch (cause) {
        if (request === sequence) setRefreshError(cause instanceof Error ? cause.message : 'Patient could not be refreshed.')
      }
    }
    window.addEventListener('focus', refresh)
    return () => {
      sequence++
      window.removeEventListener('focus', refresh)
    }
  }, [patient, editing])

  return { patient, setPatient, refreshError }
}
