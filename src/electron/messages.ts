// Native dialog texts for the main process. They come from the same per-language JSON files as the UI
// (the "desktop" section of src/ui/public/locales/<code>.json), read from disk at runtime.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

type DesktopKey =
  | 'coreTimeout'
  | 'coreFailed'
  | 'coreStopped'
  | 'uninstallTitle'
  | 'uninstallAsk'
  | 'uninstallDetail'
  | 'uninstallKeep'
  | 'uninstallDelete'
  | 'unnamedProfile';
type Messages = Record<DesktopKey, string>;

export class DesktopMessages {
  private cache = new Map<string, Messages>();
  private language = 'en';

  constructor(private readonly localesDir: string) {}

  /** Available language codes = locale files present. */
  available(): string[] {
    try {
      return readdirSync(this.localesDir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
    } catch {
      return ['en'];
    }
  }

  /** Selects the first supported language from a list of BCP 47 tags (e.g. the OS preferences). */
  setLanguage(...candidates: string[]): void {
    const available = this.available();
    for (const tag of candidates) {
      const base = tag?.toLowerCase().split('-')[0];
      if (base && /^[a-z]{2,3}$/.test(base) && available.includes(base)) {
        this.language = base;
        return;
      }
    }
  }

  t(key: DesktopKey, params: Record<string, string | number> = {}): string {
    const text = this.load(this.language)[key] ?? this.load('en')[key] ?? key;
    return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params[name] ?? ''));
  }

  private load(language: string): Messages {
    let messages = this.cache.get(language);
    if (!messages) {
      try {
        messages = JSON.parse(readFileSync(join(this.localesDir, `${language}.json`), 'utf8')).desktop ?? {};
      } catch {
        messages = {} as Messages;
      }
      this.cache.set(language, messages!);
    }
    return messages!;
  }
}
