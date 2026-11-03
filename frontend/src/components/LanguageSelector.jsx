import { LANGUAGES, useI18n } from '../i18n.js';

export default function LanguageSelector() {
  const { language, setLanguage, t } = useI18n();
  return <label className="language-selector"><span>{t('language')}</span><select value={language} onChange={(event) => setLanguage(event.target.value)} aria-label={t('language')}>{LANGUAGES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</select></label>;
}
