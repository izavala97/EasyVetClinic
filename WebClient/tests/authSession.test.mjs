import test from 'node:test'
import assert from 'node:assert/strict'
import { InteractionRequiredAuthError } from '@azure/msal-browser'
import { createAccessTokenProvider } from '../src/authSession.ts'

test('concurrent expired-token requests start only one interactive redirect', async () => {
  const account = { homeAccountId: 'test-account' }
  const error = new InteractionRequiredAuthError('interaction_required')
  let release, redirects = 0
  const waiting = new Promise(resolve => { release = resolve })
  const instance = {
    acquireTokenSilent: async request => {
      assert.deepEqual(request, { account, scopes: ['test-scope'] })
      throw error
    },
    acquireTokenRedirect: async request => {
      assert.deepEqual(request, { account, scopes: ['test-scope'] })
      redirects++
      await waiting
    },
  }
  const token = createAccessTokenProvider(instance, account, 'test-scope')
  const results = Promise.allSettled([token(), token()])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(redirects, 1)
  release()
  for (const result of await results) {
    assert.equal(result.status, 'rejected')
    assert.equal(result.reason, error)
  }
})

test('token acquisition returns tokens and exposes non-interactive errors without redirecting', async () => {
  const failure = new Error('Token service unavailable')
  let redirects = 0
  const instance = {
    acquireTokenSilent: async () => ({ accessToken: 'test-token' }),
    acquireTokenRedirect: async () => { redirects++ },
  }
  const token = createAccessTokenProvider(instance, {}, 'test-scope')
  assert.equal(await token(), 'test-token')
  instance.acquireTokenSilent = async () => { throw failure }
  await assert.rejects(token(), error => error === failure)
  assert.equal(redirects, 0)
})

test('a failed redirect can be retried', async () => {
  let redirects = 0
  const instance = {
    acquireTokenSilent: async () => { throw new InteractionRequiredAuthError('interaction_required') },
    acquireTokenRedirect: async () => { redirects++; throw new Error('Redirect unavailable') },
  }
  const token = createAccessTokenProvider(instance, {}, 'test-scope')
  await assert.rejects(token(), /Redirect unavailable/)
  await assert.rejects(token(), /Redirect unavailable/)
  assert.equal(redirects, 2)
})
