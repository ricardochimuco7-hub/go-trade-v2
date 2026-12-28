import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'

import '../styles.css'
import '../redesign.css'
import '../premium.css'
import '../masculine.css'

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
      { name: 'theme-color', content: '#080d0b' },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <head><HeadContent /></head>
      <body>
        <div className="go-trader-splash" role="img" aria-label="GO TRADER">
          <div className="go-trader-splash-brand">
            <svg className="go-trader-splash-mark" viewBox="0 0 64 64" aria-hidden="true">
              <path d="M43 8H26C15.5 8 8 15.5 8 26V38C8 48.5 15.5 56 26 56H38C48.5 56 56 48.5 56 38V31" />
              <path className="go-trader-splash-arrow" d="M28 36L55 9M37 9H55V27" />
            </svg>
            <div className="go-trader-splash-wordmark">
              <span>GO</span><strong>TRADER</strong>
            </div>
          </div>
        </div>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
