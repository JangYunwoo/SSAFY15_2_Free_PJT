import { useEffect, useRef } from 'react';
import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';

// 🎬 신규 가입자 첫 튜토리얼 화면 (engine.firstTutorial*): 컷신이면 위아래 검은 띠 · 아래 자막 · 오른쪽 위 건너뛰기,
//  직접 걸어가는 단계면 위쪽 목표 띠. 건너뛰기는 늘 확인창을 거침
export default function FirstTutorial({ engine }) {
  const { t } = useI18n();
  const ft = useUi((s) => s.firstTutorial);
  if (!ft) return null;
  return <FirstTutorialView ft={ft} engine={engine} t={t} />;
}

export function FirstTutorialView({ ft, engine, t }) {
  const cutscene = ft.phase === 'cutscene', shot = ft.shot;
  return (
    <div className={`first-tut${cutscene ? ' cutscene' : ''}`} onClick={cutscene ? () => engine?.firstTutorialNext() : undefined}>
      {cutscene && <><div className="ft-bar top" /><div className="ft-bar bottom" /></>}
      {cutscene && shot?.cut && <div key={`fade-${shot.n}`} className="ft-fade" />}
      {cutscene && shot?.id === 'map' && <MapCard />}
      {cutscene && shot?.id === 'cab' && <PhoneCabCard key={`cab-${shot.n}`} />}
      {cutscene && shot?.id === 'photo' && ft.snap && <><div key={`flash-${shot.n}`} className="ft-flash" /><Polaroid key={`photo-${shot.n}`} src={ft.snap} /></>}
      {cutscene && shot?.badge && <div key={`badge-${shot.n}`} className="ft-badge">{shot.badge}</div>}
      {cutscene && shot && (
        <div key={`cap-${shot.n}`} className="ft-caption" role="status" aria-live="polite" aria-label={`${t('tutorialSpeaker')}: ${shot.fullLine}`}>
          <b>{t('tutorialSpeaker')}</b>
          <div className="ft-line">
            <span className="ft-line-space" aria-hidden="true">{shot.fullLine}</span>
            <span className="ft-line-typed" aria-hidden="true">{shot.line}</span>
          </div>
          <small className="ft-advance-hint">{t(ft.touch ? 'tutorialTouchContinue' : 'tutorialClickContinue')}</small>
        </div>
      )}
      {!cutscene && ft.goal && (
        <div className="ft-goal" role="status">
          <span className="ft-step">{t('tutorialLabel')}</span>
          <b>{ft.goal.title}</b>
          <small>{ft.touch ? ft.goal.touch : ft.goal.pc}</small>
          <button type="button" className="ft-skip inline" onClick={() => engine?.firstTutorialSkip()}>{t('tutorialSkip')}{!ft.touch && <small> Esc</small>}</button>
        </div>
      )}
      {cutscene && <button type="button" className="ft-skip" onClick={(e) => { e.stopPropagation(); engine?.firstTutorialSkip(); }}>{t('tutorialSkip')}{!ft.touch && <small> Esc</small>}</button>}
      {ft.confirm && (
        <div className="ft-confirm-back" onClick={(e) => e.stopPropagation()}>
          <div className="panel ft-confirm" role="dialog" aria-modal="true" aria-labelledby="ft-confirm-title">
            <b id="ft-confirm-title">{t('tutorialSkipTitle')}</b>
            <p>{t('tutorialSkipNote')}</p>
            <div className="ft-confirm-actions">
              <button type="button" className="btn" autoFocus onClick={() => engine?.firstTutorialCancelSkip()}>{t('tutorialKeepWatching')}</button>
              <button type="button" className="btn green" onClick={() => engine?.firstTutorialConfirmSkip()}>{t('tutorialSkip')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 폰 택시 장면: 폰 홈 화면에서 🚕 택시 앱을 콕 → 갈 곳 목록 (첫 줄을 고름) → 택시가 달려감 (CSS 시간차 애니메이션 · 5초 장면)
//  아이콘 · 이름은 Phone.jsx 앱과 같게 · 목록은 보여 주기용 (요금은 거리마다 달라짐)
const CAB_APPS = [['👥', 'tutorialAppFriends'], ['✉️', 'tutorialAppMail'], ['🚕', 'tutorialAppTaxi'], ['🚗', 'tutorialAppCar'], ['📷', 'tutorialAppCamera'], ['🏠', 'tutorialAppHome']];
const CAB_PLACES = [['tutorialPlaceGwanghwamun', 'tutorialFare8'], ['tutorialPlaceHongdae', 'tutorialFare15'], ['tutorialPlaceNoryangjin', 'tutorialFare18']];
function PhoneCabCard() {
  const { t } = useI18n();
  return (
    <div className="ft-phone" aria-label={t('tutorialCabAria')}>
      <div className="ft-phone-screen">
        <div className="ft-phone-home">
          {CAB_APPS.map(([icon, key]) => <span key={key} className={`ft-app${key === 'tutorialAppTaxi' ? ' on' : ''}`}><i>{icon}</i><small>{t(key)}</small></span>)}
        </div>
        <div className="ft-phone-cab">
          <b>{t('tutorialCabWhere')}</b>
          <ul>{CAB_PLACES.map(([name, fare], i) => <li key={name} className={i ? '' : 'on'}>{t(name)}<em>{t(fare)}</em></li>)}</ul>
          <div className="ft-phone-road"><span>🚕</span></div>
        </div>
      </div>
    </div>
  );
}

// 사진 장면: 찰칵한 그 순간 화면이 폴라로이드로 툭 (저장 · 업로드 없음)
function Polaroid({ src }) {
  const { t } = useI18n();
  return (
    <figure className="ft-polaroid">
      <img src={src} alt={t('tutorialPhotoAlt')} />
      <figcaption>{t('tutorialPhotoCaption')}</figcaption>
    </figure>
  );
}

// 지도 장면: HUD 미니맵(엔진이 별을 통통 키워 그림)을 크게 베껴 보여 줌
function MapCard() {
  const { t } = useI18n();
  const ref = useRef(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const src = document.querySelector('.mapWrap canvas'), dst = ref.current;
      if (src && dst && src.width) {
        if (dst.width !== src.width || dst.height !== src.height) { dst.width = src.width; dst.height = src.height; }
        const g = dst.getContext('2d');
        g.clearRect(0, 0, dst.width, dst.height);
        g.drawImage(src, 0, 0);
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="ft-map">
      <canvas ref={ref} aria-label={t('tutorialMapAria')} />
      <span>{t('tutorialMapLegend')}</span>
    </div>
  );
}
