import test from 'node:test'
import assert from 'node:assert/strict'
import i18n from '../src/i18n.ts'
import { formatMoney } from '../src/format.ts'
import { themes } from '../src/themes.ts'
import { formattedAddress, phoneWithCountry } from '../src/contactDetails.ts'
import { boardingNights } from '../src/forms.ts'

test('boarding nights count calendar days across month, leap-year and daylight-saving boundaries', () => {
  assert.equal(boardingNights('2026-03-07', '2026-03-10'), 3)
  assert.equal(boardingNights('2026-10-31', '2026-11-02'), 2)
  assert.equal(boardingNights('2028-02-28', '2028-03-01'), 2)
  assert.equal(boardingNights('2026-12-31', '2027-01-02'), 2)
  assert.equal(boardingNights('2026-12-22', '2026-12-22'), 0)
})

test('boarding nights stay empty for incomplete or invalid periods instead of showing an incorrect total', () => {
  assert.equal(boardingNights('', ''), null)
  assert.equal(boardingNights('2026-12-22', ''), null)
  assert.equal(boardingNights('', '2026-12-22'), null)
  assert.equal(boardingNights('2026-12-22', '2026-12-21'), null)
  assert.equal(boardingNights('invalid', '2026-12-22'), null)
})

test('country codes are applied only after confirming the national phone, and structured addresses print together', () => {
  assert.equal(phoneWithCountry('525555010000', 'MX', false), '525555010000')
  assert.equal(phoneWithCountry('555010000', 'MX', true), '+52 555010000')
  assert.equal(phoneWithCountry('555010000', 'CA', true), '+1 555010000')
  assert.equal(formattedAddress({ address: 'Main', addressNeighborhood: 'Centro', addressPostalCode: '83000', addressState: 'Sonora', addressCountry: 'MX' }), 'Main, Centro, 83000, Sonora, Mexico')
})

test('all themes distinguish actions from navigation with readable white text', () => {
  for (const { label, primary, accent } of Object.values(themes)) {
    assert.notEqual(primary, accent)
    for (const background of [primary, accent]) {
      const [r, g, b] = background.slice(1).match(/../g).map(hex => parseInt(hex, 16) / 255)
        .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
      assert.ok(1.05 / (luminance + 0.05) >= 4.5, `${label} ${background}`)
    }
  }
})
import { canPrintPrescription, certificateAge, certificateVaccines, documentHeader, patientAge, prescriptionHeader, printDocument, printReceipt } from '../src/printing.ts'

test('clinic locality appears between neighborhood and postal code in document and prescription headers', () => {
  const clinic = {
    name: 'Example clinic', address: 'Main 123', addressNeighborhood: 'Centro',
    addressLocality: 'Zapopan', addressPostalCode: '45200', addressState: 'Jalisco', addressCountry: 'MX',
    logoUrl: '', timeZoneId: 'UTC',
  }
  try {
    for (const language of ['en', 'es']) {
      i18n.changeLanguage(language)
      const expected = `Main 123, Centro, Zapopan, 45200, Jalisco, ${language === 'en' ? 'Mexico' : 'México'}`
      assert.equal(formattedAddress(clinic), expected)
      assert.equal(documentHeader(clinic, '2026-12-21T12:00:00Z').address, expected)
      assert.equal(prescriptionHeader(clinic, { startedAt: '2026-12-21T12:00:00Z' }).address, expected)
      assert.equal(formattedAddress({ ...clinic, addressLocality: '' }), expected.replace('Zapopan, ', ''))
      const { addressLocality, ...legacy } = clinic
      assert.equal(formattedAddress(legacy), expected.replace(`${addressLocality}, `, ''))
    }
  } finally { i18n.changeLanguage('en') }
})

test('estimated age uses its reference date and never projects backwards', () => {
  const patient = { dateOfBirth: null, estimatedAgeMonths: 14, estimatedAgeRecordedOn: '2026-01-31' }
  assert.equal(patientAge(patient, '2026-01-30'), '')
  assert.equal(patientAge(patient, '2026-01-31'), 'Approximately 1 year 2 months')
  assert.equal(patientAge(patient, '2026-02-27'), 'Approximately 1 year 2 months')
  assert.equal(patientAge(patient, '2026-02-28'), 'Approximately 1 year 3 months')
  assert.equal(patientAge({ ...patient, estimatedAgeMonths: 0 }, '2026-01-31'), 'Approximately 0 months')
  assert.equal(patientAge({ ...patient, estimatedAgeMonths: null }, '2026-01-31'), '')
  assert.equal(patientAge({ ...patient, dateOfBirth: '2025-01-31' }, '2026-01-31'), '1 year')
})

