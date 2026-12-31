import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AuthProvider } from './auth/AuthProvider';
import { Toaster } from './components/ui/Toast';
import { api } from './lib/api';
import { syncClock } from './lib/clock';
import { queryClient } from './lib/queryClient';
import { getSocket } from './lib/socket';
import { ThemeProvider } from './theme/ThemeProvider';
import './styles/index.css';

// Align with the server clock before anything shows a countdown.
void syncClock(async () => (await api<{ epochMs: number }>('/meta/time')).epochMs);
getSocket();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MotionConfig reducedMotion="user">
          <AuthProvider>
            <App />
            <Toaster />
          </AuthProvider>
        </MotionConfig>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
);
