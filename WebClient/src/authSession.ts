import { InteractionRequiredAuthError, type AccountInfo, type IPublicClientApplication } from '@azure/msal-browser'

export function createAccessTokenProvider(instance: Pick<IPublicClientApplication, 'acquireTokenSilent' | 'acquireTokenRedirect'>,
  account: AccountInfo, scope: string) {
  let redirect: Promise<void> | null = null
  return async () => {
    try {
      const result = await instance.acquireTokenSilent({ account, scopes: [scope] })
      return result.accessToken
    } catch (error) {
      if (error instanceof InteractionRequiredAuthError) {
        if (!redirect) {
          redirect = instance.acquireTokenRedirect({ account, scopes: [scope] }).finally(() => { redirect = null })
        }
        await redirect
      }
      throw error
    }
  }
}
