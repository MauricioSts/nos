import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { registerSW } from 'virtual:pwa-register';
import './fonts.css';
import './styles.css';
import { router } from './App';
import { ApiError, onUnauthorized } from './api/client';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // erro 4xx não adianta repetir; rede/5xx tenta mais duas vezes
      retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2,
      staleTime: 15_000,
      refetchOnWindowFocus: true
    },
    mutations: { retry: false }
  }
});

// 401 em qualquer chamada (fora de /auth/*): limpa o cache e vai pra /entrar
onUnauthorized(() => {
  const p = window.location.pathname;
  if (p === '/entrar' || p === '/criar-conta' || p === '/confirmar') return; // já está na entrada: nada a fazer (evita loop com o /me)
  router.navigate('/entrar', { replace: true });
  queueMicrotask(() => queryClient.clear());
});

registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>
);
