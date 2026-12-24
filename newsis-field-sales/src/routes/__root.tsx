import { production } from '../../packages/environment'
import { createRootRoute, HeadContent, Scripts, ClientOnly, Outlet } from '@tanstack/react-router'
import styles from '../styles.css?url'
export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'NEWSIS · Field Sales' },
      { name: 'theme-color', content: '#00574b' },
    ],
    links: [
      ...(production ? [{ rel: 'manifest', href: '/sales-manifest.json' }] : []),
      { rel: 'icon', href: '/newsis.png' },
      { rel: 'stylesheet', href: styles },
    ],
  }),
  component: () => (
    <ClientOnly fallback={<p className="waiting">Opening Field Sales…</p>}>
      <Outlet />
    </ClientOnly>
  ),
  shellComponent: ({ children }) => (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  ),
})
