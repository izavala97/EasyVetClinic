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
  const api = spawn('dotnet', [join('bin', process.env.EASYVET_CONFIGURATION || 'Debug', 'net10.0', 'WebAPI.dll')], {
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
      WhatsApp__Mode: 'Simulated',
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
  await button(recipient, 'Request access').click()
  await recipient.getByRole('status').waitFor()
  assert.match(await recipient.locator('code').first().textContent(), new RegExp(id))
  await button(sender, 'Refresh invitations').click()
  const request = sender.locator('.admin-member').filter({ hasText: `${id}@example.test` })
  await request.getByText('Applicant account ID:', { exact: false }).waitFor()
  for (const page of [sender, recipient]) {
    const viewport = page.viewportSize()
    await page.setViewportSize({ width: 375, height: 812 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'Invitation screen must fit a phone')
    if (viewport) await page.setViewportSize(viewport)
  }
  await request.getByLabel('I verified this account ID with the intended person through a trusted channel.').check()
  await button(request, 'Approve access').click()
  await request.getByText('Accepted', { exact: false }).waitFor()
  await button(recipient, 'Check approval').click()
  await recipient.locator('.daily-desk').waitFor()
}

async function checkDashboardThemes(page) {
  await page.locator('.appointments').waitFor()
  const results = await page.evaluate(async () => {
    const { applyTheme, themes } = await import('/src/themes.ts')
    const original = document.documentElement.dataset.clinicTheme
    const style = selector => getComputedStyle(document.querySelector(selector))
    const bounds = selector => document.querySelector(selector).getBoundingClientRect()
    const rgb = hex => `rgb(${hex.slice(1).match(/../g).map(pair => parseInt(pair, 16)).join(', ')})`
    try {
      return Object.entries(themes).map(([theme, { primary, accent }]) => {
        applyTheme(theme)
        return {
          theme,
          hero: style('.daily-desk').backgroundImage.includes(rgb(primary)),
          heading: style('.daily-desk h1').color === 'rgb(255, 255, 255)',
          links: ['.metrics a', '.appointments a'].every(selector => style(selector).color === rgb(accent)),
          navigation: style('nav a.active').backgroundColor === rgb(primary),
          icons: ['.metrics article', '.sidebar-footer .icon-button'].every(selector => style(selector).color === rgb(accent)),
          cards: style('.metrics article').backgroundColor === style('.appointments').backgroundColor,
          spacing: bounds('.appointments').top - bounds('.content-grid').bottom >= 15,
        }
      })
    } finally { applyTheme(original) }
  })
  for (const { theme, ...checks } of results) {
    for (const [component, passed] of Object.entries(checks)) assert.ok(passed, `${theme}: ${component}`)
  }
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
  const signIn = await browser.newPage({ baseURL })
  try {
    let releaseRequest
    const pending = new Promise(resolve => { releaseRequest = resolve })
    const holdAccount = async route => { await pending; await route.fulfill({ status: 401 }) }
    await signIn.route('**/api/me', holdAccount)
    await signIn.goto('/')
    await signIn.getByRole('status').getByRole('heading', { name: 'Verifying your clinic account...' }).waitFor()
    for (const viewport of [{ width: 1280, height: 900 }, { width: 375, height: 812 }]) {
      await signIn.setViewportSize(viewport)
      const bounds = await signIn.locator('.authentication-loading').boundingBox()
      assert.ok(bounds)
      assert.ok(Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2) <= 1, 'Loading panel must be horizontally centered')
      assert.ok(Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2) <= 1, 'Loading panel must be vertically centered')
    }
    await signIn.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await signIn.locator('.authentication-loader').evaluate(element => getComputedStyle(element, '::before').animationName), 'none')
    await signIn.emulateMedia({ reducedMotion: 'no-preference' })
    releaseRequest()
    await button(signIn, 'Sign in').waitFor()
    await signIn.unroute('**/api/me', holdAccount)
    const optimized = await signIn.evaluate(async () => {
      const { encodeProfilePhoto } = await import('/src/profilePhoto.ts')
      const source = document.createElement('canvas')
      source.width = 1800; source.height = 1400
      const context = source.getContext('2d')
      const pixels = context.createImageData(source.width, source.height)
      let seed = 12345
      for (let i = 0; i < pixels.data.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
          pixels.data[i + c] = seed >>> 24
        }
        pixels.data[i + 3] = 255
      }
      context.putImageData(pixels, 0, 0)
      const image = new Image()
      image.src = source.toDataURL()
      await image.decode()
      const file = await encodeProfilePhoto(image, 50, 50, 1)
      const bitmap = await createImageBitmap(file)
      const result = { size: file.size, type: file.type, width: bitmap.width, height: bitmap.height }
      bitmap.close()
      source.width = 200; source.height = 100
      context.fillStyle = 'red'; context.fillRect(0, 0, 100, 100)
      context.fillStyle = 'blue'; context.fillRect(100, 0, 100, 100)
      image.src = source.toDataURL()
      await image.decode()
      const cropped = await createImageBitmap(await encodeProfilePhoto(image, 100, 50, 1))
      source.width = source.height = 1
      context.drawImage(cropped, 0, 0, 1, 1)
      const color = [...context.getImageData(0, 0, 1, 1).data]
      cropped.close()
      return { ...result, color }
    })
    assert.ok(optimized.size <= 250 * 1024 && optimized.size > 0, 'Noisy profile photos must meet the byte limit')
    assert.equal(optimized.type, 'image/jpeg')
    assert.ok(optimized.width <= 1024 && optimized.width === optimized.height, 'Profile photos must meet the dimension limit')
    assert.ok(optimized.color[2] > 240 && optimized.color[0] < 15, 'Cropping must preserve the selected region')
    await signIn.route('**/api/me', route => route.fulfill({ status: 401 }))
    for (const viewport of [{ width: 1280, height: 900 }, { width: 375, height: 812 }]) {
      await signIn.setViewportSize(viewport)
      await signIn.goto('/')
      await button(signIn, 'Sign in').waitFor()
      const bounds = await signIn.locator('.authentication-panel').boundingBox()
      assert.ok(bounds)
      assert.ok(Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2) <= 1, 'Sign-in panel must be horizontally centered')
      assert.ok(Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2) <= 1, 'Sign-in panel must be vertically centered')
      assert.ok(await signIn.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'Sign-in screen must fit the viewport')
    }
  } finally { await signIn.close() }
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
    await owner.goto('/clinic-profile')
    await button(owner, 'Save clinic').waitFor()
    assert.equal(await owner.getByRole('heading', { name: 'Clinician credentials' }).count(), 0)
    await owner.goto('/')
    await checkDashboardThemes(owner)
    await owner.setViewportSize({ width: 1180, height: 820 })
    const footer = owner.locator('.sidebar-footer')
    const footerBounds = await footer.boundingBox()
    assert.ok(footerBounds && footerBounds.y >= 0 && footerBounds.y + footerBounds.height <= 820, 'Sign out must stay visible on a tablet')
    await owner.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const scrolledFooter = await footer.boundingBox()
    assert.ok(scrolledFooter && scrolledFooter.y >= 0 && scrolledFooter.y + scrolledFooter.height <= 820, 'Sign out must remain visible while scrolling')
    await owner.setViewportSize({ width: 820, height: 820 })
    await button(owner, 'Menu').click()
    const menuFooter = await footer.boundingBox()
    assert.ok(menuFooter && menuFooter.y >= 0 && menuFooter.y + menuFooter.height <= 820, 'Expanded tablet menu must show sign out')
    await button(owner, 'Menu').click()
    await owner.setViewportSize({ width: 1280, height: 900 })

    t.diagnostic('Clinic administration: staff, branding, credentials, catalog and inventory')
    await admin.goto('/clinic-admin')
    await invite(admin, vet, 'vet', 'Veterinarian')
    await owner.goto('/clinic-profile')
    await button(owner, 'Clinician credentials').click()
    await button(owner, 'Save credentials').waitFor()
    assert.equal(await owner.locator('.clinician-credentials form').count(), 1)
    await invite(admin, staff, 'staff', 'Staff')
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await admin.setViewportSize(viewport)
      const members = admin.locator('.team-member')
      const veterinarian = members.filter({ has: admin.locator('.team-member-name', { hasText: /^vet$/ }) })
      assert.equal(await members.count(), 3)
      assert.equal(await veterinarian.locator('select').inputValue(), 'Veterinarian')
      assert.ok(await veterinarian.getByLabel('Active').isChecked())
      assert.ok(await veterinarian.getByRole('button', { name: 'Save access' }).isVisible())
      assert.ok(await admin.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'Team list must fit the viewport')
      if (viewport.width === 1280) {
        const rolePositions = await members.locator('select').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().x))
        assert.ok(rolePositions.every(position => Math.abs(position - rolePositions[0]) < 1), 'Team role controls must align')
      }
    }
    await admin.setViewportSize({ width: 820, height: 900 })
    await field(admin, 'Email').fill('unused@example.test')
    await button(admin, 'Create invitation link').click()
    await field(admin, 'Invitation link').waitFor()
    await admin.locator('.admin-member').filter({ hasText: 'unused@example.test' }).getByRole('button').click()
    await admin.getByText(/Revoked/).waitFor()
    assert.equal(await field(admin, 'Invitation link').count(), 0)
    await checkScreen(admin)
    await admin.goto('/clinic-profile')
    const zone = admin.locator('select[name=timeZoneId]')
    assert.equal(await admin.title(), 'EasyVetClinic')
    assert.equal(await field(admin, 'Default country for new guardians').inputValue(), 'MX')
    await field(admin, 'Default country for new guardians').selectOption('CA')
    await field(admin, 'Neighborhood').fill('Central')
    await field(admin, 'Postal code').fill('83000')
    await field(admin, 'State or province').fill('Sonora')
    await zone.selectOption('America/Hermosillo')
    assert.ok(await zone.locator('option').count() > 300)
    await field(admin, 'Description or legal business name (optional)').fill('Veterinary Teaching Hospital')
    await button(admin, 'Branding').click()
    await admin.locator('#clinic-logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png',
      buffer: await admin.getByRole('heading', { name: 'Clinic details' }).screenshot() })
    await button(admin, 'Replace logo').waitFor()
    await field(admin, 'Ocean blue').check()
    await button(admin, 'Save clinic').click()
    await admin.locator('html[data-clinic-theme=ocean]').waitFor({ state: 'attached' })
    await admin.reload()
    assert.equal(await field(admin, 'Description or legal business name (optional)').inputValue(), 'Veterinary Teaching Hospital')
    assert.equal(await zone.inputValue(), 'America/Hermosillo')
    assert.equal(await field(admin, 'Default country for new guardians').inputValue(), 'CA')
    assert.equal(await field(admin, 'Neighborhood').inputValue(), 'Central')
    await admin.setViewportSize({ width: 390, height: 844 })
    await checkScreen(admin)
    assert.equal(await zone.evaluate(element => getComputedStyle(element).color),
      await admin.locator('.clinic-profile-form input[name=name]').evaluate(element => getComputedStyle(element).color))
    await admin.setViewportSize({ width: 820, height: 900 })
    await button(admin, 'Branding').click()
    await admin.locator('.clinic-logo img[src^="blob:"]').waitFor()
    await button(admin, 'Clinician credentials').click()
    await field(admin, 'Full name').fill('Alex Demo Smith')
    await field(admin, 'Professional phone').fill('5550198')
    await field(admin, 'Professional license').fill('DEMO-01')
    await Promise.all([admin.waitForResponse(response => response.url().endsWith('/credentials') && response.ok()),
      button(admin, 'Save credentials').click()])
    await button(admin, 'Document templates').click()
    const clauses = admin.getByRole('textbox', { name: 'Approved clinic clauses' })
    const clauseTools = admin.getByRole('group', { name: 'Approved clinic clauses' })
    await clauses.fill('Clinic-approved anesthesia clauses.')
    await clauses.press('ControlOrMeta+A')
    await button(clauseTools, 'Bold').click()
    await clauses.press('ArrowRight')
    await clauses.press('Enter')
    await button(clauseTools, 'Numbered list').click()
    await clauses.pressSequentially('Review risks')
    await button(admin, 'Save approved clauses').click()
    await admin.getByText('Approved clauses saved.').waitFor()
    await button(admin, 'WhatsApp Business').click()
    await field(admin, 'Meta phone number ID').fill('10001')
    await field(admin, 'Prescription template name').fill('clinic_prescription')
    await field(admin, 'Appointment confirmation template name').fill('clinic_appointment_confirmation')
    await field(admin, 'Appointment reminder template name').fill('clinic_appointment_reminder')
    await field(admin, 'Enable WhatsApp sending').check()
    await field(admin, 'Send a notification when an appointment is scheduled').check()
    await field(admin, 'Send a reminder 30 minutes before an appointment').check()
    await button(admin, 'Save WhatsApp settings').click()
    await admin.getByText('WhatsApp settings saved.').waitFor()
    await vet.goto('/')
    await button(vet, 'Menu').click()
    await link(vet, 'Edit your professional profile').click()
    await vet.getByRole('heading', { name: 'My professional profile' }).waitFor()
    assert.equal(await field(vet, 'Professional license').inputValue(), 'DEMO-01')
    await field(vet, 'Full name').fill('Alex Demo Smith')
    await field(vet, 'Professional phone').fill('5550199')
    await field(vet, 'Professional license').fill('DEMO-02')
    await button(vet, 'Save credentials').click()
    await vet.getByRole('status').getByText('Settings saved. Existing clinical records keep their credential snapshots.').waitFor()
    await vet.reload()
    assert.equal(await field(vet, 'Professional phone').inputValue(), '5550199')
    assert.equal(await field(vet, 'Professional license').inputValue(), 'DEMO-02')
    await vet.setViewportSize({ width: 390, height: 844 })
    await checkScreen(vet)
    await vet.setViewportSize({ width: 950, height: 900 })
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
    await field(staff, 'Phone country code').waitFor()
    await staff.waitForFunction(() => document.querySelector('.intake-contact-form select')?.value === 'CA')
    assert.equal(await field(staff, 'Phone country code').inputValue(), 'CA')
    assert.equal(await field(staff, 'Address country').inputValue(), 'CA')
    await field(staff, 'Phone country code').selectOption('MX')
    await field(staff, 'Address country').selectOption('MX')
    await field(staff, 'Neighborhood').fill('Centro')
    await field(staff, 'Postal code').fill('83000')
    await field(staff, 'State or province').fill('Sonora')
    await field(staff, 'Full name').fill('Test Guardian')
    await field(staff, 'Phone').fill('5550100')
    await staff.getByLabel('Choose from gallery').setInputFiles({
      name: 'comet.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
    })
    const crop = staff.getByRole('dialog', { name: 'Crop profile photo' })
    await crop.getByLabel('Zoom', { exact: true }).fill('1.5')
    await button(crop, 'Use cropped photo').click()
    await staff.locator('.registration-photo-preview img').waitFor()
    await staff.route('**/api/patients/*/portrait', route => route.fulfill({ status: 503 }), { times: 1 })
    await checkScreen(staff)
    await button(staff, 'Register patient').click()
    await staff.getByText('The patient was registered, but the photo was not saved. Retry or continue without the photo.').waitFor()
    await button(staff, 'Retry photo upload').click()
    const patient = staff.locator('.appointment-form select').first()
    await patient.locator('option:checked').filter({ hasText: 'Comet' }).waitFor({ state: 'attached' })
    const patientId = await patient.inputValue()
    const registered = await staff.evaluate(async id => {
      const patients = await (await fetch('/api/patients?query=Comet')).json()
      return { matches: patients.length, patient: await (await fetch(`/api/patients/${id}`)).json() }
    }, patientId)
    assert.equal(registered.matches, 1, 'Photo retry must not create another patient')
    assert.equal(registered.patient.guardians[0].phoneCountry, 'MX')
    assert.equal(registered.patient.guardians[0].phoneCountryConfirmed, true)
    assert.equal(registered.patient.guardians[0].addressNeighborhood, 'Centro')
    assert.equal(registered.patient.guardians[0].addressPostalCode, '83000')
    assert.equal(registered.patient.guardians[0].addressState, 'Sonora')
    assert.match(registered.patient.photoUrl, new RegExp(`/api/patients/${patientId}/files/`))
    const preference = await staff.evaluate(async guardianId => {
      const response = await fetch(`/api/guardians/${guardianId}/whatsapp`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '+525555010000', allowed: true, evidence: 'Written test permission', expectedVersion: 0 }) })
      return response.status
    }, registered.patient.guardianId)
    assert.equal(preference, 200)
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
    const guardianCall = vet.getByRole('link', { name: 'Guardian: Test Guardian · +52 5550100', exact: true })
    assert.equal(await guardianCall.getAttribute('href'), 'tel:+525550100')
    await button(vet, 'Care').click()
    await field(vet, 'Weight').fill('8.5')
    await button(vet, 'Record weight').click()
    await vet.getByText('8.5 kg', { exact: true }).first().waitFor()
    await field(vet, 'Vaccine name').fill('Sample entry')
    await field(vet, 'Brand (optional)').fill('Example brand')
    await field(vet, 'Administered on').fill('2023-08-31')
    await button(vet, '6 months').click()
    const due = field(vet, 'Next due')
    assert.equal(await due.inputValue(), '2024-02-29')
    await field(vet, 'Administered on').fill('2024-02-29')
    assert.equal(await due.inputValue(), '2024-08-29')
    await button(vet, '1 year').click()
    assert.equal(await due.inputValue(), '2025-02-28')
    await due.fill('2025-03-04')
    assert.equal(await button(vet, '1 year').getAttribute('aria-pressed'), 'false')
    await button(vet, 'Record vaccination').click()
    await vet.getByText(/Sample entry \(Example brand\).*Mar 4, 2025/).waitFor()
    assert.equal(await due.inputValue(), '')
    await button(vet, 'Files').click()
    const originalPhotos = await vet.evaluate(async id => (await fetch(`/api/patients/${id}/files`)).json(), patientId)
    const originalPortrait = originalPhotos.find(file => file.contentType.startsWith('image/'))
    assert.ok(originalPortrait)
    const readOriginalPhoto = () => vet.evaluate(async ({ id, fileId }) => {
      const response = await fetch(`/api/patients/${id}/files/${fileId}`)
      if (!response.ok) throw new Error(`Original photo download failed: ${response.status}`)
      return Array.from(new Uint8Array(await response.arrayBuffer()))
    }, { id: patientId, fileId: originalPortrait.id })
    const originalBytes = await readOriginalPhoto()
    await vet.locator('button.attachment-row').filter({ hasText: originalPortrait.fileName }).click()
    await button(vet, 'Use as profile photo').click()
    const portraitEditor = vet.getByRole('dialog', { name: 'Crop profile photo' })
    await button(portraitEditor, 'Use cropped photo').click()
    await portraitEditor.waitFor({ state: 'hidden' })
    const updatedPhotos = await vet.evaluate(async id => {
      const files = await (await fetch(`/api/patients/${id}/files`)).json()
      const patient = await (await fetch(`/api/patients/${id}`)).json()
      return { files, portrait: patient.photoUrl }
    }, patientId)
    assert.equal(updatedPhotos.files.length, originalPhotos.length + 1, 'Cropping an attachment must create a separate profile copy')
    assert.ok(updatedPhotos.files.some(file => file.id === originalPortrait.id && file.size === originalPortrait.size), 'The original attachment must be preserved')
    assert.deepEqual(await readOriginalPhoto(), originalBytes, 'Cropping must not modify the original photo bytes')
    const newPortrait = updatedPhotos.files.find(file => updatedPhotos.portrait.endsWith(`/${file.id}`))
    assert.ok(newPortrait && newPortrait.size <= 250 * 1024 && newPortrait.contentType === 'image/jpeg')
    const attachment = field(vet, 'Add file')
    assert.deepEqual((await attachment.getAttribute('accept')).split(',').sort(), ['application/pdf', 'image/jpeg', 'image/png'])
    await attachment.setInputFiles({ name: 'study.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') })
    await button(vet, 'Save file').click()
    await vet.getByText('Saved in patient files: study.pdf').waitFor()
    await button(vet, 'Clinical notes').click()
    await vet.getByRole('textbox', { name: 'Clinical notes' }).fill('Internal observation')
    await button(vet.getByRole('group', { name: 'Clinical notes', exact: true }), 'Insert photo').click()
    const picker = vet.getByRole('dialog')
    const upload = picker.locator('input[type=file]:not([capture])')
    await picker.getByRole('button', { name: /Photo \d{4}-\d{2}-\d{2}/ }).first().waitFor()
    await upload.setInputFiles({ name: 'observation.png', mimeType: 'image/png',
      buffer: await picker.getByRole('heading').screenshot() })
    await button(picker, 'Save and insert photo').click()
    await picker.waitFor({ state: 'hidden' })
    await button(vet.getByRole('group', { name: 'Clinical notes', exact: true }), 'Link file').click()
    await picker.getByRole('button', { name: /study\.pdf/ }).click()
    const [editorDownload] = await Promise.all([
      vet.waitForEvent('download'),
      vet.getByRole('link', { name: 'study.pdf' }).click(),
    ])
    assert.equal(editorDownload.suggestedFilename(), 'study.pdf')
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
    await vet.locator('article header img[src^="blob:"]').waitFor()
    await button(vet, 'Send by WhatsApp to all guardians').click()
    const whatsapp = vet.getByRole('dialog', { name: 'Send prescription by WhatsApp' })
    await whatsapp.getByText('Test Guardian', { exact: true }).waitFor()
    await vet.setViewportSize({ width: 390, height: 900 })
    await checkScreen(vet)
    const recipientBounds = await whatsapp.boundingBox()
    assert.ok(recipientBounds && recipientBounds.x >= 0 && recipientBounds.x + recipientBounds.width <= 391, 'Recipient review must fit a phone')
    await vet.setViewportSize({ width: 950, height: 900 })
    await button(whatsapp, 'Confirm PDF delivery').click()
    await whatsapp.getByRole('status', { name: 'Prescription delivery status' }).waitFor()
    assert.equal(await whatsapp.getByRole('alert').count(), 0)
    const pdfFiles = await vet.evaluate(async id => (await (await fetch(`/api/patients/${id}/files`)).json())
      .filter(file => file.fileName.startsWith('prescription-')), patientId)
    assert.equal(pdfFiles.length, 1)
    assert.ok(pdfFiles[0].size > 1000 && pdfFiles[0].contentType === 'application/pdf')
    await Promise.all([vet.waitForResponse(response => response.url().endsWith('/whatsapp-prescription') && response.ok()),
      button(whatsapp, 'Confirm PDF delivery').click()])
    await button(whatsapp, 'Close').click()
    await checkScreen(vet)
    await vet.setViewportSize({ width: 390, height: 900 })
    await checkScreen(vet)
    await vet.setViewportSize({ width: 950, height: 900 })
    await vet.emulateMedia({ media: 'print' })
    const text = await vet.locator('article').innerText()
    assert.equal(await vet.locator('article .print-toolbar').isVisible(), false)
    await vet.emulateMedia({ media: 'screen' })
    assert.match(text, /Follow up next week/)
    assert.match(text, /Veterinary Teaching Hospital/)
    assert.match(text, /Alex Demo Smith/)
    assert.match(text, /Professional license: DEMO-02/)
    assert.match(text, /Professional phone: 5550199/)
    assert.match(text, /Test Guardian/)
    assert.match(text, /Phone: \+52 5550100/)
    assert.match(text, /Comet/)
    assert.match(text, /Latest weight: 8.5 kg/)
    assert.doesNotMatch(text, /Internal observation|Medication directions|study\.pdf/)
    await link(vet, 'Back to consultation').click()
    await vet.getByText('Last saved:', { exact: false }).waitFor()
    assert.doesNotMatch(await vet.getByText('Last saved:', { exact: false }).innerText(), /Not recorded/)
    await button(vet, 'Edit clinical record').click()
    await vet.getByRole('textbox', { name: 'Diagnosis' }).fill('Corrected diagnosis')
    await vet.getByRole('textbox', { name: 'Home care and follow-up' }).fill('Corrected instructions')
    await button(vet, 'Save changes').click()
    await vet.getByText('All clinical changes saved.').waitFor()
    await link(vet, 'Print prescription').first().click()
    await vet.locator('article.prescription-print').getByText('Corrected instructions').waitFor()
    await link(vet, 'Back to consultation').click()
    await admin.goto(consultation)
    await button(admin, 'Edit clinical record').click()
    await admin.getByRole('textbox', { name: 'Home care and follow-up' }).fill('')
    await button(admin, 'Save changes').click()
    await admin.getByText('This consultation has no medication or home care instructions.').waitFor()
    await button(admin, 'Edit clinical record').click()
    await admin.getByRole('textbox', { name: 'Home care and follow-up' }).fill('Instructions restored by administrator')
    await button(admin, 'Save changes').click()
    await link(admin, 'Print prescription').first().click()
    await admin.locator('article.prescription-print').getByText('Instructions restored by administrator').waitFor()
    await link(vet, 'Medical report').click()
    await vet.locator('.tiptap').filter({ hasText: 'Internal observation' }).waitFor()
    await vet.locator('article header').getByText('Veterinary Teaching Hospital').waitFor()
    await checkScreen(vet)

    t.diagnostic('Reception: review finalized care and settle the linked account')
    await staff.goto(consultation)
    await staff.getByText('Read-only clinical record').waitFor()
    assert.equal(await button(staff, 'Edit clinical record').count(), 0)
    const [download] = await Promise.all([
      staff.waitForEvent('download'),
      staff.getByRole('link', { name: 'study.pdf' }).click(),
    ])
    assert.equal(download.suggestedFilename(), 'study.pdf')
    assert.equal(await download.failure(), null)
    assert.equal(await staff.locator('[contenteditable=true]').count(), 0)
    await button(staff, 'Charges').click()
    await link(staff, 'Open account in checkout').click()
    assert.equal(await staff.locator('.price-override-form').count(), 0)
    assert.equal(await button(staff, 'Discard account').count(), 0)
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
    await staff.locator('.patient-directory').waitFor()
    assert.equal(await staff.locator('.sidebar .account-details').count(), 0)
    const directoryGap = await staff.evaluate(() => document.querySelector('.patient-directory').getBoundingClientRect().top
      - document.querySelector('.page-header').getBoundingClientRect().bottom)
    assert.ok(directoryGap >= 16)
    await staff.locator('.patient-row').click()
    await staff.locator('.patient-summary').waitFor()
    const record = staff.url()
    await vet.goto(record)
    await button(vet, 'Edit patient').click()
    await field(vet, 'Allergies').fill('Pollen; Milk')
    await button(vet, 'Save patient').click()
    await vet.locator('.patient-summary strong').filter({ hasText: 'Pollen, Milk' }).waitFor()
    await staff.evaluate(() => window.dispatchEvent(new Event('focus')))
    await staff.locator('.patient-summary strong').filter({ hasText: 'Pollen, Milk' }).waitFor()
    await staff.locator('.record-details dd').filter({ hasText: 'Pollen, Milk' }).waitFor()
    const start = button(vet, 'Start consultation')
    const clinician = vet.locator('.clinician-start select')
    await clinician.locator('option:checked[value=vet]').waitFor({ state: 'attached' })
    const background = locator => locator.evaluate(element => getComputedStyle(element).backgroundColor)
    const selected = await background(vet.locator('.record-tabs button[aria-pressed=true]'))
    const inactive = await background(vet.locator('.record-tabs button[aria-pressed=false]').first())
    const enabled = await background(start)
    await clinician.selectOption('')
    assert.ok(await start.isDisabled())
    const disabled = await background(start)
    assert.equal(new Set([enabled, disabled, selected, inactive]).size, 4)
    await start.hover()
    assert.equal(await background(start), disabled)
    await clinician.selectOption('vet')
    await start.hover()
    assert.notEqual(await background(start), enabled)
    await start.click()
    await vet.locator('.patient-summary strong').filter({ hasText: 'Pollen, Milk' }).waitFor()
    await button(vet, 'Medication').click()
    await field(vet, 'Medication').fill('Demo item')
    await field(vet, 'Dosage directions').fill('Example directions')
    vet.once('dialog', dialog => dialog.accept())
    await button(vet, 'Complete care and print prescription').click()
    await vet.locator('article.prescription-print').filter({ hasText: 'Example directions' }).waitFor()
    await vet.goto('/checkout')
    await vet.getByText('There are no pending accounts.').waitFor()
    await button(vet, 'Create account').click()
    await vet.locator('.checkout-detail .account-status').filter({ hasText: 'Draft' }).waitFor()
    await field(vet, 'Required reason').fill('Duplicate walk-in account')
    vet.once('dialog', dialog => dialog.dismiss())
    await button(vet, 'Discard account').click()
    assert.equal(await vet.locator('.checkout-detail .account-status').innerText(), 'Draft')
    await vet.setViewportSize({ width: 390, height: 900 })
    await checkScreen(vet)
    vet.once('dialog', dialog => dialog.accept())
    await button(vet, 'Discard account').click()
    await vet.locator('.checkout-detail .account-status').filter({ hasText: 'Voided' }).waitFor()
    await vet.getByText('Account discarded. Duplicate walk-in account', { exact: true }).waitFor()
    await vet.getByText('There are no pending accounts.').waitFor()
    assert.equal(await button(vet, 'Discard account').count(), 0)
    await vet.reload()
    await vet.getByRole('button', { name: /Checkout history/ }).click()
    await vet.locator('.account-list-item').filter({ hasText: 'Voided' }).click()
    await vet.getByText('Account discarded. Duplicate walk-in account', { exact: true }).waitFor()
    await vet.setViewportSize({ width: 950, height: 900 })
    await vet.goto(`${record}/health-certificate`)
    await vet.locator('article header img[src^="blob:"]').waitFor()
    await vet.getByRole('checkbox').check()
    await button(vet, 'Print certificate').last().waitFor()
    await field(vet, 'Destination').fill('Test destination')
    await button(vet, 'Print draft').waitFor()
    assert.equal(await button(vet, 'Print certificate').count(), 0)
    assert.equal(await button(staff, 'Start consultation').count(), 0)
    await checkScreen(staff)
    await button(staff, 'Files').click()
    await button(staff, 'Health certificate').click()
    await staff.locator('article header').getByText('Veterinary Teaching Hospital').waitFor()
    assert.equal(await staff.locator('.certificate-products input').first().inputValue(), 'Sample entry (Example brand)')
    assert.equal(await staff.getByRole('checkbox').count(), 0)
    await checkScreen(staff)
    for (const form of ['hospitalization', 'surgical-consent', 'grooming', 'euthanasia', 'boarding-contract', 'discharge']) {
      await staff.goto(`${record}/forms/${form}`)
      await button(staff, 'Print draft').waitFor()
      await staff.locator('article header img[src^="blob:"]').waitFor()
      if (form === 'surgical-consent') {
        const approved = staff.getByRole('region', { name: 'Approved clinic clauses' })
        await approved.locator('strong').getByText('Clinic-approved anesthesia clauses.').waitFor()
        await approved.locator('ol li').getByText('Review risks').waitFor()
        assert.equal(await staff.getByLabel('Approved clinic clauses', { exact: true }).locator('textarea, [contenteditable=true]').count(), 0)
      }
      await checkScreen(staff)
    }
    let releaseClinic
    const clinicPending = new Promise(resolve => { releaseClinic = resolve })
    const holdClinic = async route => { await clinicPending; await route.fallback() }
    await staff.route('**/api/clinic', holdClinic)
    await staff.evaluate(() => {
      history.pushState(null, '', '/guardians/new')
      dispatchEvent(new PopStateEvent('popstate'))
    })
    await field(staff, 'Full name').fill('Second Guardian')
    await field(staff, 'Phone').fill('5550123')
    assert.equal(await button(staff, 'Register guardian').isDisabled(), true)
    releaseClinic()
    await staff.unroute('**/api/clinic', holdClinic)
    const [guardianResponse] = await Promise.all([
      staff.waitForResponse(response => response.url().endsWith('/api/guardians') && response.request().method() === 'POST'),
      button(staff, 'Register guardian').click(),
    ])
    assert.equal(guardianResponse.status(), 201, `${await guardianResponse.text()}\nRequest: ${guardianResponse.request().postData()}`)
    const secondGuardianRequest = guardianResponse.request().postDataJSON()
    assert.equal(secondGuardianRequest.phoneCountry, 'CA')
    assert.equal(secondGuardianRequest.addressCountry, 'CA')
    await button(staff, 'Remove guardian Second Guardian').waitFor()
    assert.equal(await staff.locator('.selected-guardian').count(), 1)
    await staff.goto('/guardians')
    await staff.getByRole('button', { name: /Second Guardian/ }).click()
    const longGuardianName = 'Alexandra Monserrat Licona de la Torre'
    await field(staff, 'Name').fill(longGuardianName)
    await button(staff, 'Save guardian').click()
    await staff.getByRole('status').getByText('Guardian updated.').waitFor()
    for (const viewport of [{ width: 1280, height: 900 }, { width: 768, height: 1024 }, { width: 375, height: 812 }]) {
      await staff.setViewportSize(viewport)
      const result = staff.getByRole('button', { name: new RegExp(longGuardianName) })
      assert.equal(await result.getAttribute('aria-pressed'), 'true')
      const nameWidth = await result.locator('strong').evaluate(element => element.getBoundingClientRect().width)
      assert.ok(nameWidth >= 190, `${viewport.width}px: guardian name has only ${nameWidth}px`)
      await checkScreen(staff)
    }
    await field(staff, 'Search contacts').fill('5550123')
    await staff.getByRole('button', { name: new RegExp(longGuardianName) }).waitFor()
    await field(staff, 'Search contacts').fill('No such guardian')
    await staff.getByText('No matching guardians.').waitFor()
    await admin.goto(record)
    await admin.locator('.patient-summary').waitFor()
    assert.equal(await button(admin, 'Start consultation').count(), 0)
    await button(admin, 'Files').click()
    await field(admin, 'Add file').setInputFiles({ name: 'admin-upload.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') })
    await button(admin, 'Save file').click()
    await admin.getByText('Saved in patient files: admin-upload.pdf').waitFor()
    assert.equal(await button(admin, 'Delete photo').count(), 0)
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
