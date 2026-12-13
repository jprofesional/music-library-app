import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { api, type UiSettings } from './api';
import { AppProvider } from './app-context';
import { ScanProvider } from './components/ScanButton';
import { initI18n } from './i18n';
import type { LanguagePreference } from './i18n/languages';
import { PlayerProvider } from './player';
import './styles.css';

async function start() {
  // Load the saved language first so the UI renders directly in the right language.
  const ui: UiSettings = await api.uiSettings().catch(() => ({ language: 'system', volume: 1, autoUpdate: true, renamePattern: '{albumartist}/{album}/{track:2} - {title}' }));
  await initI18n(ui.language as LanguagePreference);

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppProvider initialUi={ui}>
        <ScanProvider>
          <PlayerProvider>
            <App />
          </PlayerProvider>
        </ScanProvider>
      </AppProvider>
    </StrictMode>,
  );
}

void start();
