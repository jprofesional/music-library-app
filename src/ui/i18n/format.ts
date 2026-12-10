import { useTranslation } from 'react-i18next';

/** Locale-aware number formatting that follows the selected UI language (not the OS locale). */
export function useNumberFormat(): (n: number) => string {
  const { i18n } = useTranslation();
  const nf = new Intl.NumberFormat(i18n.language);
  return (n) => nf.format(n);
}
