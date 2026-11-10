import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ui, useUi, toast } from '../game/ui.js';
import { DEFAULT_HUD_SCALE, HUD_SCALE_STEPS } from '../game/hudScale.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';

const SCALE_LABEL_KEYS = ['exitScaleSmall', 'exitScaleNormal', 'exitScaleLarge', 'exitScaleLarger', 'exitScaleVeryLarge', 'exitScaleMaximum'];

export default function ExitConfirm({ engine }) {
  const { t } = useI18n();
  const open = useUi((s) => s.exitConfirm);
  const scale = useUi((s) => s.hudScale);
  // 단계 간격이 고르지 않아(110%) 슬라이더는 배율 대신 단계 번호로 움직인다.
  const stepIndex = HUD_SCALE_STEPS.indexOf(scale);
  const lastIndex = HUD_SCALE_STEPS.length - 1;
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const logout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try { await engine.confirmExit(); }
    catch (error) { toast(localizedErrorMessage(error, t)); }
    finally { setLoggingOut(false); }
  };

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => dialog.close();
  }, [open]);

  if (!open) return null;
  // 조절 도중 슬라이더 자체의 위치와 크기가 바뀌지 않도록 HUD 밖에 표시한다.
  return createPortal(
    <dialog ref={dialogRef} className="panel exit-confirm" aria-labelledby="exit-title" aria-describedby="exit-description"
      onCancel={(event) => { event.preventDefault(); if (!loggingOut) engine.cancelExit(); }}>
      <span className="exit-confirm-icon" aria-hidden="true">🏝️</span>
      <h2 id="exit-title">{t('exitTitle')}</h2>
      <p id="exit-description">{t('exitDescription')}</p>
      <section className="hud-scale-setting" aria-labelledby="hud-scale-label">
        <div className="hud-scale-heading">
          <label id="hud-scale-label" htmlFor="hud-scale-slider">{t('exitUiSize')}</label>
          <div className="hud-scale-value">
            <output htmlFor="hud-scale-slider">{Math.round(scale * 100)}%</output>
            <span>{t(SCALE_LABEL_KEYS[stepIndex])}{scale === DEFAULT_HUD_SCALE ? ` · ${t('exitDefault')}` : ''}</span>
          </div>
          <button type="button" className="hud-scale-reset" aria-label={t('exitResetScale', { percent: Math.round(DEFAULT_HUD_SCALE * 100) })} title={t('exitResetScale', { percent: Math.round(DEFAULT_HUD_SCALE * 100) })}
            onClick={() => ui.setHudScale(DEFAULT_HUD_SCALE)}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>
        <div className="hud-scale-control" style={{ '--scale-fill': `${(stepIndex / lastIndex) * 100}%` }}>
          <div className="hud-scale-ticks" aria-hidden="true">{HUD_SCALE_STEPS.map((step) => <i key={step} style={{ visibility: scale === step ? 'hidden' : undefined }} />)}</div>
          <input id="hud-scale-slider" type="range" min="0" max={lastIndex} step="1" value={stepIndex}
            aria-valuetext={t('exitScaleValue', { percent: Math.round(scale * 100), label: t(SCALE_LABEL_KEYS[stepIndex]) })}
            aria-describedby="hud-scale-help" onChange={(event) => ui.setHudScale(HUD_SCALE_STEPS[event.currentTarget.valueAsNumber])} />
        </div>
        <div className="hud-scale-stops" aria-label={t('exitScaleSteps')}>
          {HUD_SCALE_STEPS.map((step) => <button key={step} type="button" aria-pressed={scale === step}
            aria-label={t('exitScaleOption', { percent: Math.round(step * 100) })} onClick={() => ui.setHudScale(step)}>{Math.round(step * 100)}%</button>)}
        </div>
        <p id="hud-scale-help">{t('exitScaleHelp')}</p>
      </section>
      <div className="exit-confirm-actions">
        <button ref={cancelRef} type="button" className="btn" disabled={loggingOut} onClick={() => engine.cancelExit()}>{t('exitStay')} <kbd>Esc</kbd></button>
        <button type="button" className="btn green" disabled={loggingOut} onClick={logout}>{t('exitLogout')}</button>
      </div>
    </dialog>, document.body
  );
}
