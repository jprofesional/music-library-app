import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AppProvider } from './app-context';
import { ScanProvider } from './components/ScanButton';
import { PlayerProvider } from './player';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProvider>
      <ScanProvider>
        <PlayerProvider>
          <App />
        </PlayerProvider>
      </ScanProvider>
    </AppProvider>
  </StrictMode>,
);
