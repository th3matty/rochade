import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AuthProvider } from '@/features/auth/auth-context'
import { textsReady } from './i18n'
import './index.css'
import { startTheme } from './lib/theme'
import { routeTree } from './routeTree.gen'

startTheme()

const queryClient = new QueryClient()
const router = createRouter({ routeTree, defaultPreload: 'intent' })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

// The page is drawn once the texts of its language are loaded, so no key is ever shown for a text.
void textsReady
  .catch((error: unknown) => console.error('The texts could not be loaded', error))
  .then(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </QueryClientProvider>
      </StrictMode>,
    ),
  )

// The installed app: a service worker keeps the app's files so it opens without a connection.
// Only in a real build; in development it would serve stale files.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error: unknown) => console.error('The service worker could not be registered', error))
  })
}
