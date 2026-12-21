import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { api, DEFAULT_UI_SETTINGS, type UiSettings } from './api';
import { AppProvider } from './app-context';
import { ScanProvider } from './components/library/ScanButton';
import { initI18n } from './i18n/index';
import type { LanguagePreference } from './i18n/languages';
import { PlayerProvider } from './player';
import { applyAppearance } from './theme';
import './styles.css';

async function start() {
  // Load the saved language first so the UI renders directly in the right language.
  const ui: UiSettings = await api.uiSettings().catch(() => DEFAULT_UI_SETTINGS);
  // Colors before the first render, so the page never shows in the wrong scheme.
  applyAppearance(ui.colorScheme, ui.accent, ui.customColors);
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
