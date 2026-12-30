import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

async function assertNumberedPages(pdf) {
  const task = getDocument({ data: new Uint8Array(pdf), useSystemFonts: true })
  try {
    const document = await task.promise
    const pages = []
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number)
      const { items } = await page.getTextContent()
      const text = items.filter(item => 'str' in item)
      const footer = text.filter(item => item.transform[5] < 36).map(item => item.str).join(' ').trim()
      assert.equal(footer, `${number} / ${document.numPages}`, 'Each printed page must contain its own current / total counter, without browser headers or footers')
      pages.push(text.map(item => item.str).join(' '))
    }
    return pages
  } finally { await task.destroy() }
}

test('printed prescriptions stay compact without clipping longer medication lists', { timeout: 30000 }, async t => {
  const entry = `
    import React from 'react'
    import { createRoot } from 'react-dom/client'
    import { BrowserRouter, Routes, Route } from 'react-router-dom'
    import { PrescriptionPage } from '/src/pages/PrescriptionPage.tsx'
    import { AuthenticationContext } from '/src/auth.ts'
    import { SuccessBannerProvider } from '/src/components/SuccessBannerProvider.tsx'
    import { useSuccessBanner } from '/src/successBanner.ts'
    import { applyTheme } from '/src/themes.ts'
    import i18n from '/src/i18n.ts'
    import '/src/index.css'
    import '/src/App.css'
    applyTheme()
    i18n.changeLanguage(new URLSearchParams(location.search).get('language') || 'en')
    function NoticeTrigger() {
      const show = useSuccessBanner()
      return React.createElement('button', { className: 'print-toolbar',
        onClick: () => show(i18n.t('All clinical changes saved.')) }, 'Show save notification')
    }
    createRoot(document.getElementById('root')).render(React.createElement(AuthenticationContext.Provider,
      { value: { currentUser: { role: 'Veterinarian' } } }, React.createElement(SuccessBannerProvider, null,
      React.createElement(NoticeTrigger),
      React.createElement(BrowserRouter, null,
      React.createElement('main', { className: 'application-shell' },
        React.createElement('aside', { className: 'sidebar' }, 'Navigation'),
        React.createElement('section', { className: 'workspace' },
          React.createElement(Routes, null,
            React.createElement(Route, { path: '/consultations/:consultationId/prescription',
              element: React.createElement(PrescriptionPage) }))))))))
  `
  const server = await createServer({
    configFile: false, envDir: false, plugins: [{
      name: 'print-test-fixture',
      resolveId(id) { if (id === 'virtual:print-test') return '\0print-test' },
      load(id) { if (id === '\0print-test') return entry },
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (!request.url?.startsWith('/consultations/')) return next()
          response.setHeader('Content-Type', 'text/html')
          response.end('<div id="root"></div><script type="module" src="/@id/__x00__print-test"></script>')
        })
      },
    }, react()],
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: process.env.EASYVET_BROWSER || 'msedge' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 720, height: 960 } })
  page.setDefaultTimeout(5000)
  const failures = []
  page.on('pageerror', error => failures.push(error.message))
  const clinic = {
    name: 'Example Veterinary Clinic', description: 'Companion animal medicine and surgery',
    address: '123 Example Street, City Center', addressLocality: 'Example Municipality', addressCountry: 'MX',
    logoUrl: 'https://clinic.example.test/logo.svg', timeZoneId: 'America/Mexico_City',
  }
  const patient = {
    id: 'patient', name: 'Luna', species: 'Canine', breed: 'Mixed', sex: 'Female',
    dateOfBirth: '2022-01-01', weight: '12 kg', color: 'Brown',
    guardianId: 'guardian', guardianName: 'Example Guardian', guardianPhone: '5550100000',
    guardians: [{ id: 'guardian', address: '456 Example Avenue', addressCountry: 'MX' }],
  }
  let medicationCount = 3
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.hostname === 'clinic.example.test') return route.fulfill({
      contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="84" height="84"><rect width="84" height="84" fill="teal"/></svg>',
    })
    if (url.origin !== new URL(server.resolvedUrls.local[0]).origin) return route.abort()
    if (url.pathname === '/api/clinic') return route.fulfill({ json: clinic })
    if (url.pathname === '/api/patients/patient') return route.fulfill({ json: patient })
    if (url.pathname === '/api/consultations/visit') return route.fulfill({ json: {
      id: 'visit', patientId: 'patient', status: 'InProgress', startedAt: '2026-12-21T12:00:00Z',
      clinicianName: 'Example Veterinarian', clinicianTitles: 'Dr.', clinicianLicenseNumber: 'TEST-123',
      clinicianPhone: '5550100001', diagnosis: 'Gastrointestinal inflammation requiring treatment and follow-up.',
      instructions: '1. Provide fresh water and small meals.\n2. Return in one week or earlier if symptoms worsen.',
      prescriptionItems: Array.from({ length: medicationCount }, (_, index) => ({
        id: String(index), medicationName: `Example medication ${index + 1}`,
        presentation: 'Oral suspension', concentration: '240 mg / 1 ml',
        dosageDirections: 'Administer 3 ml orally every 8 hours for 7 days. Separate from other medications or food by one hour.',
      })),
    } })
    return route.continue()
  })
  for (const language of ['en', 'es']) {
    for (const count of [3, 6, 24]) {
      medicationCount = count
      await page.goto(`${server.resolvedUrls.local[0]}consultations/visit/prescription?language=${language}`)
      await page.locator('.prescription-medications > li').last().waitFor()
      await page.locator('header img').evaluate(image => image.decode())
      await page.getByRole('button', { name: 'Show save notification' }).click()
      await page.locator('.success-banner').waitFor({ state: 'visible' })
      await page.emulateMedia({ media: 'print' })
      assert.equal(await page.locator('.success-banner').isVisible(), false, 'Save notifications must not be printed')
      await page.evaluate(() => document.fonts.ready)
      const bounds = await page.locator('.veterinary-prescription').boundingBox()
      assert.ok(bounds)
      if (count === 3) {
        t.diagnostic(`${language}: three medications use ${Math.ceil(bounds.height)}px of 960px printable Letter height`)
        assert.ok(bounds.height <= 720, `${language}: three medications should use at most 75% of printable Letter height, got ${bounds.height}px`)
        const fontSize = await page.locator('.prescription-medications').evaluate(element => parseFloat(getComputedStyle(element).fontSize))
        assert.ok(fontSize >= 14, 'Medication directions must remain at least 10.5pt')
      }
      assert.equal(await page.locator('.prescription-medications > li').count(), count)
      assert.equal(await page.locator('.veterinary-prescription .print-toolbar').isVisible(), false)
      assert.equal(await page.locator('.sidebar').isVisible(), false)
      assert.ok(await page.locator('.prescription-signer').isVisible())
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
      for (const format of ['Letter', 'A4']) {
        assert.equal(await page.locator('.success-banner').count(), 1, 'The notification must still be present when generating the PDF')
        const pdf = await page.pdf({ format, margin: { top: '0.5in', right: '0.5in', bottom: '0.5in', left: '0.5in' } })
        const printed = await assertNumberedPages(pdf)
        assert.ok(printed[0].includes('Example Municipality'), 'Prescription PDF must include the clinic locality')
        assert.ok(printed.every(text => !text.includes(language === 'en'
          ? 'All clinical changes saved.' : 'Todos los cambios clínicos se guardaron.')), 'PDF must not include the save notification')
        const pages = printed.length
        assert.ok(count === 24 ? pages > 1 : pages === 1, `${language}: ${count} medications on ${format}: ${pages} pages`)
      }
      await page.emulateMedia({ media: 'screen' })
    }
  }
  assert.deepEqual(failures, [])
})

