import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { LocaleProvider, loadLocale } from './i18n';
import { readStoredLocale } from './i18n/locale';
import './styles/tokens.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Market data staleness is a first-class concern; defaults are kept
      // conservative and revisited when live data arrives in Phase 13.
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root is missing from index.html');
}

// A stored Turkish choice is loaded before the first render, so a returning
// reader never sees the interface in English first. A failed load falls back
// to English rather than blocking the application.
const root = createRoot(container);
void loadLocale(readStoredLocale())
  .catch(() => undefined)
  .finally(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <LocaleProvider>
            <App />
          </LocaleProvider>
        </QueryClientProvider>
      </StrictMode>,
    ),
  );
