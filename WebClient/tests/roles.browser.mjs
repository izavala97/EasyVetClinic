import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const field = (page, name) => page.getByLabel(name, { exact: true })
const link = (page, name) => page.getByRole('link', { name, exact: true })

async function startApi(id, directory, processes) {
  const api = spawn('dotnet', [join('bin', 'Debug', 'net10.0', 'WebAPI.dll')], {
    cwd: resolve('../WebAPI'),
    env: {
      ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', ASPNETCORE_URLS: 'http://127.0.0.1:0',
      ConnectionStrings__ClinicDatabase: `Data Source=${join(directory, 'browser.db')}`,
      Database__Provider: 'Sqlite', PatientStorage__ContainerUri: '', PatientStorage__Directory: join(directory, 'files'),
      PlatformAdministration__OwnerObjectId: 'owner', DevelopmentIdentity__ObjectId: id,
      DevelopmentIdentity__Email: `${id}@example.test`, DevelopmentIdentity__DisplayName: id,
      Logging__LogLevel__Default: 'Warning', 'Logging__LogLevel__Microsoft.Hosting.Lifetime': 'Information',
      ApplicationInsights__DisableTelemetry: 'true', ApplicationInsights__ConnectionString: '',
      APPLICATIONINSIGHTS_CONNECTION_STRING: '', APPINSIGHTS_CONNECTION_STRING: '',
    }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  processes.push(api)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`API startup timed out: ${id}`)), 30000)
    api.once('error', reject)
    api.once('exit', code => { clearTimeout(timer); reject(new Error(`API exited: ${code}`)) })
    let output = ''
    api.stdout.on('data', chunk => {
      output = (output + chunk).slice(-2048)
      const url = output.match(/Now listening on: (http:\/\/127\.0\.0\.1:\d+)\s/)
      if (url) { clearTimeout(timer); resolve(url[1]) }
    })
  })
}

async function invite(sender, recipient, id, role) {
  const form = sender.locator('form.clinic-profile-form')
  await field(form, 'Email').fill(`${id}@example.test`)
  if (role === 'ClinicAdmin') {
    await form.locator('select:enabled').waitFor()
    assert.equal(await form.locator('select').inputValue(), role)
  } else await form.locator('select').selectOption(role)
  await button(sender, 'Create invitation link').click()
  const url = await field(sender, 'Invitation link').inputValue()
  await recipient.goto(url)
  await button(recipient, 'Accept invitation').click()
  await recipient.locator('.daily-desk').waitFor()
}

async function checkScreen(page) {
  await page.locator('.workspace h1').first().waitFor()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert.ok(overflow <= 1, `${new URL(page.url()).pathname} overflows by ${overflow}px`)
  assert.deepEqual(await page.locator('[role=alert]:visible').allTextContents(), [])
}

