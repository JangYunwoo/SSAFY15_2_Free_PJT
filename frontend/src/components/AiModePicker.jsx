import { useI18n } from '../i18n.js';
import { AI_RULES } from '../vehicle/generationUx.js';
import { isV2Mode, MODE_TEXT } from '../vehicle/generationModes.js';

// ============================================================
//  AI 자동차 2단계 베타: 만들기 방식 고르기 (게임 디자인 / 실제 자동차)
//  서버가 베타를 켜 준 사람만 본다. 아닌 사람의 차고 화면은 그대로 (GaragePanel 이 아예 그리지 않음)
//  계산은 vehicle/generationModes.js (테스트)
// ============================================================

/** 카드 두 장. 버튼이라 Tab · Enter · Space 로 고를 수 있다 */
export function AiModePicker({ modes, availability,onPick }) {
  const { t } = useI18n();
  return (
    <section className="ai-mode-pick" aria-labelledby="ai-mode-pick-title">
      <h3 id="ai-mode-pick-title">{t('aiModePickTitle')}</h3>
      <div className="ai-mode-cards" role="group" aria-label={t('aiModePickAria')}>
        {modes.map((mode) => {
          const text = MODE_TEXT[mode];
          if (!text) return null;
          return (
            <button key={mode} type="button" className="ai-mode-card" data-mode={mode}
              aria-describedby={`ai-mode-${mode}-desc ai-mode-${mode}-beta`} onClick={() => onPick(mode)}>
              <span className="ai-mode-icon" aria-hidden="true">{text.icon}</span>
              <b>{t(text.title)} <span className="ai-mode-tag">{t('aiModeBetaTag')}</span></b>
              <span id={`ai-mode-${mode}-desc`}>{t(text.desc)}</span>
              <small id={`ai-mode-${mode}-beta`}>{t(text.beta)}</small>
              {availability && availability[mode]!==true && <small>입력 준비 가능 · 생성 서버 준비 중</small>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** 고른 방식 이름표. LEGACY · 모르는 값이면 아무것도 그리지 않는다 (예전 화면이 그대로 보이게) */
export function AiModeBadge({ mode }) {
  const { t } = useI18n();
  if (!isV2Mode(mode)) return null;
  const text = MODE_TEXT[mode];
  return (
    <p className="ai-mode-badge" data-mode={mode}>
      <span aria-hidden="true">{text.icon}</span> {t('aiModeCurrent', { mode: t(text.title) })}
      {' '}<span className="ai-mode-tag">{t('aiModeBetaTag')}</span>
    </p>
  );
}

/** 그림판 / 사진 올리기 위의 줄: 지금 방식 · 베타 안내 · 방식 바꾸기 */
export function AiModeBar({ mode, onChange }) {
  const { t } = useI18n();
  if (!isV2Mode(mode)) return null;
  return (
    <div className="ai-mode-bar">
      <AiModeBadge mode={mode} />
      <small className="garage-note">{t(MODE_TEXT[mode].beta)}</small>
      <button type="button" className="btn" onClick={onChange}>{t('aiModeChange')}</button>
    </div>
  );
}

/** 실제 자동차: 사진 안내 (지원 형식 · 찍는 법) */
export function AiPhotoTips() {
  const { t } = useI18n();
  return (
    <div className="ai-photo-tips">
      <p className="garage-note">{t('aiModePhotoFormats', { formats: AI_RULES.formats })}</p>
      <b>{t('aiModePhotoTipsTitle')}</b>
      <ul>
        <li>{t('aiModePhotoTip1')}</li>
        <li>{t('aiModePhotoTip2')}</li>
        <li>{t('aiModePhotoTip3')}</li>
      </ul>
    </div>
  );
}

/** 실제 자동차: 그림판 자리에 놓는 빈 사진 칸 (누르면 파일 고르기) */
export function AiPhotoSlot({ side = false, onPick }) {
  const { t } = useI18n();
  return (
    <button type="button" className="ai-photo-slot" onClick={onPick}>
      <span aria-hidden="true">📷</span>
      <b>{side ? t('aiModePhotoUploadSide') : t('aiModePhotoUpload')}</b>
      <small>{t('aiModePhotoEmpty')}</small>
    </button>
  );
}
