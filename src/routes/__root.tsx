import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'

import '../styles.css'
import '../redesign.css'
import '../premium.css'

const siteName = 'Go Trade'
const siteDescription =
  'Go Trade V2: painel de negociação com a Deriv, análise do Volatility 100 e gestão de risco para contratos de Par ou Ímpar.'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: siteName,
      },
      {
        name: 'description',
        content: siteDescription,
      },
      {
        property: 'og:title',
        content: siteName,
      },
      {
        property: 'og:description',
        content: siteDescription,
      },
      {
        property: 'og:type',
        content: 'website',
      },
      {
        name: 'twitter:card',
        content: 'summary',
      },
      {
        name: 'referrer',
        content: 'no-referrer',
      },
      {
        name: 'theme-color',
        content: '#111311',
      },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
