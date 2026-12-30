import test from 'node:test'
import assert from 'node:assert/strict'
import { documentClauses, genericDocumentClauses, templateTypes } from '../src/documentTemplates.ts'
import { noteDocument, noteMarkdown } from '../src/notes.ts'
import { changeConsentField, consentFields, guardianFields, visibleSignature } from '../src/consents.ts'
import { consentForms } from '../src/forms.ts'
import { spanish } from '../src/locales/es.ts'

for (const { id } of templateTypes) {
  for (const language of ['en', 'es']) {
    test(`${id}/${language}: missing and empty templates load generic wording that survives rich-text editing`, () => {
      const generic = genericDocumentClauses(id, language)
      for (const template of [undefined, { clauses: '' }, { clauses: ' \r\n ' }, { clauses: '', version: 4 }]) {
        assert.equal(documentClauses(template, id, language), generic)
      }
      assert.equal(noteMarkdown(noteDocument(generic)), generic, `${id}/${language} must survive editing without losing clauses`)
      assert.ok(generic.length <= 20000)
      assert.notEqual(generic, genericDocumentClauses(id, language === 'en' ? 'es' : 'en'))
    })
  }

  test(`${id}: saved clinic wording takes precedence in both languages without mutating the saved record`, () => {
    const saved = Object.freeze({ clauses: '  **Clinic-specific wording**\n1. Custom limits.', version: 7 })
    for (const language of ['en', 'es']) {
      assert.equal(documentClauses(saved, id, language), saved.clauses)
    }
    assert.deepEqual(saved, { clauses: '  **Clinic-specific wording**\n1. Custom limits.', version: 7 })
  })
}

test('unsupported generic templates fail explicitly instead of returning empty clauses', () => {
  for (const language of ['en', 'es']) {
    assert.throws(() => genericDocumentClauses('unknown', language), /Unsupported document template: unknown/)
    assert.throws(() => documentClauses(undefined, 'unknown', language), /Unsupported document template: unknown/)
  }
})

test('switching the signing guardian replaces identifying details without changing boarding dates', () => {
  const form = consentForms.find(item => item.id === 'boarding-contract')
  const patient = { name: 'Example', species: 'Canine', sex: '', breed: '', color: '', weight: '' }
  const first = { id: 'first', name: 'First', phone: '5551', address: 'One', identityNumber: 'ID1' }
  const second = { id: 'second', name: 'Second', phone: '5552', address: 'Two', identityNumber: 'ID2' }
  const initial = consentFields(patient, first, form, '2026-03-06')
  const start = changeConsentField(initial, 'Admission date', '2026-03-07')
  const stay = changeConsentField(start, 'Departure date', '2026-03-10')
  const switched = { ...stay, ...guardianFields(patient, second, form) }
  assert.equal(switched.Nights, '3')
  assert.equal(switched.Guardian, 'Second')
  assert.equal(switched.Phone, '5552')
  assert.equal(switched.Address, 'Two')
  assert.equal(switched['Identity number'], 'ID2')
  assert.equal(changeConsentField(switched, 'Departure date', '').Nights, '')
  assert.equal(initial.Guardian, 'First')
})

test('privacy acknowledgment avoids unrelated clinical and identity fields', () => {
  const privacy = consentForms.find(item => item.id === 'privacy-policy')
  const fields = consentFields({ name: 'Sample', weight: '5 kg' },
    { name: 'Guardian', phone: '5551', identityNumber: 'Private', address: 'Private' }, privacy, '2026-12-29')
  assert.equal(fields.Guardian, 'Guardian')
  for (const key of ['Weight', 'Address', 'Identity number', 'Age']) assert.ok(!(key in fields))
})

test('signature capture rejects an empty pad or accidental tap', () => {
  assert.equal(visibleSignature([]), false)
  assert.equal(visibleSignature([[50, 60, 51, 60]]), false)
  assert.equal(visibleSignature([[50, 60, 80, 95, 130, 25]]), true)
})

test('all signing prompts and required form fields are available in Spanish', () => {
  for (const form of consentForms) {
    for (const key of [form.label, ...form.fields]) assert.ok(spanish[key], `Missing translation for ${key}`)
    for (const key of form.required) assert.ok(form.fields.includes(key), `${form.id} cannot ask for an unavailable field`)
  }
})
