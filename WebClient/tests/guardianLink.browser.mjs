import assert from 'node:assert/strict'
import test from 'node:test'
import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'

test('retrying a failed patient link after reload reuses the created guardian', { timeout: 30000 }, async t => {
  const fixture = {
    name: 'guardian-link-fixture',
    enforce: 'pre',
    resolveId(id, importer) {
      if (id === './application' && /[\\/]src[\\/]main\.tsx$/.test(importer || '')) return '\0guardian-link-app'
      if (id === '../auth' && /[\\/]src[\\/]pages[\\/]RegistrationPage\.tsx$/.test(importer || '')) return '\0guardian-link-auth'
    },
    load(id) {
      if (id === '\0guardian-link-auth') return "export const useAuthentication = () => ({ currentUser: { clinicId: sessionStorage.getItem('selectedClinicId') || 'clinic-1' } })"
      if (id === '\0guardian-link-app') return `
        import React from 'react'
        import { createRoot } from 'react-dom/client'
        import { BrowserRouter, Routes, Route } from 'react-router-dom'
        import { RegistrationPage } from '/src/pages/RegistrationPage.tsx'
        import { SuccessBannerContext } from '/src/successBanner.ts'
        const h = React.createElement
        createRoot(document.getElementById('root')).render(
          h(SuccessBannerContext.Provider, { value: () => {} },
            h(BrowserRouter, null, h(Routes, null,
              h(Route, { path: '/guardians/new', element: h(RegistrationPage, { mode: 'guardian' }) }),
              h(Route, { path: '/patients/:id', element: h('div', null, 'Patient page') }),
            ))),
        )
      `
    },
  }
  const server = await createServer({
    configFile: false, envDir: false, plugins: [fixture, react()],
    optimizeDeps: { include: ['react', 'react-dom/client', 'react-router-dom', 'lucide-react', 'libphonenumber-js'] },
    define: { 'import.meta.env.VITE_API_BASE_URL': '""' },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const profile = resolve('node_modules', `.guardian-link-browser-profile-${process.pid}`)
  let context
  t.after(async () => { await context?.close(); await rm(profile, { recursive: true, force: true, maxRetries: 3 }) })
  context = await chromium.launchPersistentContext(profile, { channel: process.env.EASYVET_BROWSER || 'msedge' })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  let creates = 0
  const links = []
  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/clinic') return route.fulfill({ json: { defaultCountry: 'MX' } })
    if (path === '/api/guardians' && request.method() === 'GET') return route.fulfill({ json: [] })
    if (path === '/api/guardians' && request.method() === 'POST') {
      creates++
      return route.fulfill({ json: { id: `guardian-${creates}` } })
    }
    if (path.startsWith('/api/patients/patient-1/guardians/')) {
      links.push(path)
      return links.length <= 2 ? route.fulfill({ status: 500 }) : route.fulfill({ status: 204 })
    }
    throw new Error(`Unexpected request: ${request.method()} ${path}`)
  })
  const registration = `${server.resolvedUrls.local[0]}guardians/new?patientId=patient-1&returnTo=%2Fpatients%2Fpatient-1`
  await page.goto(registration)
  await page.getByLabel('Full name', { exact: true }).fill('Guardian One')
  await page.getByLabel('Phone', { exact: true }).fill('5551234567')
  await page.getByRole('button', { name: 'Register guardian', exact: true }).click()
  await page.getByRole('alert').waitFor()
  const partialSuccessNotice = await page.getByText('The guardian was registered, but could not be linked to the patient.').count()
  const retry = page.getByRole('button', { name: 'Retry linking guardian', exact: true })
  const pending = await page.evaluate(() => Object.entries(sessionStorage).filter(([key]) => key.startsWith('pendingGuardianLink:')))
  assert.equal(pending.length, 1)
  assert.equal(pending[0][1], 'guardian-1')
  await page.goto(`${server.resolvedUrls.local[0]}guardians/new?patientId=patient-2`)
  await page.getByLabel('Full name', { exact: true }).waitFor()
  await page.evaluate(() => sessionStorage.setItem('selectedClinicId', 'clinic-2'))
  await page.goto(registration)
  await page.getByLabel('Full name', { exact: true }).waitFor()
  await page.evaluate(() => sessionStorage.setItem('selectedClinicId', 'clinic-1'))
  await page.goto(registration)
  await page.reload()
  await retry.click()
  await page.getByRole('alert').waitFor()
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), pending[0][0]), 'guardian-1')
  await retry.click()
  await page.getByText('Patient page', { exact: true }).waitFor()
  assert.equal(creates, 1)
  assert.deepEqual(links, Array(3).fill('/api/patients/patient-1/guardians/guardian-1'))
  assert.equal(partialSuccessNotice, 1)
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), pending[0][0]), null)

  await t.test('a storage write failure preserves the in-memory retry and warns against reload', async () => {
    await page.goto(registration)
    await page.getByLabel('Full name', { exact: true }).fill('Guardian Two')
    await page.getByLabel('Phone', { exact: true }).fill('5557654321')
    await page.evaluate(() => {
      const setItem = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('pendingGuardianLink:')) throw new Error('Storage unavailable')
        return setItem.call(this, key, value)
      }
    })
    await page.getByRole('button', { name: 'Register guardian', exact: true }).click()
    await page.getByText('The guardian was registered, but recovery is unavailable in this tab. Retry linking without reloading.').waitFor()
    assert.equal(creates, 2)
    assert.equal(links.length, 3)
    await retry.click()
    await page.getByText('Patient page', { exact: true }).waitFor()
    assert.equal(creates, 2)
    assert.equal(links.at(-1), '/api/patients/patient-1/guardians/guardian-2')
  })
})
