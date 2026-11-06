import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';

// 처음 들어갈 때 로딩 화면: 시작 화면과 같은 "동글 서울" 로고 · 크림 카드 · 노랑→주황 막대
//  진행률은 엔진이 실제로 받은 파일 · 끝낸 단계로 셈 (game/bootProgress.js)
const STEP_KEY = { fonts: 'bootStepFonts', world: 'bootStepWorld', assets: 'bootStepAssets', save: 'bootStepSave', warm: 'bootStepWarm', ready: 'bootStepReady' };

export default function LoadingScreen({ error }) {
  const boot = useUi((s) => s.boot);
  const { t } = useI18n();
  const pct = Math.round(boot?.pct ?? 0);
  const step = STEP_KEY[boot?.step] || 'bootStepFonts';
  return (
    <div id="loading" className={error ? 'boot-error' : ''} role="status" aria-live="polite">
      <div className="boot-logo" aria-hidden="true">
        <h1>동글<br /><span>서울</span></h1>
        <i className="title-heart">♥</i>
      </div>
      <div className="boot-card">
        {error ? <p className="boot-error-text">{error}</p> : <>
          <div className="boot-bar" style={{ '--p': pct / 100 }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('loading')}>
            <i />
            <span className="boot-rider" aria-hidden="true"><span className="boot-car">🚗</span></span>
          </div>
          <div className="boot-info">
            <span className="boot-step">{t(step)}</span>
            <b className="boot-pct">{pct}%</b>
          </div>
          {boot?.step === 'assets' && boot.total > 0 && <small className="boot-files">{t('bootFiles', { loaded: Math.min(boot.loaded, boot.total), total: boot.total })}</small>}
        </>}
      </div>
    </div>
  );
}
