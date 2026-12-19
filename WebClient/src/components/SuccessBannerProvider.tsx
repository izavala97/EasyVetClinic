import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { SuccessBannerContext } from '../successBanner'

export function SuccessBannerProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<{ message: string; id: number } | null>(null)
  const show = useCallback((message: string) => setNotice(current => ({ message, id: (current?.id ?? 0) + 1 })), [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  return <SuccessBannerContext.Provider value={show}>
    {children}
    {notice && <div className="success-banner" role="status" aria-live="polite"><span>{notice.message}</span></div>}
  </SuccessBannerContext.Provider>
}
