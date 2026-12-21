import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import react from '@vitejs/plugin-react'

test('a returning session waits for redirect processing and retries clinic verification on the same route', { timeout: 30000 }, async t => {
  const modules = {
    'test-browser-msal': `
      export const InteractionStatus = { None: 'none', Startup: 'startup', HandleRedirect: 'handleRedirect' }
      export const BrowserCacheLocation = { LocalStorage: 'localStorage' }
      export class InteractionRequiredAuthError extends Error {}
      export class PublicClientApplication {
        constructor() { window.testClient = this; this.account = { homeAccountId: 'account' } }
        getActiveAccount() { return this.account }
        setActiveAccount(account) { this.account = account }
        async acquireTokenSilent() {
          window.tokenRequests++
          if (window.tokenExpired) throw new InteractionRequiredAuthError('interaction_required')
          return { accessToken: 'test-token' }
        }
        async acquireTokenRedirect() { window.redirects++ }
        async loginRedirect() { window.logins++ }
        async logoutRedirect() {}
      }
    `,
    'test-react-msal': `
      import React, { useEffect, useState } from 'react'
      export function MsalProvider({ children }) { return children }
      export function useMsal() {
        const [inProgress, setStatus] = useState(window.testStatus)
        useEffect(() => { window.setTestStatus = setStatus }, [])
        return { instance: window.testClient, accounts: [window.testClient.account], inProgress }
      }
    `,
    'test-auth-entry': `
      import React, { StrictMode } from 'react'
      import { createRoot } from 'react-dom/client'
      import { AuthenticationProvider } from '/src/AuthenticationProvider.tsx'
      import { useAuthentication } from '/src/auth.ts'
      import { BrowserRouter } from 'react-router-dom'
      import App from '/src/App.tsx'
      window.tokenRequests = 0; window.redirects = 0; window.logins = 0; window.testStatus = 'startup'; window.tokenExpired = false
      function Screen() {
        const auth = useAuthentication()
        return React.createElement('main', null,
          React.createElement('div', { id: 'state' }, auth.isLoading ? 'loading' : auth.currentUser ? 'signed-in' : auth.error || 'signed-out'),
          React.createElement('div', { id: 'error' }, auth.error),
          auth.currentUser && !auth.isLoading && React.createElement('input', { 'aria-label': 'Draft' }),
          React.createElement('button', { onClick: () => void auth.signIn() }, 'Retry verification'),
          React.createElement('button', { onClick: () => void auth.refreshCurrentUser() }, 'Refresh account'),
          React.createElement('button', { onClick: () => void auth.selectClinic('clinic-b') }, 'Switch clinic'),
          React.createElement(BrowserRouter, null, React.createElement(App)))
      }
      createRoot(document.getElementById('root')).render(React.createElement(StrictMode, null,
        React.createElement(AuthenticationProvider, null, React.createElement(Screen))))
    `,
  }
  const plugin = {
    name: 'auth-test-fixtures',
    enforce: 'pre',
    resolveId(id) {
      if (id === '@azure/msal-browser') return '\0test-browser-msal'
      if (id === '@azure/msal-react') return '\0test-react-msal'
      if (id === 'virtual:test-auth-entry') return '\0test-auth-entry'
    },
    load(id) { return modules[id.slice(1)] },
    transform(code, id) {
      if (/[\\/]src[\\/]AuthenticationProvider\.tsx$/.test(id))
        return code.replace('import.meta.env.DEV', 'false')
      if (/[\\/]src[\\/]auth\.ts$/.test(id))
        return code.replaceAll('import.meta.env.VITE_ENTRA_TENANT_ID', '"test-tenant"')
          .replaceAll('import.meta.env.VITE_ENTRA_CLIENT_ID', '"test-client"')
          .replaceAll('import.meta.env.VITE_ENTRA_AUTHORITY', '"https://identity.example.test"')
          .replaceAll('import.meta.env.VITE_ENTRA_API_SCOPE', '"test-scope"')
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url !== '/patients') return next()
        response.setHeader('Content-Type', 'text/html')
        response.end('<div id="root"></div><script type="module" src="/@id/__x00__test-auth-entry"></script>')
      })
    },
  }
  const server = await createServer({
    configFile: false, envDir: false, plugins: [plugin, react()],
    optimizeDeps: { exclude: ['@azure/msal-browser', '@azure/msal-react'] },
    server: { host: '127.0.0.1', port: 0, hmr: false },
    define: {
      'import.meta.env.VITE_API_BASE_URL': '""',
    },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: process.env.EASYVET_BROWSER || 'msedge' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => t.diagnostic(error.message))
  page.on('console', message => { if (message.type() === 'error') t.diagnostic(message.text()) })
  let verificationStatus = 503
  let requestedClinic
  await page.route('**/api/me', async route => {
    assert.equal(route.request().headers().authorization, 'Bearer test-token')
    requestedClinic = route.request().headers()['x-easyvet-clinic-id']
    if (verificationStatus === 403) return route.fulfill({ status: 403, contentType: 'application/json', body: '{invalid' })
    if (verificationStatus !== 200) return route.fulfill({ status: verificationStatus })
    return route.fulfill({ json: { objectId: 'test', displayName: 'Test', clinicId: 'clinic-a', clinicName: 'Clinic',
      role: 'Veterinarian', isPlatformOwner: false, isSuspended: false, clinics: [] } })
  })
  await page.goto(`${server.resolvedUrls.local[0]}patients`)
  await page.waitForFunction(() => window.setTestStatus)
  assert.equal(await page.locator('#state').textContent(), 'loading')
  assert.equal(await page.evaluate(() => window.tokenRequests), 0)
  await page.evaluate(() => window.setTestStatus('handleRedirect'))
  await page.waitForTimeout(100)
  assert.equal(await page.evaluate(() => window.tokenRequests), 0)
  await page.evaluate(() => { window.tokenExpired = true })
  await page.evaluate(() => window.setTestStatus('none'))
  await page.locator('#error').getByText('Your account could not be verified by the clinic service.').waitFor()
  assert.equal(await page.evaluate(() => window.redirects), 1)
  assert.equal(new URL(page.url()).pathname, '/patients')
  await page.reload()
  await page.waitForFunction(() => window.setTestStatus)
  assert.equal(await page.evaluate(() => window.tokenRequests), 0)
  await page.evaluate(() => window.setTestStatus('none'))
  await page.getByRole('heading', { name: 'Account verification unavailable' }).waitFor()
  assert.equal(await page.getByRole('heading', { name: 'Sign in to continue' }).count(), 0)
  verificationStatus = 200
  await page.getByRole('button', { name: 'Retry verification' }).click()
  await page.getByText('signed-in').waitFor()
  await page.route('**/api/example', route => route.fulfill({ status: 500 }))
  const requestError = await page.evaluate(async () => {
    const { getJson } = await import('/src/api.ts')
    try { await getJson('/api/example'); return null }
    catch (error) { return { status: error.status, message: error.message } }
  })
  assert.equal(requestError.status, 500)
  assert.equal(await page.locator('#state').textContent(), 'signed-in')
  await page.getByLabel('Draft').fill('Unsaved clinical notes')
  verificationStatus = 500
  await page.getByRole('button', { name: 'Refresh account' }).click()
  await page.locator('#error').getByText('Your account could not be verified by the clinic service.').waitFor()
  assert.equal(await page.locator('#state').textContent(), 'signed-in')
  assert.equal(await page.getByLabel('Draft').inputValue(), 'Unsaved clinical notes')
  assert.equal(await page.getByRole('heading', { name: 'Sign in to continue' }).count(), 0)
  await page.getByRole('button', { name: 'Switch clinic' }).click()
  await page.waitForFunction(() => window.testClient && document.querySelector('#state').textContent === 'signed-in')
  assert.equal(requestedClinic, 'clinic-b')
  verificationStatus = 200
  await page.getByRole('button', { name: 'Refresh account' }).click()
  await page.waitForFunction(() => document.querySelector('#error').textContent === '')
  assert.equal(requestedClinic, 'clinic-a', 'A failed clinic switch must restore the previous clinic')
  verificationStatus = 403
  await page.getByRole('button', { name: 'Refresh account' }).click()
  await page.getByRole('heading', { name: 'Account verification unavailable' }).waitFor()
  assert.notEqual(await page.locator('#state').textContent(), 'signed-in', 'Revoked access must not retain the workspace')
  verificationStatus = 200
  await page.getByRole('button', { name: 'Retry verification' }).click()
  await page.getByText('signed-in').waitFor()
  assert.equal(new URL(page.url()).pathname, '/patients')
  assert.equal(await page.evaluate(() => window.logins), 0)
  assert.equal(await page.evaluate(() => window.redirects), 0)
})
