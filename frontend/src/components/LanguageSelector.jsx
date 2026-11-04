import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LANGUAGES, useI18n } from '../i18n.js';

export default function LanguageSelector({ mode }) {
  const { language, setLanguage } = useI18n();
  const [open, setOpen] = useState(false);
  const [gamePosition, setGamePosition] = useState(undefined);
  const root = useRef(null);
  const inGame = mode !== 'loading' && mode !== 'title';
  const active = LANGUAGES.find((item) => item.code === language) || LANGUAGES[0];

  useEffect(() => { setOpen(false); }, [mode]);
  useLayoutEffect(() => {
    if (!inGame) { setGamePosition(undefined); return undefined; }
    const clock = document.querySelector('#clock');
    if (!clock) return undefined;
    let frame;
    const placeBesideClock = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const bounds = clock.getBoundingClientRect();
        const fitsBeside = bounds.right + 110 <= window.innerWidth;
        setGamePosition({
          left: `${Math.round(fitsBeside ? bounds.right + 14 : bounds.left)}px`,
          top: `${Math.round(fitsBeside ? bounds.top + 8 : bounds.bottom + 8)}px`,
        });
      });
    };
    const observer = new ResizeObserver(placeBesideClock);
    observer.observe(clock);
    window.addEventListener('resize', placeBesideClock);
    placeBesideClock();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', placeBesideClock);
    };
  }, [inGame]);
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
      <img src={item.flag} alt="" aria-hidden="true" />
    </button>
  );

  return (
    <div ref={root} style={inGame ? gamePosition : undefined} className={`language-selector ${inGame ? 'in-game' : 'before-game'}${open ? ' open' : ''}`} role="group" aria-label="언어(Language)">
      <span className="language-options">
        {inGame && !open ? flagButton(active, true) : LANGUAGES.map((item) => flagButton(item))}
      </span>
    </div>
  );
}
