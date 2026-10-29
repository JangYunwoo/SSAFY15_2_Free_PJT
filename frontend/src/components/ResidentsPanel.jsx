import { useState } from 'react';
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
const STATUS_TITLE = {
  off: '회원용 실시간 연결은 아직 준비 중이에요',
  offline: '서버에 연결하지 못해서 다른 주민이 안 보여요. 잠시 후 다시 연결해요',
  kicked: '다른 창에서 같은 주민으로 들어왔거나 섬이 꽉 찼어요. 새로고침하면 다시 들어가요',
  away: '탭을 오래 비워서 섬에서 잠깐 나왔어요. 이 화면으로 돌아오면 다시 들어가요',
};

// 👥 같은 섬 주민 수 · 누르면 누가 어디 있는지 · 🎙️ 보이스를 켰으면 말하는 중 표시와 개별 음소거
export default function ResidentsPanel({ engine }) {
  const net = useUi((s) => s.net);
  const residents = useUi((s) => s.residents);
  const voice = useUi((s) => s.voice);
  const myLook = useUi((s) => s.player?.look);
  const [open, setOpen] = useState(false);
  const online = net.status === 'online';
  const voiceOn = voice.status !== 'off';
  return (
    <div className="residents-anchor">
      <button type="button" className={`pill btn-pill${online ? '' : ' muted'}`} title={STATUS_TITLE[net.status] || '같은 섬에 있는 주민'}
        onClick={() => online && setOpen((o) => !o)} aria-expanded={open && online}>
        👥 {online ? <>주민 <b>{net.count}</b>명</> : STATUS[net.status] || '연결 중…'}
      </button>
      {open && online && (
        <div id="residents" className="panel small">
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
    </div>
  );
}