test('certificates use completed months and do not invent missing ages or expiration dates', () => {
  assert.equal(certificateAge(null, '2026-03-02'), '')
  assert.equal(certificateAge('2025-03-03', '2026-03-02'), '11 months')
  assert.equal(certificateAge('2025-03-03', '2026-03-03'), '1 year')
  const vaccine = { vaccineName: 'Example', administeredOn: '2026-01-01', nextDueOn: '2027-01-01', lotNumber: 'A' }
  const items = certificateVaccines([{ ...vaccine, id: '1' }, { ...vaccine, id: '2' }])
  assert.deepEqual(items.map(item => item.id), ['1', '2'])
  assert.deepEqual(items[0], { id: '1', product: 'Example', lot: 'A', date: 'Jan 1, 2026' })
})

test('active and completed prescriptions accept instructions alone but not private notes or diagnosis alone', () => {
  const visit = { status: 'Completed', instructions: '', prescriptionItems: [{ medicationName: 'Example' }] }
  assert.equal(canPrintPrescription(visit), true)
  const withoutMedication = { ...visit, clinicalNotes: 'Private', diagnosis: 'Exam', prescriptionItems: [] }
  assert.equal(canPrintPrescription(withoutMedication), false)
  assert.equal(canPrintPrescription({ ...withoutMedication, instructions: ' \n- ' }), false)
  const instructionsOnly = { ...withoutMedication, instructions: '1. **Follow up** tomorrow' }
  assert.equal(canPrintPrescription(instructionsOnly), true)
  for (const status of ['InProgress', 'Completed']) {
    assert.equal(canPrintPrescription({ ...visit, status }), true)
    assert.equal(canPrintPrescription({ ...instructionsOnly, status }), true)
    assert.equal(canPrintPrescription({ ...withoutMedication, status }), false)
  }
  assert.equal(canPrintPrescription({ ...visit, status: 'Cancelled' }), false)
  assert.equal(canPrintPrescription({ ...instructionsOnly, status: 'Cancelled' }), false)
})

test('a prescription can be printed before clinical care is completed', () => {
  assert.equal(canPrintPrescription({
    status: 'InProgress', instructions: '', prescriptionItems: [{ medicationName: 'Example', presentation: 'Tablet', dosageDirections: 'Daily' }],
  }), true)
  assert.equal(canPrintPrescription({ status: 'InProgress', instructions: 'Return next week', prescriptionItems: [] }), true)
})

test('prescriptions share clinic branding and use the clinic date and individual credentials', () => {
  const clinic = { name: 'Clinic', address: 'Main St', logoUrl: 'https://example.test/logo.png', timeZoneId: 'America/Mexico_City' }
  const visit = { startedAt: '2026-10-08T12:00:00Z', prescriptionLastUpdatedAt: '2026-10-10T02:00:00Z',
    clinicianName: 'First', clinicianTitles: 'Dr.', clinicianLicenseNumber: 'A' }
  const first = prescriptionHeader(clinic, visit)
  const second = prescriptionHeader(clinic, { ...visit, clinicianName: 'Second', clinicianLicenseNumber: 'B' })
  assert.equal(first.date, new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date('2026-10-09')))
  assert.equal(first.logo, clinic.logoUrl)
  assert.deepEqual(second, { ...first, clinician: 'Dr. Second', license: 'B' })
  assert.equal(prescriptionHeader({ ...clinic, logoUrl: 'http://example.test/logo.png' }, visit).logo, '')
})

function printWindow() {
  const element = tag => ({
    tag, textContent: '', children: [],
    style: {},
    append(child) { this.children.push(child) },
    replaceChildren(...children) { this.children = children },
    addEventListener() {},
  })
  const popup = {
    opener: {}, prints: 0, closed: false,
    document: { documentElement: {}, title: '', head: element('head'), body: element('body'), createElement: element },
    focus() {},
    print() { this.prints++ },
    close() { this.closed = true },
  }
  return popup
}

const content = node => [node.textContent, ...node.children.map(content)].join('\n')

