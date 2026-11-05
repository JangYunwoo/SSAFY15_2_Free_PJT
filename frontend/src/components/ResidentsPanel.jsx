import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { openReport } from '../game/reportTarget.js';
import Portrait from './Portrait.jsx';

const STATUS = {
  off: '멀티플레이 준비 중',
  connecting: '연결 중…',
  offline: '혼자 노는 중',
  kicked: '연결 끊김',
  away: '💤 자리 비움',
};
// 날짜 카드 한 줄에 들어가는 짧은 상태 (긴 설명은 STATUS_TITLE · 마우스를 올리면)
const CHIP = { off: '준비 중', connecting: '연결 중…', offline: '혼자', kicked: '끊김', away: '💤 자리 비움' };
const STATUS_TITLE = {
  off: '회원용 실시간 연결은 아직 준비 중이에요',
  offline: '서버에 연결하지 못해서 다른 주민이 안 보여요. 잠시 후 다시 연결해요',
  kicked: '다른 창에서 같은 주민으로 들어왔거나 섬이 꽉 찼어요. 새로고침하면 다시 들어가요',
  away: '탭을 오래 비워서 섬에서 잠깐 나왔어요. 이 화면으로 돌아오면 다시 들어가요',
};

// 주민 아이콘 (동글서울 그림체: 동전처럼 납작한 채움 + 진한 테두리) · 뒤에 분홍 주민, 앞에 초록 주민
function ResidentsIcon() {
  return (
    <svg className="residents-ico" viewBox="0 0 24 20" width="22" height="18" aria-hidden="true">
      <g className="back"><circle cx="16" cy="5.6" r="3.6" /><path d="M9.6 17.4c0-4.1 2.9-6.6 6.4-6.6s6.4 2.5 6.4 6.6z" /></g>
      <g className="front"><circle cx="8.6" cy="7" r="4" /><path d="M1.6 19c0-4.4 3.1-7.2 7-7.2s7 2.8 7 7.2z" /></g>
    </svg>
  );
}

// 👥 같은 섬 주민 수 (왼쪽 위 날짜 카드 아랫줄 오른쪽 · WorldHud #zoneP) · 누르면 카드 밑에 이어 붙은 시트로 누가 어디 있는지
//  🎙️ 보이스를 켰으면 말하는 중 표시와 개별 음소거 · 시트는 밖을 누르거나 Esc 로 닫힘 · onOpenChange 로 카드 모서리를 폄
export default function ResidentsPanel({ engine, onOpenChange }) {
  const net = useUi((s) => s.net);
  const residents = useUi((s) => s.residents);
  const voice = useUi((s) => s.voice);
  const myLook = useUi((s) => s.player?.look);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false); // 닫히는 애니메이션 동안만 시트를 남겨 둠
  const root = useRef(null);
  const online = net.status === 'online';
  const voiceOn = voice.status !== 'off';
  const shown = open && online;
  useEffect(() => { onOpenChange?.(shown || closing); }, [shown, closing, onOpenChange]);
  const close = () => { setOpen(false); setClosing(true); }; // 열려 있을 때만 불림 (칩 · 밖 누르기 · Esc)
  useEffect(() => {
    if (!closing) return undefined;
    const motion = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const done = setTimeout(() => setClosing(false), motion ? 160 : 0); // CSS residents-sheet-out 140ms
    return () => clearTimeout(done);
  }, [closing]);
  useEffect(() => {
    if (!shown) return undefined;
    const card = () => root.current?.closest('.hud-where') || root.current;
    const away = (e) => { if (!card()?.contains(e.target)) close(); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); };
  }, [shown]);
  return (
    <span className="residents-anchor" ref={root}>
      <button type="button" className={`residents-chip${online ? '' : ' muted'}`} title={STATUS_TITLE[net.status] || '같은 섬에 있는 주민'}
        onClick={() => { if (!online) return; if (open) close(); else { setClosing(false); setOpen(true); } }} aria-expanded={shown} aria-controls="residents">
        <ResidentsIcon />
        {online ? <span>주민 <b>{net.count}</b>명</span> : <span>{CHIP[net.status] || '연결 중…'}</span>}
      </button>
      {(shown || (closing && online)) && (
        <div id="residents" className={`residents-sheet${shown ? '' : ' closing'}`} role="region" aria-label="같은 섬 주민들">
          <h3>같은 섬 주민들</h3>
          <ul>
            {residents.map((r) => {
              const speaking = r.me ? voice.talking : !!r.vk && voice.speaking.includes(r.vk);
              const muted = !!r.vk && voice.muted.includes(r.vk);
              return (
                <li key={r.id} className={`${r.me ? 'me' : ''}${speaking ? ' speaking' : ''}`}>
                  {/* 프로필 얼굴 (꾸민 모습 그대로) · 생김새를 모르면 윗옷 색 점 */}
                  {(r.me ? myLook : r.look) ? <Portrait look={r.me ? myLook : r.look} size={28} className="resident-face" /> : <i style={{ background: r.shirt || 'var(--accent)' }} />}
                  <b>{r.name}{r.me && <small> (나)</small>}{voiceOn && speaking && <em className="voice-speaking" role="img" aria-label="말하는 중" title="말하는 중">🔊</em>}</b>
                  <span>{r.where}</span>
                  {/* 목록 열기·닫기 버튼과 따로: 클릭이 위로 번지지 않게 */}
                  {!r.me && r.member && (
                    <button type="button" className="resident-report" aria-label={`${r.name} 신고`} title="이 주민 신고"
                      onClick={(e) => { e.stopPropagation(); openReport(r.id, r.name); }}>🚩</button>
                  )}
                  {voiceOn && !r.me && r.vk && (
                    <button type="button" className={`voice-mute${muted ? ' on' : ''}`} aria-pressed={muted}
                      aria-label={muted ? `${r.name} 음소거 풀기` : `${r.name} 음소거`} title={muted ? '이 주민 소리 다시 듣기' : '이 주민 소리 끄기'}
                      onClick={(e) => { e.stopPropagation(); engine?.voiceMute(r.vk, !muted); }}>
                      {muted ? '🔇' : '🔈'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </span>
  );
}
