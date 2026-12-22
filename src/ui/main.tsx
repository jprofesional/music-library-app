import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { api, DEFAULT_UI_SETTINGS, type UiSettings } from './api';
import { AdminHome } from './components/profiles/AdminHome';
import { currentSession } from './components/profiles/profile-session';
import { ProfilePicker } from './components/profiles/ProfilePicker';
import { AppProvider } from './app-context';
import { ScanProvider } from './components/library/ScanButton';
import { initI18n } from './i18n/index';
import type { LanguagePreference } from './i18n/languages';
import { PlayerProvider } from './player';
import { applyAppearance } from './theme';
import './styles.css';

async function start() {
  const root = createRoot(document.getElementById('root')!);
  // Who is using the app (BL-18): this window's profile, the only one signed in automatically, or the picker.
  const session = await currentSession().catch(() => ({ kind: null }) as const);
  if (session.kind !== 'working') {
    // Before signing in, the language and colors of the last profile that signed in.
    const startup = await api.startupSettings().catch(() => DEFAULT_UI_SETTINGS);
    applyAppearance(startup.colorScheme, startup.accent, startup.customColors);
    await initI18n(startup.language as LanguagePreference);
    if (session.kind === 'admin') root.render(<AdminHome mustChangePassword={session.mustChangePassword} />);
    else root.render(<ProfilePicker profiles={(await api.profiles()).profiles} />);
    return;
  }

  // Load the saved language first so the UI renders directly in the right language.
  const ui: UiSettings = await api.uiSettings().catch(() => DEFAULT_UI_SETTINGS);
  // Colors before the first render, so the page never shows in the wrong scheme.
  applyAppearance(ui.colorScheme, ui.accent, ui.customColors);
  await initI18n(ui.language as LanguagePreference);

  root.render(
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
