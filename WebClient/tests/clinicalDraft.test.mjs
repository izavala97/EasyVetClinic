import test from 'node:test'
import assert from 'node:assert/strict'
const originalStorage = globalThis.sessionStorage
globalThis.sessionStorage = { getItem: () => null }
const { clinicalLastSavedAt, completeClinicalDraft, sameClinicalContent, sameClinicalRecordFields } =
  await import('../src/useClinicalDraft.ts')
if (originalStorage === undefined) delete globalThis.sessionStorage
else globalThis.sessionStorage = originalStorage

const item = { id: null, clientKey: 'one', medicationName: 'Custom medicine', presentation: 'Custom form',
  concentration: '', dosageDirections: 'As directed', sortOrder: 0 }
const draft = { chiefComplaint: '', clinicalNotes: '', diagnosis: '', instructions: '', prescriptionItems: [item] }

test('clinical save time prefers the private draft timestamp and falls back to the published record', () => {
  const record = { prescriptionLastUpdatedAt: '2026-01-02T03:04:05Z' }
  assert.equal(clinicalLastSavedAt(record, { updatedAt: '2026-02-03T04:05:06Z' }), '2026-02-03T04:05:06Z')
  assert.equal(clinicalLastSavedAt(record, null), record.prescriptionLastUpdatedAt)
  assert.equal(clinicalLastSavedAt({ prescriptionLastUpdatedAt: null }, null), null)
})

test('incomplete medication cannot pass the prescription-completion gate', () => {
  assert.equal(completeClinicalDraft({ ...draft, prescriptionItems: [] }), true)
  assert.equal(completeClinicalDraft(draft), true)
  for (const field of ['medicationName', 'presentation', 'dosageDirections'])
    assert.equal(completeClinicalDraft({ ...draft, prescriptionItems: [{ ...item, [field]: '  ' }] }), false)
})

test('client-only medication keys do not change clinical content', () => {
  assert.equal(sameClinicalContent(draft, { ...draft, prescriptionItems: [{ ...item, clientKey: 'two' }] }), true)
  assert.equal(sameClinicalContent(draft, { ...draft, prescriptionItems: [{ ...item, dosageDirections: 'Changed' }] }), false)
})

test('clinical narrative comparisons ignore private medication changes', () => {
  assert.equal(sameClinicalRecordFields(draft, { ...draft,
    prescriptionItems: [{ ...item, medicationName: '', presentation: '', dosageDirections: '' }] }), true)
  assert.equal(sameClinicalRecordFields(draft, { ...draft, clinicalNotes: 'New examination findings' }), false)
})
