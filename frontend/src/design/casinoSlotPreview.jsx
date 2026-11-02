import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SlotMachineView } from '../components/SlotMachinePanel.jsx';
import { createCasinoSlotSession } from '../game/casinoSlotSession.js';
import './casinoSlotPreview.css';

const candidates = [
  { id: 'A', title: '클래식 3릴', description: '첫째, 둘째, 셋째 릴이 짧은 간격으로 멈춰요. 비용과 결과를 원판 옆에서 읽을 수 있어요.', note: '추천 · 약 1.8초의 순차 감속' },
  { id: 'B', title: '무대형 큰 릴', description: '큰 릴을 위에 두고 결과를 아래에 모아요. 릴을 자세히 볼 수 있지만 세로 공간과 시간이 더 들어요.', note: '큰 화면 · 약 2.4초' },
  { id: 'C', title: '컴팩트 빠른 연출', description: '좁은 패널과 짧은 감속으로 빠르게 확인해요. 한 화면에 들어오지만 슬롯 기계의 존재감은 줄어들어요.', note: '짧은 확인 · 약 1.1초' },
];

function Preview({ variant }) {
  const [state, setState] = useState({ kind: 'slot', phase: 'READY', loading: true, reels: [7, 7, 7] });
  const session = useMemo(() => {
    let balance = 5000, sequence = 0, lastSpin = null, operation = 0;
    const results = new Map();
    const memory = { key: null, get() { return this.key; }, set(value) { this.key = value; } };
    return createCasinoSlotSession({
      pending: memory, newKey: () => `slot-preview-${variant}-${++operation}`, onState: setState,
      client: {
        status: async () => ({ currency: 'CASINO_CHIP', wager: 1, jackpot: 100, symbolCount: 10, chipBalance: balance, lastSpin }),
        spin: async (key) => {
          await new Promise((resolve) => setTimeout(resolve, 250));
          if (results.has(key)) return results.get(key);
          const reels = sequence++ % 2 === 0 ? [7, 7, 7] : [2, 4, 1];
          const payout = reels.every((digit) => digit === 7) ? 100 : 0;
          balance += payout - 1;
          lastSpin = { currency: 'CASINO_CHIP', spinId: key, operationId: key, idempotencyKey: key, reels, wager: 1, payout, chipBalance: balance, createdAt: new Date().toISOString() };
          results.set(key, lastSpin); return lastSpin;
        },
      },
    });
  }, [variant]);
  useEffect(() => { void session.open(); return () => session.close(); }, [session]);
  const engine = useMemo(() => ({ spinCasino: () => session.spin(), revealCasinoSpin: (id) => session.reveal(id), refreshCasinoSlot: () => session.open() }), [session]);
  useEffect(() => { window.__slotPreview = { session, engine, variant, get state() { return session.state; } }; }, [session, engine, variant]);
  return <SlotMachineView state={state} engine={engine} variant={variant} embedded silent />;
}

function App() {
  const [variant, setVariant] = useState('A');
  const chosen = candidates.find((item) => item.id === variant);
  return <><header className="slot-preview-header"><div><span>CRIMSON CASINO · DESIGN STUDY</span><h1>777 슬롯머신</h1><p>같은 게임 규칙을 다른 크기와 감속으로 비교합니다.</p></div><a href="/">실제 게임 열기 ↗</a></header>
    <div className="slot-preview-warning" role="note">테스트 칩 시연입니다. 실제 지갑과 연결되지 않아요. 후보마다 첫 스핀은 777, 다음 스핀은 미당첨 결과를 보여 줍니다.</div>
    <nav className="slot-preview-tabs" aria-label="슬롯 UI 후보">{candidates.map((item) => <button type="button" key={item.id} data-candidate={item.id} aria-pressed={variant === item.id} onClick={() => setVariant(item.id)}><b>{item.id}</b><span>{item.title}<small>{item.note}</small></span></button>)}</nav>
    <main className={`slot-preview-main candidate-${variant}`}><div className="slot-preview-caption"><strong>{variant}. {chosen.title}</strong><p>{chosen.description}</p></div><Preview key={variant} variant={variant} /></main>
    <footer className="slot-preview-references"><p>A를 실제 게임에 적용합니다. 기존 기계의 3개 릴을 유지하고 1칩 비용·100칩 지급·순이익을 나란히 보여 줍니다.</p><p>연출은 릴 안에서만 움직입니다. 배경이나 화면은 흔들지 않으며, 애니메이션을 끄면 서버 숫자를 바로 확인할 수 있습니다.</p><a href="https://fluent2.microsoft.design/motion">Fluent motion</a><a href="https://learn.microsoft.com/en-us/xbox/accessibility/xbox-accessibility-guidelines/117">Xbox 접근성 117</a></footer></>;
}
createRoot(document.querySelector('#root')).render(<App />);
