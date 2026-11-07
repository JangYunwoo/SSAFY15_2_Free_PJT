import { useEffect, useRef, useState } from 'react';
import { tutorialSteps } from '../vehicle/showroomTutorial.js';
import { useI18n } from '../i18n.js';

export default function ShowroomTutorial({ onClose }) {
  const { t } = useI18n();
  const steps = tutorialSteps(t);
  const [i, setI] = useState(0);
  const head = useRef(null);
  const step = steps[i];
  const last = i === steps.length - 1;

  useEffect(() => { head.current?.focus({ preventScroll: true }); }, [i]);

  const key = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return; }
    if (e.key === 'ArrowRight' && !last) { e.stopPropagation(); setI(i + 1); }
    if (e.key === 'ArrowLeft' && i > 0) { e.stopPropagation(); setI(i - 1); }
  };

  return (
    <div className="vct-back">
      <section className="vct" role="dialog" aria-modal="true" aria-labelledby="showroom-tutorial-title" onKeyDown={key}>
        <p className="vct-progress" aria-label={t('vehicleTutorialProgressAria', { current: i + 1, total: steps.length })}>
          {t('vehicleTutorialGuide')} <b>{i + 1}</b>/{steps.length}
        </p>
        <h3 id="showroom-tutorial-title" ref={head} tabIndex={-1}><span aria-hidden="true">{step.icon}</span> {step.title}</h3>
        <ul>{step.lines.map((line) => <li key={line}>{line}</li>)}</ul>
        <div className="vct-dots" aria-hidden="true">{steps.map((s, k) => <i key={s.id} className={k === i ? 'on' : ''} />)}</div>
        <div className="vct-actions">
          {!last && <button type="button" className="btn vct-skip" onClick={onClose}>{t('vehicleTutorialSkip')}</button>}
          {i > 0 && <button type="button" className="btn" onClick={() => setI(i - 1)}>{t('vehicleTutorialPrevious')}</button>}
          {last
            ? <button type="button" className="btn green" onClick={onClose}>{t('vehicleTutorialOpenGarage')}</button>
            : <button type="button" className="btn green" onClick={() => setI(i + 1)}>{t('vehicleTutorialNext')}</button>}
        </div>
      </section>
    </div>
  );
}
