import type { Patient } from './api'

export const mexicoZones = ['America/Mexico_City', 'America/Bahia_Banderas', 'America/Cancun',
  'America/Chihuahua', 'America/Ciudad_Juarez', 'America/Hermosillo', 'America/Matamoros',
  'America/Mazatlan', 'America/Merida', 'America/Monterrey', 'America/Ojinaga', 'America/Tijuana']

export function internationalZones(current: string) {
  const zones = Intl.supportedValuesOf?.('timeZone') ?? ['America/Bogota', 'America/Lima', 'America/Santiago',
    'America/Argentina/Buenos_Aires', 'America/New_York', 'America/Los_Angeles', 'Europe/Madrid']
  return [...new Set([...zones, current])].filter(zone => zone !== 'UTC' && !mexicoZones.includes(zone)).sort()
}

export const appointmentReasons = ['General consultation', 'Grooming', 'Bath', 'Vaccination', 'Deworming', 'Surgery', 'Follow-up']

export function addCalendarMonths(date: string, months: number) {
  const target = new Date(`${date}T00:00:00Z`)
  const day = target.getUTCDate()
  target.setUTCMonth(target.getUTCMonth() + months + 1, 0)
  target.setUTCDate(Math.min(day, target.getUTCDate()))
  return target.toISOString().split('T')[0]
}

export function clinicDateTime(instant: string | Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant))
  const part = (name: string) => parts.find(item => item.type === name)!.value
  return { date: `${part('year')}-${part('month')}-${part('day')}`, time: `${part('hour')}:${part('minute')}` }
}

export type VisitSlot = { date: string; time: string; reason: string; duration: number; clinicianId: string }

export function schedulePatients(matches: Patient[], registered: Patient | null) {
  const active = matches.filter(patient => patient.isActive)
  return registered?.isActive && !active.some(patient => patient.id === registered.id)
    ? [registered, ...active] : active
}
