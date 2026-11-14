import { useEffect, useRef } from 'react';
import { aiCard, customizeCard, MODE } from '../vehicle/creationFlow.js';
import { useI18n } from '../i18n.js';

// 내 자동차 만들기 첫 화면: 두 방식 중 하나를 고른다 (차고 "만드는 방식" 탭)
//  - AI 카드: 서버가 정한 비용 · 예상 시간 · 이미지가 필요하다는 안내. AI 를 못 쓰면 누를 수 없고 이유를 보여 줌
//  - 꾸미기 카드: AI 없이 바로. 꾸밀 차가 없으면 기본 차를 무료로 받는 길로 안내
//  막힌 카드도 aria-disabled 로 두어 Tab 으로 닿고 이유를 읽을 수 있게 한다
export default function VehicleCreationEntry({ options, coins, vehicles, onPick }) {
  const { t, formatNumber } = useI18n();
  const ai = aiCard(options, coins);
  const custom = customizeCard(vehicles);
  const first = useRef(null);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);

  const pickAi = () => { if (!ai.disabled) onPick(MODE.AI); };

  return (
    <div className="garage-body vce">
      <h3 className="vce-lead" id="vce-lead">{t('vehicleCreationMethod')}</h3>
      <div className="vce-cards" role="group" aria-labelledby="vce-lead">
        <button ref={first} type="button" className={`vce-card${ai.disabled ? ' off' : ''}`} aria-disabled={ai.disabled}
          aria-describedby="vce-ai-desc" onClick={pickAi}>
          <span className="vce-icon" aria-hidden="true">✨</span>
          <b>{t('vehicleCreateWithAi')}</b>
          <span id="vce-ai-desc" className="vce-desc">
            <span>{t('vehicleCreateWithAiDescription')}</span>
            <span className="vce-facts">
              <span>💰 {ai.cost == null ? t('vehicleCostLoading') : ai.cost === 0 ? t('vehicleFree') : t('vehicleAiCostRefundable', { amount: formatNumber(ai.cost) })}</span>
              <span>⏱ {ai.time ? t('vehicleEstimatedTime', { time: ai.time }) : t('vehicleTimeLoading')}</span>
              <span>🖼 {t('vehicleSideImageRequired')}</span>
            </span>
            {ai.state === 'loading' && <span className="vce-status">{t('vehicleAiServerChecking')}</span>}
            {ai.state === 'offline' && <span className="vce-status warn" role="status">{t('vehicleAiServerOffline')}</span>}
            {ai.preparationOnly && <span className="vce-status">이미지 준비·가능한 보정만 할 수 있습니다. 생성 접수는 서버가 준비된 뒤 가능합니다.</span>}
            {ai.short && <span className="vce-status">{t('vehicleNyangShort', { amount: formatNumber(ai.cost - coins) })}</span>}
          </span>
        </button>

        <button type="button" className="vce-card" aria-describedby="vce-custom-desc" onClick={() => onPick(MODE.CUSTOMIZE)}>
          <span className="vce-icon" aria-hidden="true">🎨</span>
          <b>{t('vehicleCustomizeExisting')}</b>
          <span id="vce-custom-desc" className="vce-desc">
            <span>{t('vehicleCustomizeExistingDescription')}</span>
            <span className="vce-facts">
              <span>💰 {t('vehicleFree')}</span>
              <span>⏱ {t('vehicleNoWait')}</span>
              {custom.state === 'grant' && <span>{t('vehicleFreeStarterCar')}</span>}
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}
