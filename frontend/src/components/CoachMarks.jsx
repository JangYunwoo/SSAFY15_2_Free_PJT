import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n.js';
import { useUi } from '../game/ui.js';
import { mainStory } from '../game/mainStory.js';
import { COACH_STEPS, coachReady, coachSeen, markCoachSeen, bubblePlace } from '../game/coachMarksScript.js';

// 첫 화면 HUD 를 하나씩 짚어 주는 스포트라이트 (coachMarksScript.js)
export default function CoachMarks({ engine }) {
  const { t } = useI18n();
  const accountId = useUi((s) => s.account?.id || null);
  const story = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  const ready = useUi((s) => coachReady(s, story));
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const bubbleRef = useRef(null);
  const [bubble, setBubble] = useState({ w: 300, h: 120 });

  // 처음 들어왔을 때 한 번 (조금 기다려 HUD 가 자리 잡은 뒤)
  useEffect(() => {
    if (open || !ready || coachSeen(accountId)) return undefined;
    const t = setTimeout(() => {
      if (coachSeen(accountId)) return;
      markCoachSeen(accountId);
      setI(0);
      setOpen(true);
    }, 900);
    return () => clearTimeout(t);
  }, [open, ready, accountId]);

  const close = () => {
    setOpen(false); setRect(null);
    engine?.setTutorialDialogOpen(false);
  };
  // 대상이 화면에 없으면(손님은 미션 카드 없음 등) 그 단계는 건너뜀
  const next = (from = i + 1) => {
    for (let k = from; k < COACH_STEPS.length; k += 1) {
      if (findTarget(COACH_STEPS[k])) { setI(k); return; }
    }
    close();
  };

  useEffect(() => {
    if (!open) return undefined;
    engine?.setTutorialDialogOpen(true); // 짚는 동안 걷기 · 단축키 멈춤 (engine onKeyDown)
    if (!findTarget(COACH_STEPS[i])) next(i);
    return undefined;
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // 대상 위치: 창 크기 · HUD 크기 · 카드 접기에 따라 계속 따라감
  useEffect(() => {
    if (!open) return undefined;
    let raf = 0;
    const tick = () => {
      const el = findTarget(COACH_STEPS[i]);
      const r = el?.getBoundingClientRect();
      setRect((old) => (!r ? null : old && old.top === r.top && old.left === r.left && old.width === r.width && old.height === r.height ? old
        : { top: r.top, left: r.left, width: r.width, height: r.height, bottom: r.bottom, right: r.right }));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [open, i]);

  useLayoutEffect(() => {
    const b = bubbleRef.current?.getBoundingClientRect();
    if (b && (Math.round(b.width) !== bubble.w || Math.round(b.height) !== bubble.h)) setBubble({ w: Math.round(b.width), h: Math.round(b.height) });
  });

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.code === 'Escape') { e.preventDefault(); close(); }
      else if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); next(); }
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  });

  if (!open || !rect) return null;
  const step = COACH_STEPS[i];
  const pad = 8;
  const hole = { top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 };
  const place = bubblePlace({ ...hole, bottom: hole.top + hole.height, right: hole.left + hole.width }, { w: innerWidth, h: innerHeight }, bubble);
  const last = i === COACH_STEPS.length - 1;
  return createPortal(
    <div className="coach-marks" role="dialog" aria-modal="true" aria-label={t('coachAria')}>
      <div className={`coach-hole${step.round ? ' round' : ''}`} style={hole} aria-hidden="true" />
      <div ref={bubbleRef} className={`coach-bubble${place.below ? ' below' : ' above'}`} style={{ top: place.top, left: place.left }}>
        <div className="coach-head"><b>{t(step.title)}</b><span>{i + 1}/{COACH_STEPS.length}</span></div>
        <p>{t(touchScreen() && step.touch ? step.touch : step.line)}</p>
        <div className="coach-actions">
          <button type="button" className="coach-skip" onClick={close}>{t('coachSkip')}</button>
          <button type="button" className="coach-next" autoFocus onClick={() => next()}>{t(last ? 'coachGotIt' : 'coachNext')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const touchScreen = () => { try { return matchMedia('(pointer: coarse)').matches; } catch { return false; } };

function findTarget(step) {
  const el = step && document.querySelector(step.target);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}