test('bilingual document defaults, clinic customization and confirmed generic restoration', { timeout: 60000 }, async t => {
  const entry = `
    import React from 'react'
    import { createRoot } from 'react-dom/client'
    import { createBrowserRouter, RouterProvider } from 'react-router-dom'
    import { ClinicDocumentSettings } from '/src/components/ClinicDocumentSettings.tsx'
    import { DocumentDraftPage } from '/src/pages/DocumentDraftPage.tsx'
    import { HealthCertificatePage } from '/src/pages/HealthCertificatePage.tsx'
    import { AuthenticationContext } from '/src/auth.ts'
    import { SuccessBannerContext } from '/src/successBanner.ts'
    import i18n from '/src/i18n.ts'
    import '/src/index.css'
    import '/src/App.css'
    i18n.changeLanguage(new URLSearchParams(location.search).get('language') || 'en')
    const h = React.createElement
    createRoot(document.getElementById('root')).render(
      h(AuthenticationContext.Provider, { value: { currentUser: { objectId: 'vet', displayName: 'Example Representative', role: 'Veterinarian' } } },
        h(SuccessBannerContext.Provider, { value: () => {} },
          h(RouterProvider, { router: createBrowserRouter([
            { path: '/settings', element: h(ClinicDocumentSettings) },
            { path: '/patients/:patientId/forms/:formId', element: h(DocumentDraftPage) },
            { path: '/patients/:patientId/health-certificate', element: h(HealthCertificatePage) },
            { path: '/consultations/:consultationId/report', element: h(DocumentDraftPage) },
          ]) }))))
  `
  const server = await createServer({
    configFile: false, envDir: false, plugins: [{
      name: 'document-test-fixture',
      resolveId(id) { if (id === 'virtual:document-test') return '\0document-test.tsx' },
      load(id) { if (id === '\0document-test.tsx') return entry },
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (!/^\/(settings|patients|consultations)(\/|\?|$)/.test(request.url || '')) return next()
          response.setHeader('Content-Type', 'text/html')
          response.end('<div id="root"></div><script type="module" src="/@id/__x00__document-test.tsx"></script>')
        })
      },
    }, react()],
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: process.env.EASYVET_BROWSER || 'msedge' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 720, height: 960 } })
  page.setDefaultTimeout(5000)
  const failures = []
  page.on('pageerror', error => failures.push(error.message))
  const { templateTypes, genericDocumentClauses } = await import('../src/documentTemplates.ts')
  const templates = templateTypes.map(({ id }) => ({ documentType: id, clauses: '', version: 0, updatedAt: null }))
  const saves = []
  const issued = []
  await page.addInitScript(() => { window.print = () => { window.printed = !!document.querySelector('.consent-stamp') } })
  await page.route('https://clinic.example.test/logo.svg', route => route.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="84" height="84"><rect width="84" height="84" fill="teal"/></svg>',
  }))
  await page.route('**/api/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/patients/patient/consents' && request.method() === 'POST') {
      const { id, content } = request.postDataJSON()
      const template = templates.find(item => item.documentType === content.documentType)
      const summary = { id, documentType: content.documentType, version: 1, guardianName: content.fields.Guardian,
        recordedBy: 'Example Representative', isSigned: content.acknowledged, issuedAt: '2026-12-21T17:00:00Z' }
      issued.push(content)
      return route.fulfill({ status: 201, json: { summary, content, approvedClauses: !!template.clauses, fingerprint: 'f'.repeat(64) } })
    }
    if (path === '/api/clinic/document-templates') return route.fulfill({ json: templates })
    if (path.startsWith('/api/clinic/document-templates/')) {
      const type = path.split('/').at(-1)
      const value = request.postDataJSON()
      const template = templates.find(item => item.documentType === type)
      assert.equal(value.expectedVersion, template.version)
      saves.push({ type, ...value })
      template.clauses = value.clauses
      template.version++
      return route.fulfill({ status: 204 })
    }
    if (path === '/api/clinic') return route.fulfill({ json: {
      name: 'Example Veterinary Clinic', description: 'Companion animal medicine and surgery',
      address: '123 Example Street, City Center', addressState: 'Jalisco', addressCountry: 'MX',
      addressLocality: 'Example Municipality',
      logoUrl: 'https://clinic.example.test/logo.svg', timeZoneId: 'UTC', theme: 'forest',
    } })
    if (path === '/api/patients/patient') return route.fulfill({ json: {
      id: 'patient', name: 'Example patient', guardianName: 'Example Patient Guardian', guardianPhone: '5550100000',
      species: 'Canine', breed: 'Mixed', sex: 'Female', dateOfBirth: '2022-01-01', color: 'Brown', weight: '12 kg',
      guardianId: 'guardian', guardians: [{ id: 'guardian', name: 'Example Patient Guardian', phone: '5550100000', address: '456 Example Avenue, Central neighborhood',
        addressState: 'Jalisco', addressCountry: 'MX', phoneCountry: 'MX', phoneCountryConfirmed: true, identityNumber: 'TEST-ID-001' }],
    } })
    if (path === '/api/clinicians' || path.endsWith('/vaccinations')) return route.fulfill({ json: [] })
    if (path === '/api/consultations/visit') return route.fulfill({ json: {
      id: 'visit', patientId: 'patient', status: 'Completed', startedAt: '2026-12-21T12:00:00Z',
      chiefComplaint: 'Example complaint', clinicalNotes: 'Recorded findings', diagnosis: 'Recorded diagnosis',
      prescriptionItems: [], instructions: 'Recorded recommendations', clinicianName: 'Recorded Veterinarian', clinicianTitles: 'Dr.',
    } })
    return route.fulfill({ status: 404 })
  })
  const base = server.resolvedUrls.local[0]
  for (const language of ['en', 'es']) {
    for (const { id } of templateTypes) {
      const path = id === 'medical-report' ? 'consultations/visit/report'
        : id === 'health-certificate' ? 'patients/patient/health-certificate' : `patients/patient/forms/${id}`
      await page.goto(`${base}${path}?language=${language}`)
      const expected = genericDocumentClauses(id, language).split('\n').at(-1).replace(/^\d+\.\s+/, '').replaceAll('**', '')
      const content = id === 'health-certificate' ? page.getByRole('textbox', { name: language === 'en' ? 'Clinical declaration' : 'Declaración clínica', exact: true })
        : page.locator('.approved-clauses')
      await content.getByText(expected, { exact: true }).waitFor()
      await page.locator('header img').evaluate(image => image.decode())
      assert.equal(await page.locator('.print-review-notice').isVisible(), true)
      if (id !== 'health-certificate') {
        const signer = page.getByLabel(id === 'medical-report' ? (language === 'en' ? 'Veterinarian' : 'Veterinario')
          : (language === 'en' ? 'Clinic representative (name)' : 'Representante de la clínica (nombre)'), { exact: true })
        let expectedSigner = id === 'medical-report' ? 'Dr. Recorded Veterinarian' : 'Example Representative'
        assert.equal(await signer.inputValue(), expectedSigner,
          'Consents must default to the current user; medical reports must retain the recorded clinician')
        if (id === 'hospitalization') {
          expectedSigner = 'Alternate representative'
          await signer.fill(expectedSigner)
        }
        await page.getByRole('button', { name: language === 'en' ? 'Print document' : 'Imprimir documento', exact: true }).waitFor()
        assert.equal(await page.getByLabel(language === 'en' ? 'Place of issue' : 'Lugar de expedición', { exact: true }).count(), 0)
        assert.equal(await page.getByLabel(language === 'en' ? 'Date' : 'Fecha', { exact: true }).count(), 1)
        assert.equal(await page.getByLabel(language === 'en' ? 'Date' : 'Fecha', { exact: true }).getAttribute('type'), 'date')
        if (id === 'hospitalization' || id === 'discharge') {
          const dateLabel = id === 'hospitalization' ? (language === 'en' ? 'Admission date' : 'Fecha de ingreso')
            : (language === 'en' ? 'Discharge date' : 'Fecha de alta')
          assert.equal(await page.getByLabel(dateLabel, { exact: true }).getAttribute('type'), 'date')
        }
        if (id === 'boarding-contract') {
          for (const label of (language === 'en' ? ['Caregiver', 'Guarantor and contact', 'Other pets']
            : ['Cuidador', 'Aval y contacto', 'Otras mascotas']))
            assert.equal(await page.getByLabel(label, { exact: true }).count(), 0)
          assert.equal(await page.getByLabel(language === 'en' ? 'Identity number' : 'Número de identificación', { exact: true }).inputValue(), 'TEST-ID-001')
          await page.getByLabel(language === 'en' ? 'Second emergency contact (name)' : 'Segundo contacto de emergencia (nombre)', { exact: true }).fill('Alternate Guardian')
          const phone = page.getByLabel(language === 'en' ? 'Second emergency contact (phone)' : 'Segundo contacto de emergencia (teléfono)', { exact: true })
          assert.equal(await phone.getAttribute('type'), 'tel')
          await phone.fill('+52 5550100002')
          const admission = page.getByLabel(language === 'en' ? 'Admission date' : 'Fecha de ingreso', { exact: true })
          const departure = page.getByLabel(language === 'en' ? 'Departure date' : 'Fecha de salida', { exact: true })
          const nights = page.getByLabel(language === 'en' ? 'Nights' : 'Noches', { exact: true })
          assert.equal(await admission.getAttribute('type'), 'date')
          assert.equal(await departure.getAttribute('type'), 'date')
          assert.equal(await nights.getAttribute('type'), 'number')
          assert.equal(await nights.isEditable(), false)
          assert.equal(await nights.inputValue(), '')
          await admission.fill('2026-03-07')
          await departure.fill('2026-03-06')
          await page.getByRole('alert').getByText(language === 'en' ? 'Departure date must be on or after admission date.'
            : 'La fecha de salida no puede ser anterior a la fecha de ingreso.', { exact: true }).waitFor()
          assert.equal(await page.getByRole('button', { name: language === 'en' ? 'Print document' : 'Imprimir documento', exact: true }).isDisabled(), true)
          assert.equal(await nights.inputValue(), '')
          await departure.fill('2026-03-10')
          assert.equal(await nights.inputValue(), '3')
          assert.equal(await page.getByRole('alert').count(), 0)
          await departure.fill('2026-03-11')
          assert.equal(await nights.inputValue(), '4')
          await admission.fill('')
          assert.equal(await nights.inputValue(), '')
          await admission.fill('2026-03-08')
          assert.equal(await nights.inputValue(), '3')
        }
        if (id !== 'medical-report') {
          assert.equal(await page.locator('.empty-print-field').isVisible(), true)
          await page.emulateMedia({ media: 'print' })
          assert.equal(await page.locator('.consent-in-progress article').isVisible(), false, 'Unissued drafts must not masquerade as issued printouts')
          await page.emulateMedia({ media: 'screen' })
          await page.getByRole('button', { name: language === 'en' ? 'Print document' : 'Imprimir documento', exact: true }).click()
          await page.waitForFunction(() => window.printed)
          assert.equal(issued.at(-1).documentType, id)
          assert.equal(issued.at(-1).language, language)
          assert.ok(issued.at(-1).logo, 'The archived header must contain a snapshot, not a live URL')
          assert.equal(issued.at(-1).acknowledged, false)
        }
        await page.emulateMedia({ media: 'print' })
        await page.evaluate(() => document.fonts.ready)
        assert.equal(await page.locator('.document-clauses').evaluate(element => getComputedStyle(element).display), 'block')
        assert.equal(await page.locator('.document-clauses h2').count(), 1)
        assert.equal(await page.locator('.print-review-notice').isVisible(), false)
        if (id !== 'medical-report') {
          assert.equal(await page.locator('.empty-print-field').isVisible(), false)
          const signatures = await page.locator('.document-signatures .signature-line').all()
          const [guardian, representative] = await Promise.all(signatures.map(signature => signature.boundingBox()))
          assert.ok(guardian && representative && representative.x > guardian.x)
          assert.ok(Math.abs(guardian.y - representative.y) <= 1, 'Signatures should share a row')
          const fontSize = await page.locator('.approved-clauses').evaluate(element => parseFloat(getComputedStyle(element).fontSize))
          assert.ok(fontSize >= 13.3, 'Clauses must remain at least 10pt')
        }
        for (const format of ['Letter', 'A4']) {
          const pdf = await page.pdf({ format, margin: { top: '0.5in', right: '0.5in', bottom: '0.5in', left: '0.5in' } })
          const printed = await assertNumberedPages(pdf)
          assert.ok(printed.some(text => text.includes(expectedSigner)), 'The selected signer must appear in the final PDF')
          if (id === 'boarding-contract') {
            const text = printed.join(' ')
            assert.ok(text.includes('Alternate Guardian') && text.includes('+52 5550100002'),
              'The second emergency contact must appear in the printed contract')
            assert.match(text, language === 'en' ? /Nights:\s+3\b/ : /Noches:\s+3\b/,
              'The calculated night count must appear in the printed contract')
            const expectedDate = new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date('2026-03-08T12:00:00'))
            assert.ok(text.includes(expectedDate), 'Date controls must print localized dates rather than empty input controls')
          }
          assert.ok(printed[0].includes('Example Municipality'), 'Document PDF must include the clinic locality')
          assert.ok(printed.every(text => !text.includes(language === 'en'
            ? 'Generic template' : 'Plantilla genérica')), 'Generic-template editor guidance must not appear in the printed PDF')
          assert.ok(printed.every(text => !/\b(Draft|Borrador)\b/.test(text)), 'Final consent forms and medical reports must not be marked as drafts')
          if (id !== 'medical-report') {
            assert.equal(printed.length, 1, `${id}/${language} generic consent should fit one ${format} page`)
          }
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
        await page.emulateMedia({ media: 'screen' })
        if (id !== 'medical-report') assert.equal(await page.locator('.consent-sheet input').count(), 0)
      } else {
        await page.emulateMedia({ media: 'print' })
        assert.equal(await page.locator('.print-review-notice').isVisible(), false)
        const printed = await assertNumberedPages(await page.pdf({ format: 'Letter' }))
        assert.ok(printed.every(text => !text.includes(language === 'en' ? 'Generic template' : 'Plantilla genérica')))
        await page.emulateMedia({ media: 'screen' })
        await page.getByRole('checkbox').check()
        await page.getByRole('button', {
          name: language === 'en' ? 'Print final certificate' : 'Imprimir certificado final', exact: true,
        }).first().waitFor()
        await page.emulateMedia({ media: 'print' })
        const finalCertificate = await assertNumberedPages(await page.pdf({ format: 'Letter' }))
        assert.ok(finalCertificate[0].includes('Example Municipality'), 'Health certificate must include the clinic locality')
        assert.ok(finalCertificate.every(text => !/\b(Draft|Borrador)\b/.test(text)), 'A reviewed health certificate must print without a draft marker')
        await page.emulateMedia({ media: 'screen' })
      }
    }
  }
  assert.equal(saves.length, 0, 'Viewing defaults must not write clinic settings')
  const surgical = templates.find(item => item.documentType === 'surgical-consent')
  surgical.clauses = 'Custom clinic wording.'
  surgical.version = 3
  await page.goto(`${base}settings`)
  const editor = page.getByRole('textbox', { name: 'Approved clinic clauses', exact: true })
  await editor.getByText(surgical.clauses, { exact: true }).waitFor()
  const templateSelector = page.getByRole('combobox', { name: /Document type/ })
  await templateSelector.selectOption('privacy-policy')
  await editor.fill('Unsaved privacy review.')
  await templateSelector.selectOption('surgical-consent')
  await page.getByRole('combobox', { name: /Generic template language/ }).selectOption('es')
  page.once('dialog', dialog => dialog.dismiss())
  await page.getByRole('button', { name: 'Restore generic template', exact: true }).click()
  assert.equal(await editor.textContent(), surgical.clauses)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Restore generic template', exact: true }).click()
  await editor.getByText('Alcance.', { exact: true }).waitFor()
  assert.equal(saves.length, 0, 'Restoring in the editor must not persist until Save')
  await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/api/clinic/document-templates') && response.request().method() === 'GET'),
    page.getByRole('button', { name: 'Save approved clauses', exact: true }).click(),
  ])
  assert.equal(saves.length, 1)
  assert.equal(saves[0].clauses, genericDocumentClauses('surgical-consent', 'es'))
  assert.equal(saves[0].expectedVersion, 3)
  await templateSelector.selectOption('privacy-policy')
  await editor.getByText('Unsaved privacy review.').waitFor()
  await page.getByRole('combobox', { name: /Document type/ }).selectOption('hospitalization')
  await page.getByRole('textbox', { name: 'Approved clinic clauses', exact: true }).getByText('Admission.', { exact: true }).waitFor()
  for (const language of ['en', 'es']) {
    await page.goto(`${base}patients/patient/forms/surgical-consent?language=${language}`)
    await page.locator('.approved-clauses').getByText('Alcance.', { exact: true }).waitFor()
    assert.equal(await page.locator('.approved-clauses [contenteditable]').count(), 0)
  }
  const hospitalization = templates.find(item => item.documentType === 'hospitalization')
  hospitalization.clauses = Array.from({ length: 40 }, (_, index) =>
    `${index + 1}. **Detailed clause ${index + 1}.** Record the agreed care, limits, risks, contact preferences and follow-up arrangements without omitting relevant information.`).join('\n')
  await page.goto(`${base}patients/patient/forms/hospitalization?language=en`)
  await page.locator('.approved-clauses').getByText('Detailed clause 40.', { exact: true }).waitFor()
  const additional = page.getByRole('textbox', { name: 'Additional information', exact: true })
  await additional.fill('Emergency contact and authorized spending limit recorded for this patient.')
  await page.getByRole('button', { name: 'Print document', exact: true }).click()
  await page.waitForFunction(() => window.printed)
  await page.emulateMedia({ media: 'print' })
  assert.equal(issued.at(-1).additionalInformation, 'Emergency contact and authorized spending limit recorded for this patient.')
  assert.equal(await page.locator('.approved-clauses ol li').count(), 40)
  for (const format of ['Letter', 'A4']) {
    const pdf = await page.pdf({ format, margin: { top: '0.5in', right: '0.5in', bottom: '0.5in', left: '0.5in' } })
    const printed = await assertNumberedPages(pdf)
    assert.ok(printed.length > 1, 'Long custom clauses must flow onto further pages')
    assert.ok(printed.some(text => text.includes('Detailed clause 40.')), 'The last custom clause must not be clipped')
    assert.ok(printed[0].includes('Emergency contact and authorized spending limit recorded for this patient.'))
  }
  assert.ok(await page.locator('.compact-document').evaluate(element => element.scrollHeight <= element.clientHeight + 1))
  await page.emulateMedia({ media: 'screen' })
  for (const language of ['en', 'es']) {
    const es = language === 'es'
    await page.goto(`${base}patients/patient/forms/privacy-policy?language=${language}`)
    await page.getByLabel(es ? 'Contacto para privacidad' : 'Privacy contact', { exact: true }).fill('Office 12')
    await page.getByLabel(es ? 'Plazo o criterios de conservación' : 'Retention period or criteria').fill('Policy A')
    await page.getByRole('button', { name: es ? 'Revisar y firmar' : 'Review and sign' }).click()
    const pad = page.locator('.signature-pad svg')
    await pad.scrollIntoViewIfNeeded()
    const box = await pad.boundingBox()
    await page.mouse.move(box.x + 10, box.y + 30)
    await page.mouse.down()
    await page.mouse.move(box.x + 110, box.y + 48, { steps: 10 })
    await page.mouse.up()
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: es ? 'Guardar e imprimir' : 'Save and print' }).click()
    await page.waitForFunction(() => window.printed)
    assert.equal(issued.at(-1).acknowledged, true)
    assert.ok(issued.at(-1).guardianSignature[0].length >= 4)
    await page.emulateMedia({ media: 'print' })
    await page.locator('.document-signature-block svg polyline').waitFor()
    const text = (await assertNumberedPages(await page.pdf({ format: 'Letter' }))).join(' ')
    assert.ok(text.includes(es ? 'Firmado en pantalla' : 'Signed on screen'))
    assert.ok(text.includes('Office 12') && text.includes('Policy A'))
    assert.ok(!text.includes('TEST-ID-001') && !text.includes('456 Example Avenue'))
    await page.emulateMedia({ media: 'screen' })
  }
  assert.deepEqual(failures, [])
})
