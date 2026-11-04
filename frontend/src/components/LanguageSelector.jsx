import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LANGUAGES, useI18n } from '../i18n.js';
import { chooseLanguageSelectorPosition } from './languageSelectorPosition.js';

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
    const observed = new Set();
    const visibleRect = (selector) => {
      const bounds = document.querySelector(selector)?.getBoundingClientRect();
      return bounds?.width > 0 && bounds?.height > 0 ? bounds : undefined;
    };
    const placeBesideClock = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const leftHudItems = document.querySelectorAll('#hud .hud-tl > :not(.main-story-card)');
        const leftHudBottom = [...leftHudItems].reduce((bottom, item) => Math.max(bottom, item.getBoundingClientRect().bottom), 0);
        setGamePosition(chooseLanguageSelectorPosition({
          clock: clock.getBoundingClientRect(),
          mission: visibleRect('.main-story-card'),
          minimap: visibleRect('.mapWrap'),
          selectorWidth: root.current?.getBoundingClientRect().width,
          viewportWidth: window.innerWidth,
          leftHudBottom,
        }));
      });
    };
    const observer = new ResizeObserver(placeBesideClock);
    const observeLayout = () => {
      [clock, root.current, ...document.querySelectorAll('.main-story-card, .mapWrap, #hud .hud-tl > *')]
        .filter(Boolean)
        .forEach((item) => {
          if (observed.has(item)) return;
          observed.add(item);
          observer.observe(item);
        });
      placeBesideClock();
    };
    const mutationObserver = new MutationObserver(observeLayout);
    document.querySelectorAll('#hud .hud-tl, #hud .hud-map-column')
      .forEach((item) => mutationObserver.observe(item, { childList: true }));
    window.addEventListener('resize', placeBesideClock);
    observeLayout();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener('resize', placeBesideClock);
    };
  }, [inGame, open]);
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
