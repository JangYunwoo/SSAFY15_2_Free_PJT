import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { LANGUAGES, useI18n } from '../i18n.js';
import { chooseLanguageSelectorPosition } from './languageSelectorPosition.js';

// inHud: 섬 · 건물 안 왼쪽 위 ☰ 메뉴(WorldHud) 안에 다른 메뉴 단추처럼 끼우고, 언어 목록은 메뉴 안에서 아래로 펼침. 그 밖(타이틀 · 미니게임 등)은 화면에 띄워 시계 옆 빈 곳에 둠
export default function LanguageSelector({ mode, canvasRef, inHud = false }) {
  const { language, setLanguage, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [gamePosition, setGamePosition] = useState(undefined);
  const root = useRef(null);
  const trigger = useRef(null);
  const panelId = useId();
  const titleId = useId();
  const inGame = mode !== 'loading' && mode !== 'title';
  const floating = inGame && !inHud;
  const active = LANGUAGES.find((item) => item.code === language) || LANGUAGES[0];

  useEffect(() => { setOpen(false); }, [mode]);
  useLayoutEffect(() => {
    if (!floating) { setGamePosition(undefined); return undefined; }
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
  }, [floating]);
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      if (root.current?.contains(document.activeElement)) trigger.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={root} style={gamePosition && floating ? { ...gamePosition, '--language-left': gamePosition.left } : undefined}
      className={`language-selector ${inHud ? 'in-hud' : inGame ? 'in-game' : 'before-game'}${open ? ' open' : ''}`}>
      <button ref={trigger} type="button" className={inHud ? 'pill btn-pill language-trigger-pill' : 'language-trigger'} aria-label={t('languageSettings')} title={t('languageSettings')}
        aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        <img src={active.flag} alt="" />{inHud && <span>{active.label}</span>}
      </button>
      <section id={panelId} className="language-picker" aria-labelledby={titleId} hidden={!open}>
        <h2 id={titleId}>{t('languageSettings')}</h2>
        <div className="language-options">
          {LANGUAGES.map((item) => (
            <button type="button" key={item.code} lang={item.tag} aria-pressed={language === item.code} onClick={() => {
              setLanguage(item.code);
              setOpen(false);
              const focusTarget = inGame ? canvasRef.current : trigger.current;
              focusTarget?.focus({ preventScroll: true });
            }}>
              <img src={item.flag} alt="" />
              <span>{item.label}</span>
              {language === item.code && <span className="language-check" aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
