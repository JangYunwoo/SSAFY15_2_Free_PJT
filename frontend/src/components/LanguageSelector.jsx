import { LANGUAGES, useI18n } from '../i18n.js';

export default function LanguageSelector() {
  const { language, setLanguage } = useI18n();
  return (
    <div className="language-selector" role="group" aria-label="언어(Language)">
      <span>언어(Language)</span>
      <span className="language-options">
        {LANGUAGES.map((item) => (
          <button type="button" key={item.code} className={language === item.code ? 'active' : ''} aria-label={item.label} aria-pressed={language === item.code} title={item.label} onClick={() => setLanguage(item.code)}>
            <span aria-hidden="true">{item.flag}</span>
          </button>
        ))}
      </span>
    </div>
  );
}
