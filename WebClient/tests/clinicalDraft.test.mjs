import test from 'node:test'
import assert from 'node:assert/strict'
const originalStorage = globalThis.sessionStorage
globalThis.sessionStorage = { getItem: () => null }
const { completeClinicalDraft, sameClinicalContent } = await import('../src/useClinicalDraft.ts')
if (originalStorage === undefined) delete globalThis.sessionStorage
else globalThis.sessionStorage = originalStorage

const item = { id: null, clientKey: 'one', medicationName: 'Custom medicine', presentation: 'Custom form',
  concentration: '', dosageDirections: 'As directed', sortOrder: 0 }
const draft = { chiefComplaint: '', clinicalNotes: '', diagnosis: '', instructions: '', prescriptionItems: [item] }

test('only complete medication directions can update the clinical record', () => {
  assert.equal(completeClinicalDraft({ ...draft, prescriptionItems: [] }), true)
  assert.equal(completeClinicalDraft(draft), true)
  for (const field of ['medicationName', 'presentation', 'dosageDirections'])
    assert.equal(completeClinicalDraft({ ...draft, prescriptionItems: [{ ...item, [field]: '  ' }] }), false)
})

test('client-only medication keys do not change clinical content', () => {
  assert.equal(sameClinicalContent(draft, { ...draft, prescriptionItems: [{ ...item, clientKey: 'two' }] }), true)
  assert.equal(sameClinicalContent(draft, { ...draft, prescriptionItems: [{ ...item, dosageDirections: 'Changed' }] }), false)
})
