import test from 'node:test'
import assert from 'node:assert/strict'
import { documentClauses, genericDocumentClauses, templateTypes } from '../src/documentTemplates.ts'
import { noteDocument, noteMarkdown } from '../src/notes.ts'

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
