import { ApiError } from '../api';
import i18n from './index';

/** Translated message for an error thrown by the API client (or any other error). */
export function errorMessage(err: unknown): string {
  const t = i18n.t as unknown as (k: string, o?: Record<string, unknown>) => string;
  if (err instanceof ApiError && err.code) {
    if (err.reason && i18n.exists(`errors.${err.code}_${err.reason}`)) return t(`errors.${err.code}_${err.reason}`);
    if (i18n.exists(`errors.${err.code}`)) return t(`errors.${err.code}`);
  }
  return t('errors.generic', { message: err instanceof Error ? err.message : String(err) });
}
