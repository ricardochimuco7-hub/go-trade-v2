import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { BrandMark } from '../components/brand-mark'
import { GoTradeAccessGate } from '../components/go-trade-auth'

import '../styles.css'
import '../redesign.css'
import '../premium.css'
import '../masculine.css'
import '../premium-refresh.css'

const siteName = 'Go Trade'
const siteDescription =
  'Go Trade V2: painel de negociação com a Deriv, análise do Volatility 100 e gestão de risco para contratos de Par ou Ímpar.'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: siteName },
      { name: 'description', content: siteDescription },
      { name: 'deriv-site-verification', content: '0aa5a533509f23b1ad340fe3afb3462bc079cfe1c90846442c59ec86a3fb05ba' },
      { property: 'og:title', content: siteName },
      { property: 'og:description', content: siteDescription },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary' },
      { name: 'referrer', content: 'no-referrer' },
      { name: 'theme-color', content: '#070707' },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    let active = true
    let wakeLock: { release: () => Promise<void>; addEventListener: (type: 'release', listener: () => void) => void } | null = null

    const keepScreenAwake = async () => {
      if (!active || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return
      try {
        const screen = navigator as Navigator & {
          wakeLock: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener: (type: 'release', listener: () => void) => void }> }
        }
        wakeLock = await screen.wakeLock.request('screen')
        wakeLock.addEventListener('release', () => {
          wakeLock = null
          if (active && document.visibilityState === 'visible') void keepScreenAwake()
        })
      } catch {
        // Wake Lock may be unavailable or denied by the browser/device.
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void keepScreenAwake()
      else if (wakeLock) {
        void wakeLock.release()
        wakeLock = null
      }
    }

    void keepScreenAwake()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisibilityChange)
      if (wakeLock) void wakeLock.release()
      wakeLock = null
    }
  }, [])

  return (
    <html lang="pt-BR">
      <head><HeadContent /></head>
      <body>
        <div className="go-trader-splash" role="img" aria-label="GO TRADER">
          <div className="go-trader-splash-brand">
            <BrandMark className="go-trader-splash-mark" width={64} height={64} />
            <div className="go-trader-splash-wordmark">
              <span>GO</span><strong>TRADER</strong>
            </div>
          </div>
        </div>
        <GoTradeAccessGate>{children}</GoTradeAccessGate>
        <Scripts />
      </body>
    </html>
  )
}
