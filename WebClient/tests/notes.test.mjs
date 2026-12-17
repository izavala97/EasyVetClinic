import test from 'node:test'
import assert from 'node:assert/strict'
import { noteDocument, noteMarkdown, noteSummary, noteTokens } from '../src/notes.ts'

test('patient file links survive editing without accepting external destinations', () => {
  const id = '01234567-89ab-cdef-0123-456789abcdef'
  const text = `- **Results:** [Lab report.pdf](file:${id})`
  assert.equal(noteMarkdown(noteDocument(text)), text)
  assert.equal(noteSummary(text), 'Results: Lab report.pdf')
  for (const plain of ['[Report](https://example.test)', '[Report](file:invalid)']) {
    assert.deepEqual(noteTokens(plain), [{ text: plain }])
  }
})

test('visual editor preserves lists, bold text, line breaks and private images', () => {
  const text = 'Exam\n1. **Left**\n2. Right\n\n- Plan\n![Paw](photo:01234567-89ab-cdef-0123-456789abcdef)'
  assert.equal(noteMarkdown(noteDocument(text)), text)
  assert.equal(noteSummary('**Exam**\n- Left'), 'Exam Left')
})

test('only patient photo identifiers become image tokens', () => {
  const id = '01234567-89ab-cdef-0123-456789abcdef'
  const plain = 'Plain <text> ![x](https://example.org/a.png)'
  assert.deepEqual(noteTokens(plain), [{ text: plain }])
  assert.deepEqual(noteTokens(`![Left paw](photo:${id})`)[1], { text: 'Left paw', photo: id })
})
