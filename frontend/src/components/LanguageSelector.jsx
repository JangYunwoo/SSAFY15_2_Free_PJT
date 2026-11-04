import { useEffect, useRef, useState } from 'react';
import { LANGUAGES, useI18n } from '../i18n.js';

export default function LanguageSelector({ mode }) {
  const { language, setLanguage } = useI18n();
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const inGame = mode !== 'loading' && mode !== 'title';
  const active = LANGUAGES.find((item) => item.code === language) || LANGUAGES[0];

  useEffect(() => { setOpen(false); }, [mode]);
  useEffect(() => {
    if (!inGame || !open) return undefined;
    const onPointerDown = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
    const onKeyDown = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [inGame, open]);

  const flagButton = (item, collapsed = false) => (
    <button type="button" key={item.code} className={language === item.code ? 'active' : ''} aria-label={item.label} aria-pressed={language === item.code} aria-expanded={collapsed ? open : undefined} title={item.label} onClick={() => {
      if (collapsed) { setOpen(true); return; }
      setLanguage(item.code);
      if (inGame) setOpen(false);
    }}>
      <span aria-hidden="true">{item.flag}</span>
    </button>
  );

  return (
    <div ref={root} className={`language-selector ${inGame ? 'in-game' : 'before-game'}${open ? ' open' : ''}`} role="group" aria-label="언어(Language)">
      <span className="language-options">
        {inGame && !open ? flagButton(active, true) : LANGUAGES.map((item) => flagButton(item))}
      </span>
    </div>
  );
}
