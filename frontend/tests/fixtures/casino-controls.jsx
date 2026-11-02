import React from 'react';
import {createRoot} from 'react-dom/client';
import '../../src/styles/casino-lounge.css';
import '../../src/styles/casino-obsidian.css';
import '../../src/styles/rouletteFloor.css';
import '../../src/styles/casinoSlot.css';
import '../../src/styles/blackjack.css';
import '../../src/styles/poker.css';
import '../../src/styles/roulette.css';
import '../../src/styles/casino-controls.css';

const families=[
  ['카지노 라운지','casino-lounge','cl-start'],
  ['공용 룰렛','floor-roulette-panel','floor-roulette-bet'],
  ['슬롯머신','slot-panel','slot-spin'],
  ['칩 환전','casino-exchange','casino-exchange-button'],
  ['블랙잭','blackjack-panel','primary'],
  ['텍사스 홀덤','poker-panel','primary'],
  ['룰렛 친구방','roulette-panel','primary'],
  ['카지노 이용 안내','casino-tutorial','primary'],
];
function Study(){return <><style>{`
body{margin:0;padding:24px;background:#19141b;color:#f5dfb9;font-family:Jua,sans-serif}h1{font-weight:400}.fixture-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:18px}.fixture-grid>.casino-enamel-ui{position:relative!important;inset:auto!important;transform:none!important;width:auto!important;height:auto!important;max-height:none!important;min-height:0!important;overflow:visible!important;display:block!important;padding:20px!important;border:1px solid #99704e!important;border-radius:12px!important;background:#29171e!important;z-index:auto!important}.fixture-row{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0}.fixture-row button{padding:10px 14px}.fixture-grid .cl-chip{width:58px!important;height:58px!important;min-height:58px!important;border-radius:50%!important}.fixture-grid h2{font-size:22px}.fixture-grid input{width:110px}.market-tutorial{font-family:serif;border:1px solid;padding:12px;margin:20px 0}.market-tutorial button{font-family:serif}.fixture-grid .casino-tutorial-text{min-height:140px;text-align:left;background:transparent;border:none;color:inherit;width:100%}
`}</style><h1>B · 버건디 에나멜 / 동글서울 폰트</h1><p>실제 공유 CSS를 사용하는 버튼 검토 화면입니다. 지갑과 연결되지 않습니다.</p><main className="fixture-grid">{families.map(([name,root,primary])=><section key={root} className={`${root} casino-enamel-ui`} data-family={root}><h2>{name}</h2><div className="fixture-row"><button className={primary}>베팅 확정</button><button>되돌리기</button><button disabled>처리 중…</button><button aria-label="닫기">×</button></div><div className="fixture-row"><button className="cl-chip chip-0 selected" aria-pressed="true">100<b>✓</b></button><button className="cl-bet red">빨강</button><button className="cl-bet black">검정</button><button className="cl-bet green">0</button></div><div className="fixture-row"><label>칩 수량 <input type="number" defaultValue="100"/></label></div>{root==='casino-tutorial'&&<button className="casino-tutorial-text">게임 방법 안내입니다. 눌러서 다음 문장으로 진행합니다.</button>}</section>)}</main><section className="market-tutorial" data-negative-control><p>일반 상점 안내는 카지노 디자인 적용 대상이 아닙니다.</p><button>상점 안내 유지</button></section></>}
createRoot(document.getElementById('root')).render(<Study/>);
