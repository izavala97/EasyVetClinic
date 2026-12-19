import test from 'node:test'
import assert from 'node:assert/strict'
import { photoDetails, photoDetailsChanged, photoViewer } from '../src/patientFiles.ts'

test('photo viewer preserves photo order and excludes documents', () => {
  const first = { id: 'first', contentType: 'image/png' }
  const document = { id: 'document', contentType: 'application/pdf' }
  const last = { id: 'last', contentType: 'image/jpeg' }
  const files = [first, document, last]
  assert.deepEqual(photoViewer(files, first), { photos: [first, last], index: 0 })
  assert.deepEqual(photoViewer(files, last), { photos: [first, last], index: 1 })
  assert.deepEqual(photoViewer(files, document), { photos: [first, last], index: -1 })
  assert.deepEqual(photoViewer(files, { id: 'deleted', contentType: 'image/png' }), { photos: [first, last], index: -1 })
  assert.deepEqual(photoViewer(null, null), { photos: [], index: -1 })
})

test('changes to photo name or description require confirmation', () => {
  const photo = { fileName: 'follow.up.png', description: 'Original' }
  const initial = photoDetails(photo)
  assert.deepEqual(initial, { name: 'follow.up', description: 'Original' })
  assert.equal(photoDetailsChanged(photo, initial), false)
  assert.equal(photoDetailsChanged(photo, { ...initial, name: '' }), true)
  assert.equal(photoDetailsChanged(photo, { ...initial, description: '' }), true)
  assert.equal(photoDetailsChanged(photo, { name: 'new name', description: 'New description' }), true)
})
