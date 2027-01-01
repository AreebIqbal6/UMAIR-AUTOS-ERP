import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary';
import { VersionGate } from './components/VersionGate';
import { initGlobalErrorTelemetry } from './utils/telemetry';
import App from './App';

initGlobalErrorTelemetry();

// Pre-flight URL & chunk-error recovery ported cleanly without legacy cache pollution
if (typeof window !== 'undefined') {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.has('force_update') || params.has('erp_v')) {
      if ('caches' in window) {
        void caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))));
      }
      params.delete('force_update');
      params.delete('erp_v');
      const clean = params.toString() ? `?${params.toString()}` : '';
      window.history.replaceState(null, '', window.location.pathname + clean + window.location.hash);
    }
  } catch {
    // ignore storage/history errors
  }

  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    const hardReload = () => {
      const cleanup: Promise<unknown>[] = [];
      if ('caches' in window) {
        cleanup.push(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
      }
      if ('serviceWorker' in navigator) {
        cleanup.push(
          navigator.serviceWorker
            .getRegistrations()
            .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        );
      }
      void Promise.allSettled(cleanup).finally(() => {
        window.location.reload();
      });
    };
    try {
      const lastReload = sessionStorage.getItem('umair_last_chunk_reload');
      const now = Date.now();
      if (!lastReload || now - parseInt(lastReload, 10) > 15_000) {
        sessionStorage.setItem('umair_last_chunk_reload', String(now));
        hardReload();
      }
    } catch {
      hardReload();
    }
  });
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <VersionGate />
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>
);
