import { createContext, useContext } from 'react'

export const SuccessBannerContext = createContext<((message: string) => void) | null>(null)

export function useSuccessBanner() {
  const show = useContext(SuccessBannerContext)
  if (!show) throw new Error('SuccessBannerProvider is required.')
  return show
}
