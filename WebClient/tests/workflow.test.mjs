import test from 'node:test'
import assert from 'node:assert/strict'
import { addCalendarMonths, clinicDateTime, appointmentReasons, schedulePatients, internationalZones, mexicoZones } from '../src/schedule.ts'
import { canEditCompletedConsultation, canManageCommerce, canManagePatientFiles, canRecordCare, invitationRole, updatedClinicAccess } from '../src/roles.ts'
import { consultationAccount } from '../src/commerceOperations.ts'
import { canLeaveWorkspace, registerWorkspaceGuard } from '../src/navigationGuard.ts'
import { loadPatientPage } from '../src/patientDirectory.ts'

test('patient pagination reaches every result and handles exact page boundaries', async () => {
  for (const count of [0, 49, 50, 51, 100, 101]) {
    const records = Array.from({ length: count }, (_, id) => ({ id }))
    const get = async path => {
      const parameters = new URL(path, 'http://localhost').searchParams
      return records.slice(Number(parameters.get('skip')), Number(parameters.get('skip')) + Number(parameters.get('take')))
    }
    const seen = []
    let page = 0
    let more
    do {
      const result = await loadPatientPage('', page++, get)
      assert.ok(result.patients.length <= 50)
      seen.push(...result.patients)
      more = result.hasNext
    } while (more && page < 5)
    assert.equal(more, false)
    assert.deepEqual(seen, records)
    assert.equal(page, Math.max(1, Math.ceil(count / 50)))
  }
})

test('patient pagination preserves search text and propagates request errors', async () => {
  const search = 'Luna & guardian + 555'
  const result = await loadPatientPage(search, 2, async path => {
    const url = new URL(path, 'http://localhost')
    assert.equal(url.pathname, '/api/patients')
    assert.equal(url.searchParams.get('query'), search)
    assert.equal(url.searchParams.get('skip'), '100')
    assert.equal(url.searchParams.get('take'), '51')
    return [{ id: 'matching-patient' }]
  })
  assert.deepEqual(result, { patients: [{ id: 'matching-patient' }], hasNext: false })
  await assert.rejects(loadPatientPage(search, 0, async () => { throw new Error('unavailable') }), /unavailable/)
})

test('dose intervals use calendar months and clamp to the last valid day', () => {
  assert.equal(addCalendarMonths('2026-12-16', 6), '2027-06-16')
  assert.equal(addCalendarMonths('2023-08-31', 6), '2024-02-29')
  assert.equal(addCalendarMonths('2024-02-29', 12), '2025-02-28')
  assert.equal(addCalendarMonths('2026-01-31', 3), '2026-04-30')
})

for (const [role, care, commerce] of [
  ['SuperAdmin', true, true], ['ClinicAdmin', false, true], ['Veterinarian', true, false],
  ['Staff', false, false], [null, false, false],
]) {
  test(`${role ?? 'Unassigned'}: clinical writing and commercial administration are independent`, () => {
    assert.equal(canRecordCare(role), care)
    assert.equal(canManageCommerce({ role }), commerce)
  })
}

test('completed clinical records can be edited by veterinarians, clinic administrators and support only', () => {
  for (const role of ['Veterinarian', 'ClinicAdmin', 'SuperAdmin']) assert.equal(canEditCompletedConsultation(role), true)
  for (const role of ['Staff', null, undefined]) assert.equal(canEditCompletedConsultation(role), false)
})

test('only veterinarians, clinic administrators and support can manage patient files', () => {
  for (const role of ['Veterinarian', 'ClinicAdmin', 'SuperAdmin']) assert.equal(canManagePatientFiles(role), true)
  for (const role of ['Staff', null, undefined, 'Unknown']) assert.equal(canManagePatientFiles(role), false)
})

test('invite an administrator first, but do not default new staff to elevated access', () => {
  const members = [{ role: 'ClinicAdmin', isActive: false }, { role: 'Veterinarian', isActive: true }]
  assert.equal(invitationRole(members), 'ClinicAdmin')
  assert.equal(invitationRole([...members, { role: 'ClinicAdmin', isActive: true }]), 'Staff')
})

test('suspension updates only the selected clinic and restoration removes the reason', () => {
  const clinics = [{ id: 'one', isSuspended: false, suspensionReason: '' }, { id: 'two' }]
  const suspended = updatedClinicAccess(clinics, 'one', true, ' Review ')
  assert.deepEqual(suspended[0], { id: 'one', isSuspended: true, suspensionReason: 'Review' })
  assert.equal(suspended[1], clinics[1])
  assert.deepEqual(updatedClinicAccess(suspended, 'one', false, 'Review'), clinics)
})

test('new patient stays available outside the first search page without duplicates or inactive patients', () => {
  const patient = { id: 'new', isActive: true }
  const other = { id: 'other', isActive: true }
  const inactive = { id: 'old', isActive: false }
  assert.deepEqual(schedulePatients([other, inactive], patient), [patient, other])
  assert.deepEqual(schedulePatients([other, patient], patient), [other, patient])
  assert.deepEqual(schedulePatients([other], inactive), [other])
})

test('viewing care never creates a bill and explicit creation reuses a concurrent linked bill', async () => {
  const other = { consultationId: 'other' }
  const linked = { consultationId: 'visit' }
  assert.equal(await consultationAccount([other], 'visit'), null)
  assert.equal(await consultationAccount([other], 'visit', async () => linked), linked)
  assert.equal(await consultationAccount([other, linked], 'visit', () => assert.fail('duplicate bill')), linked)
})

test('clinic zones include Mexico, preserve saved aliases and avoid duplicate options', () => {
  const zones = ['UTC', ...mexicoZones, ...internationalZones('US/Eastern')]
  assert.equal(new Set(zones).size, zones.length)
  for (const zone of ['America/Hermosillo', 'America/Ciudad_Juarez', 'America/Lima', 'Europe/Madrid', 'US/Eastern']) {
    assert.ok(zones.includes(zone))
  }
})

test('clinic dates are independent of browser time zone', () => {
  assert.deepEqual(clinicDateTime('2026-10-08T15:00:00Z', 'America/Mexico_City'), { date: '2026-10-08', time: '09:00' })
})

test('clinic-local midnight is never displayed as 24:00', () => {
  assert.deepEqual(clinicDateTime('2026-10-08T06:00:00Z', 'America/Mexico_City'), { date: '2026-10-08', time: '00:00' })
})

test('clinic-local dates cross UTC day boundaries correctly', () => {
  assert.deepEqual(clinicDateTime('2026-10-08T01:00:00Z', 'America/Mexico_City'), { date: '2026-10-07', time: '19:00' })
})

test('appointment reasons have one shared unique vocabulary', () => {
  assert.equal(new Set(appointmentReasons).size, appointmentReasons.length)
  assert.ok(appointmentReasons.includes('General consultation'))
})

test('workspace changes respect and release the clinical navigation guard', () => {
  assert.equal(canLeaveWorkspace(), true)
  const dispose = registerWorkspaceGuard(() => false)
  assert.equal(canLeaveWorkspace(), false)
  dispose()
  assert.equal(canLeaveWorkspace(), true)
})

test('an old unmount cannot remove the current workspace guard', () => {
  const old = registerWorkspaceGuard(() => true)
  const current = registerWorkspaceGuard(() => false)
  old()
  assert.equal(canLeaveWorkspace(), false)
  current()
  assert.equal(canLeaveWorkspace(), true)
})
