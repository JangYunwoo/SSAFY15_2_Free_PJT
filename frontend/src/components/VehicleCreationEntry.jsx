import { useEffect, useRef } from 'react';
import { aiCard, customizeCard, MODE } from '../vehicle/creationFlow.js';

// 내 자동차 만들기 첫 화면: 두 방식 중 하나를 고른다 (차고 "만드는 방식" 탭)
//  - AI 카드: 서버가 정한 비용 · 예상 시간 · 이미지가 필요하다는 안내. AI 를 못 쓰면 누를 수 없고 이유를 보여 줌
//  - 꾸미기 카드: AI 없이 바로. 꾸밀 차가 없으면 기본 차를 무료로 받는 길로 안내
//  막힌 카드도 aria-disabled 로 두어 Tab 으로 닿고 이유를 읽을 수 있게 한다
export default function VehicleCreationEntry({ options, coins, vehicles, onPick }) {
  const ai = aiCard(options, coins);
  const custom = customizeCard(vehicles);
  const first = useRef(null);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);

  const pickAi = () => { if (!ai.disabled) onPick(MODE.AI); };

  return (
    <div className="garage-body vce">
      <h3 className="vce-lead" id="vce-lead">어떤 방법으로 만들까요?</h3>
      <div className="vce-cards" role="group" aria-labelledby="vce-lead">
        <button ref={first} type="button" className={`vce-card${ai.disabled ? ' off' : ''}`} aria-disabled={ai.disabled}
          aria-describedby="vce-ai-desc" onClick={pickAi}>
          <span className="vce-icon" aria-hidden="true">✨</span>
          <b>AI로 새 자동차 만들기</b>
          <span id="vce-ai-desc" className="vce-desc">
            <span>자동차 그림이나 사진 한 장으로 새 3D 자동차를 만들어요.</span>
            <span className="vce-facts">
              <span>💰 {ai.cost == null ? '비용 확인 중…' : ai.cost === 0 ? '무료' : `${ai.cost.toLocaleString()} 벨 (실패하거나 취소하면 돌려드려요)`}</span>
              <span>⏱ {ai.time ? `${ai.time} 걸려요` : '예상 시간 확인 중…'}</span>
              <span>🖼 옆에서 본 자동차 그림이나 사진이 필요해요</span>
            </span>
            {ai.state === 'loading' && <span className="vce-status">AI 제작 서버 상태를 확인하는 중…</span>}
            {ai.state === 'offline' && <span className="vce-status warn" role="status">⚠️ 지금은 AI 제작 서버가 쉬고 있어요. 기존 자동차 꾸미기는 바로 할 수 있어요.</span>}
            {ai.short && <span className="vce-status">벨이 {(ai.cost - coins).toLocaleString()} 모자라요. 그림은 먼저 준비할 수 있어요.</span>}
          </span>
        </button>

        <button type="button" className="vce-card" aria-describedby="vce-custom-desc" onClick={() => onPick(MODE.CUSTOMIZE)}>
          <span className="vce-icon" aria-hidden="true">🎨</span>
          <b>기존 자동차 꾸미기</b>
          <span id="vce-custom-desc" className="vce-desc">
            <span>가진 차의 색과 스티커를 바꿔요. AI 생성이 필요 없어서 바로 시작해요.</span>
            <span className="vce-facts">
              <span>💰 무료</span>
              <span>⏱ 기다리지 않아요</span>
              {custom.state === 'grant' && <span>🎁 꾸밀 차가 없으면 기본 차를 무료로 받아요</span>}
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}
