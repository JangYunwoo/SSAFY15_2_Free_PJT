import '../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CASINO_TUTORIAL_STEPS } from '../game/casinoTutorial.js';
import { useI18n } from '../i18n.js';

// 옛 표지판과 같이 한 문장씩 보여 주고, 클릭하면 문장 완성 → 다음 문장으로 넘어간다.
export default function CasinoTutorial({ initialGame = 'slot', content, onClose }) {
  const { t } = useI18n();
  const dialogRef = useRef(null);
  const textRef = useRef(null);
  const tutorial = content ?? CASINO_TUTORIAL_STEPS.find((item) => item.id === initialGame) ?? CASINO_TUTORIAL_STEPS[0];
  const [lineIndex, setLineIndex] = useState(0);
  const [shown, setShown] = useState(0);
  const line = tutorial.lines[lineIndex];
  const done = shown >= line.length;

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    textRef.current?.focus();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  useEffect(() => {
    if (done) return undefined;
    const timer = setInterval(() => setShown((count) => Math.min(count + 1, line.length)), 25);
    return () => clearInterval(timer);
  }, [done, line]);

  const advance = () => {
    if (!done) { setShown(line.length); return; }
    if (lineIndex === tutorial.lines.length - 1) { onClose(); return; }
    setLineIndex(lineIndex + 1);
    setShown(0);
  };

  return createPortal(
    <dialog ref={dialogRef} className={`casino-tutorial${content ? ' market-tutorial' : ' casino-enamel-ui'}`} aria-label={t('casinoTutorialGuide', { title: tutorial.title })}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (!event.repeat && event.target === textRef.current && ['Enter', ' ', 'ArrowRight'].includes(event.key)) {
          event.preventDefault(); advance();
        }
      }}>
      <span className="casino-tutorial-speaker">{t('casinoTutorialGuide', { title: tutorial.title })}</span>
      <button ref={textRef} type="button" className="casino-tutorial-text" onClick={advance}>
        {line.slice(0, shown)}
        {done && <i className="casino-tutorial-more" aria-hidden="true">{lineIndex === tutorial.lines.length - 1 ? '✓' : '▼'}</i>}
      </button>
      <div className="casino-tutorial-bottom">
        <span>{lineIndex + 1} / {tutorial.lines.length} · {t('casinoTutorialContinue')}</span>
        <button type="button" onClick={onClose} aria-label={t('casinoTutorialClose')}>{t('close')}</button>
      </div>
    </dialog>, document.body
  );
}