test('clinic lifecycle across four workspaces', { timeout: 180000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'easyvet-browser-'))
  const processes = []
  const pages = []
  const failures = []
  let browser, server
  t.after(async () => {
    await browser?.close()
    await server?.close()
    for (const api of processes) {
      if (api.exitCode !== null || !api.pid) continue
      const exit = once(api, 'exit')
      api.kill()
      await exit
    }
    await rm(directory, { recursive: true, maxRetries: 3 })
  })
  server = await createServer({
    configFile: false, envDir: false, plugins: [react()], cacheDir: join(directory, 'vite'),
    server: { host: '127.0.0.1', port: 0, hmr: false }, define: { 'import.meta.env.VITE_API_BASE_URL': '""' },
  })
  await server.listen()
  const baseURL = server.resolvedUrls.local[0]
  browser = await chromium.launch({ channel: process.env.EASYVET_BROWSER || 'msedge' })
  for (const [id, width] of [['owner', 1280], ['admin', 820], ['vet', 950], ['staff', 390]]) {
    const api = await startApi(id, directory, processes)
    const page = await browser.newPage({ baseURL, viewport: { width, height: 900 } })
    pages.push(page)
    page.setDefaultTimeout(6500)
    page.on('pageerror', error => failures.push(`${id}: ${error.message}`))
    await page.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.origin !== new URL(baseURL).origin) return route.abort()
      if (!url.pathname.startsWith('/api/')) return route.continue()
      const response = await route.fetch({ url: api + url.pathname + url.search, maxRedirects: 0 })
      if (response.status() >= 400) failures.push(`${id}: ${url.pathname} ${response.status()}`)
      await route.fulfill({ response })
    })
  }
  const [owner, admin, vet, staff] = pages
  try {
    t.diagnostic('Platform: register a clinic, open support and invite the first administrator')
    await owner.goto('/')
    await link(owner, 'Register clinic').click()
    await field(owner, 'Clinic name').fill('Browser Clinic')
    await button(owner, 'Create clinic').click()
    await button(owner, 'Open support workspace / manage staff').click()
    await invite(owner, admin, 'admin', 'ClinicAdmin')

    t.diagnostic('Clinic administration: staff, branding, credentials, catalog and inventory')
    await admin.goto('/clinic-admin')
    await invite(admin, vet, 'vet', 'Veterinarian')
    await invite(admin, staff, 'staff', 'Staff')
    await field(admin, 'Email').fill('unused@example.test')
    await button(admin, 'Create invitation link').click()
    await field(admin, 'Invitation link').waitFor()
    await admin.locator('.admin-member').filter({ hasText: 'unused@example.test' }).getByRole('button').click()
    await admin.getByText(/Revoked/).waitFor()
    assert.equal(await field(admin, 'Invitation link').count(), 0)
    await checkScreen(admin)
    await admin.goto('/clinic-profile')
    await field(admin, 'Ocean blue').check()
    await button(admin, 'Save clinic').click()
    await admin.locator('html[data-clinic-theme=ocean]').waitFor({ state: 'attached' })
    await field(admin, 'Professional license').fill('DEMO-01')
    await Promise.all([admin.waitForResponse(response => response.url().endsWith('/credentials') && response.ok()),
      button(admin, 'Save credentials').click()])
    await admin.goto('/catalog')
    for (const [kind, name] of [['product', 'Sample food'], ['service', 'Exam fee']]) {
      if (kind === 'service') await admin.getByRole('tab', { name: 'Services' }).click()
      const form = admin.locator('.commerce-form')
      await field(form, 'Name').fill(name)
      await field(form, 'Category').fill('General')
      await field(form, 'Unit').fill('each')
      await field(form, 'Price').fill('50')
      if (kind === 'product') await field(form, 'Track stock').check()
      await field(form, 'Favorite for quick-add').check()
      await button(admin, `Create ${kind}`).click()
      await admin.getByText(name, { exact: true }).first().waitFor()
      await checkScreen(admin)
    }
    await admin.goto('/inventory')
    await admin.locator('.commerce-fields select').nth(1).selectOption({ index: 1 })
    await field(admin, 'Quantity received').fill('4')
    await field(admin, 'Reason').fill('Delivery')
    await button(admin, 'Record received stock').click()
    await admin.getByText('Stock movement recorded.').waitFor()
    await checkScreen(admin)

    t.diagnostic('Reception: register patient and guardian from the schedule, book and check in')
    await link(staff, 'Schedule').click()
    await staff.locator('.appointment-form select').nth(1).selectOption('vet')
    await field(staff, 'Clinic-local time').fill('11:30')
    await link(staff, 'Register patient and guardian').click()
    await field(staff, 'Patient name').fill('Comet')
    await staff.getByRole('checkbox').check()
    await field(staff, 'Full name').fill('Test Guardian')
    await field(staff, 'Phone').fill('5550100')
    await checkScreen(staff)
    await button(staff, 'Register patient').click()
    const patient = staff.locator('.appointment-form select').first()
    await patient.locator('option:checked').filter({ hasText: 'Comet' }).waitFor({ state: 'attached' })
    await staff.locator('.appointment-form select').nth(1).locator('option:checked[value=vet]').waitFor({ state: 'attached' })
    assert.equal(await field(staff, 'Clinic-local time').inputValue(), '11:30')
    await button(staff, 'Schedule visit').click()
    await staff.locator('.schedule-item').waitFor()
    await checkScreen(staff)
    await staff.locator('.schedule-item').click()
    await staff.locator('form select').last().selectOption('CheckedIn')
    await button(staff, 'Save appointment').click()
    await staff.getByText('Appointment updated.').waitFor()
    assert.equal(await button(staff, 'Start consultation').count(), 0)
    await checkScreen(staff)

    t.diagnostic('Veterinarian: consult, record care, charge, finalize and review printed materials')
    await vet.goto(staff.url())
    await button(vet, 'Start consultation').click()
    await vet.locator('.tiptap').first().waitFor()
    const consultation = vet.url()
    await button(vet, 'Care').click()
    await field(vet, 'Weight').fill('8.5')
    await button(vet, 'Record weight').click()
    await vet.getByText('8.5 kg', { exact: true }).first().waitFor()
    await field(vet, 'Vaccine').fill('Sample entry')
    await button(vet, 'Record vaccination').click()
    await vet.getByText('Sample entry').waitFor()
    await button(vet, 'Clinical notes').click()
    await vet.getByRole('textbox', { name: 'Clinical notes' }).fill('Internal observation')
    await button(vet.getByRole('group', { name: 'Clinical notes', exact: true }), 'Insert photo').click()
    const picker = vet.getByRole('dialog')
    const upload = picker.locator('input[type=file]:not([capture])')
    await picker.getByText('No photos yet.').waitFor()
    await upload.setInputFiles({ name: 'observation.png', mimeType: 'image/png',
      buffer: await picker.getByRole('heading').screenshot() })
    await button(picker, 'Save and insert photo').click()
    await picker.waitFor({ state: 'hidden' })
    await vet.getByRole('textbox', { name: 'Home care and follow-up' }).fill('Follow up next week')
    await button(vet, 'Save progress').click()
    await vet.getByText('All clinical changes saved.').waitFor()
    await button(vet, 'Charges').click()
    await button(vet, 'Create account').click()
    await vet.getByRole('button', { name: /Exam fee/ }).click()
    await vet.getByLabel('Add one Exam fee').waitFor()
    await vet.getByRole('button', { name: /Sample food/ }).click()
    await vet.getByLabel('Add one Sample food').waitFor()
    await checkScreen(vet)
    await button(vet, 'Clinical notes').click()
    vet.once('dialog', dialog => dialog.accept())
    await button(vet, 'Complete care and print prescription').click()
    await vet.locator('article.prescription-print').waitFor()
    await checkScreen(vet)
    const text = await vet.locator('article').innerText()
    assert.match(text, /Follow up next week/)
    assert.match(text, /DEMO-01/)
    assert.doesNotMatch(text, /Internal observation|Medication directions/)
    await link(vet, 'Back to consultation').click()
    await field(vet, 'Reason').fill('Clarification')
    await vet.getByRole('textbox', { name: 'Amendment note' }).fill('Private correction')
    await button(vet, 'Record amendment').click()
    await vet.getByText('Attributed amendment recorded.').waitFor()
    await link(vet, 'Medical report').click()
    await vet.locator('.tiptap').filter({ hasText: 'Internal observation' }).waitFor()
    await checkScreen(vet)

    t.diagnostic('Reception: review finalized care and settle the linked account')
    await staff.goto(consultation)
    await staff.getByText('Read-only clinical record').waitFor()
    assert.equal(await staff.locator('[contenteditable=true]').count(), 0)
    await button(staff, 'Charges').click()
    await link(staff, 'Open account in checkout').click()
    assert.equal(await staff.locator('.price-override-form').count(), 0)
    staff.once('dialog', dialog => dialog.accept())
    await button(staff, 'Fulfill current products').click()
    await staff.getByText('Fulfillment recorded.').waitFor()
    await button(staff, 'Open account').click()
    await field(staff, 'Amount').fill('40')
    await field(staff, 'Cash received').fill('50')
    await staff.locator('.cash-change').filter({ hasText: '10.00' }).waitFor()
    await button(staff, 'Record payment').click()
    await staff.locator('.payment-row').first().waitFor()
    await staff.getByRole('button', { name: /Exact cash/ }).click()
    assert.equal(await field(staff, 'Amount').inputValue(), '60.00')
    await button(staff, 'Record payment').click()
    await staff.getByText('Account paid and fulfilled.').waitFor()
    const popup = staff.waitForEvent('popup')
    await button(staff, 'Print receipt').click()
    const receipt = await popup
    await receipt.getByText('Exam fee').waitFor()
    assert.match(await receipt.locator('body').innerText(), /Balance due: .*0\.00/)
    await receipt.close()
    await checkScreen(staff)
    await staff.goto('/patients')
    await staff.locator('.patient-row').click()
    await staff.locator('.patient-summary').waitFor()
    const record = staff.url()
    await vet.goto(record)
    await button(vet, 'Start consultation').click()
    await button(vet, 'Medication').click()
    await field(vet, 'Medication').fill('Demo item')
    await field(vet, 'Dosage directions').fill('Example directions')
    vet.once('dialog', dialog => dialog.accept())
    await button(vet, 'Complete care and print prescription').click()
    await vet.locator('article.prescription-print').filter({ hasText: 'Example directions' }).waitFor()
    await vet.goto('/checkout')
    await vet.getByText('There are no pending accounts.').waitFor()
    await vet.goto(`${record}/health-certificate`)
    await vet.getByRole('checkbox').check()
    await button(vet, 'Print certificate').last().waitFor()
    await field(vet, 'Destination').fill('Test destination')
    await button(vet, 'Print draft').waitFor()
    assert.equal(await button(vet, 'Print certificate').count(), 0)
    assert.equal(await button(staff, 'Start consultation').count(), 0)
    await checkScreen(staff)
    await button(staff, 'Files').click()
    await button(staff, 'Health certificate').click()
    assert.equal(await staff.locator('.certificate-products input').first().inputValue(), 'Sample entry')
    assert.equal(await staff.getByRole('checkbox').count(), 0)
    await checkScreen(staff)
    for (const form of ['hospitalization', 'surgical-consent', 'grooming', 'euthanasia', 'boarding-contract', 'discharge']) {
      await staff.goto(`${record}/forms/${form}`)
      await button(staff, 'Print draft').waitFor()
      await checkScreen(staff)
    }
    await staff.goto('/guardians/new')
    await field(staff, 'Full name').fill('Second Guardian')
    await field(staff, 'Phone').fill('5550123')
    await button(staff, 'Register guardian').click()
    await button(staff, 'Remove guardian Second Guardian').waitFor()
    assert.equal(await staff.locator('.selected-guardian').count(), 1)
    await admin.goto(record)
    await admin.locator('.patient-summary').waitFor()
    assert.equal(await button(admin, 'Start consultation').count(), 0)
    await admin.goto('/inventory')
    await admin.locator('.stock-count strong').filter({ hasText: /^3$/ }).waitFor()
    await vet.goto('/clinic-admin')
    await vet.locator('.daily-desk').waitFor()
    for (const path of ['/guardians', '/consultations', '/documents', '/inventory', '/catalog', '/point-of-sale']) {
      await staff.goto(path)
      await checkScreen(staff)
      assert.equal(await button(staff, 'Create product').count(), 0)
      assert.equal(await button(staff, 'Record received stock').count(), 0)
    }
    await owner.goto('/platform')
    await field(owner, 'Suspension reason').fill('Demo suspension')
    await button(owner, 'Suspend clinic access').click()
    await button(owner, 'Restore clinic access').click()
    await button(owner, 'Suspend clinic access').waitFor()
    assert.deepEqual(failures, [])
  } catch (error) {
    for (const page of pages) {
      t.diagnostic(`${new URL(page.url()).pathname}: ${(await page.locator('body').innerText()).slice(-280)}`)
    }
    t.diagnostic(failures.join(', '))
    throw error
  }
})