function installWindow(t, value) {
  const original = globalThis.window
  globalThis.window = value
  t.after(() => {
    if (original === undefined) delete globalThis.window
    else globalThis.window = original
    i18n.changeLanguage('en')
  })
}

test('new print windows use the selected clinic palette for both drafts and receipts', async t => {
  let popup
  const dataset = {}
  installWindow(t, { document: { documentElement: { dataset } }, open: () => popup })
  for (const [theme, colors] of Object.entries(themes)) {
    dataset.clinicTheme = theme
    popup = printWindow()
    await printDocument(async () => ({ title: 'Health certificate', fields: {}, preparedBy: 'Vet' }))
    assert.ok(content(popup.document.head).includes(colors.accent))
    popup = printWindow()
    printReceipt({ account: { id: 'test', currency: 'USD', lines: [], total: 0, balanceDue: 0, updatedAt: '2026-12-16T12:00:00Z' } })
    assert.ok(content(popup.document.head).includes(colors.primary))
  }
})

test('printed document labels follow the clinic language while entered text is preserved', async t => {
  let popup
  installWindow(t, { open: () => popup })
  for (const language of ['en', 'es']) {
    i18n.changeLanguage(language)
    popup = printWindow()
    await printDocument(async () => ({
      title: 'Health certificate',
      fields: { Patient: 'Luna <script>', Species: 'Feline', Date: '2026-10-09', Notes: 'Save clinic' },
      preparedBy: 'María test',
    }))
    assert.equal(popup.document.documentElement.lang, language)
    assert.equal(popup.document.title, language === 'es' ? 'Certificado de salud' : 'Health certificate')
    const text = content(popup.document.body)
    assert.ok(text.includes(language === 'es' ? 'Especie: Felino' : 'Species: Feline'))
    assert.ok(text.includes('Luna <script>'))
    assert.ok(text.includes('Save clinic'))
    assert.ok(text.includes('María test'))
    assert.equal(popup.opener, null)
    assert.equal(popup.prints, 1)
  }
})

test('receipts translate labels and payment methods without changing financial or entered values', t => {
  let popup
  installWindow(t, { open: () => popup })
  const receipt = {
    account: {
      id: 'account-test', patientId: 'patient-test', patientName: 'Luna test', currency: 'EUR',
      updatedAt: '2026-10-09T17:00:00Z', total: 100, balanceDue: 60,
      lines: [{ name: '<img src=x>', quantity: 2, unitPrice: 50, lineTotal: 100 }],
    },
    payment: {
      id: 'payment-test', kind: 'Payment', method: 'Cash', amount: 40,
      createdAt: '2026-10-09T17:00:00Z', note: 'Save clinic', cashReceived: 50, changeGiven: 10,
    },
  }
  for (const language of ['en', 'es']) {
    i18n.changeLanguage(language)
    popup = printWindow()
    printReceipt(receipt)
    const text = content(popup.document.body)
    assert.equal(popup.document.documentElement.lang, language)
    assert.ok(text.includes(language === 'es' ? 'Efectivo' : 'Cash'))
    assert.ok(text.includes(language === 'es' ? 'Cambio:' : 'Change:'))
    for (const amount of [100, 60, 50, 40, 10]) assert.ok(text.includes(formatMoney(amount, 'EUR')))
    for (const entered of ['<img src=x>', 'Luna test', 'Save clinic', 'payment-test']) assert.ok(text.includes(entered))
    assert.equal(popup.opener, null)
    assert.equal(popup.prints, 1)
    assert.ok(!popup.document.body.children.some(child => child.tag === 'img'))
  }
  receipt.account.patientName = null
  popup = printWindow()
  printReceipt({ ...receipt, payment: null })
  const text = content(popup.document.body)
  assert.ok(text.includes(i18n.t('Linked patient ({{id}})', { id: 'patient-test' })))
  assert.ok(text.includes(i18n.t('Fulfillment receipt')))
})

test('printing reports blocked popups and closes failed document previews', async t => {
  let alert
  installWindow(t, { open: () => null, alert: message => { alert = message } })
  i18n.changeLanguage('es')
  await assert.rejects(printDocument(async () => ({})), /ventanas emergentes/)
  printReceipt({ account: {} })
  assert.ok(alert.includes('ventanas emergentes'))
  const popup = printWindow()
  globalThis.window.open = () => popup
  const failure = new Error('Document API failed')
  await assert.rejects(printDocument(async () => { throw failure }), error => error === failure)
  assert.equal(popup.closed, true)
})
