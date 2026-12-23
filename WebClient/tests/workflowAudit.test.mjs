import assert from 'node:assert/strict'
import test from 'node:test'
import { AppointmentRefreshError, refreshAppointments } from '../src/appointmentRefresh.ts'
import { preserveDateWithinMonth } from '../src/calendarNavigation.ts'
import { boardingDatesAreComplete } from '../src/forms.ts'

test('changing schedule month keeps the selected day when possible and clamps shorter months', () => {
  assert.equal(preserveDateWithinMonth('2026-03-15', '2026-04'), '2026-04-15')
  assert.equal(preserveDateWithinMonth('2026-03-31', '2026-02'), '2026-02-28')
  assert.equal(preserveDateWithinMonth('2024-01-31', '2024-02'), '2024-02-29')
})

test('schedule refresh failures remain distinguishable from appointment creation failures', async () => {
  const error = new Error('Temporary network failure')
  await assert.rejects(
    refreshAppointments(async () => { throw error }),
    cause => cause instanceof AppointmentRefreshError && cause.originalError === error,
  )

  assert.deepEqual(await refreshAppointments(async () => ['appointment']), ['appointment'])
})

test('boarding contracts require both valid dates before printing', () => {
  assert.equal(boardingDatesAreComplete('', ''), false)
  assert.equal(boardingDatesAreComplete('2026-03-08', ''), false)
  assert.equal(boardingDatesAreComplete('', '2026-03-11'), false)
  assert.equal(boardingDatesAreComplete('2026-03-08', '2026-03-11'), true)
  assert.equal(boardingDatesAreComplete('2026-03-11', '2026-03-08'), false)
})
