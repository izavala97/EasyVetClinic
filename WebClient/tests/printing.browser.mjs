import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'

test('printed prescriptions stay compact without clipping longer medication lists', { timeout: 30000 }, async t => {
  const entry = `
    import React from 'react'
    import { createRoot } from 'react-dom/client'
    import { BrowserRouter, Routes, Route } from 'react-router-dom'
    import { PrescriptionPage } from '/src/pages/PrescriptionPage.tsx'
    import { applyTheme } from '/src/themes.ts'
    import i18n from '/src/i18n.ts'
    import '/src/index.css'
    import '/src/App.css'
    applyTheme()
    i18n.changeLanguage(new URLSearchParams(location.search).get('language') || 'en')
    createRoot(document.getElementById('root')).render(React.createElement(BrowserRouter, null,
      React.createElement('main', { className: 'application-shell' },
        React.createElement('aside', { className: 'sidebar' }, 'Navigation'),
        React.createElement('section', { className: 'workspace' },
          React.createElement(Routes, null,
            React.createElement(Route, { path: '/consultations/:consultationId/prescription',
              element: React.createElement(PrescriptionPage) }))))))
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
    address: '123 Example Street, City Center', addressCountry: 'MX',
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
      await page.emulateMedia({ media: 'print' })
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
      assert.equal(await page.locator('.print-toolbar').isVisible(), false)
      assert.equal(await page.locator('.sidebar').isVisible(), false)
      assert.ok(await page.locator('.prescription-signer').isVisible())
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
      for (const format of ['Letter', 'A4']) {
        const pdf = await page.pdf({ format, margin: { top: '0.5in', right: '0.5in', bottom: '0.5in', left: '0.5in' } })
        const pages = [...pdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length
        assert.ok(count === 24 ? pages > 1 : pages === 1, `${language}: ${count} medications on ${format}: ${pages} pages`)
      }
    }
  }
  assert.deepEqual(failures, [])
})
