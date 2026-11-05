import { useState } from 'react';
import { useUi } from '../game/ui.js';
import { openReport } from '../game/reportTarget.js';
import Portrait from './Portrait.jsx';
import { useI18n } from '../i18n.js';

const statusKey = (prefix, status) => `${prefix}${status ? `${status[0].toUpperCase()}${status.slice(1)}` : 'Connecting'}`;

// 👥 같은 섬 주민 수 · 누르면 누가 어디 있는지 · 🎙️ 보이스를 켰으면 말하는 중 표시와 개별 음소거
export default function ResidentsPanel({ engine }) {
  const { t } = useI18n();
  const net = useUi((s) => s.net);
  const residents = useUi((s) => s.residents);
  const voice = useUi((s) => s.voice);
  const myLook = useUi((s) => s.player?.look);
  const [open, setOpen] = useState(false);
  const online = net.status === 'online';
  const voiceOn = voice.status !== 'off';
  return (
    <div className="residents-anchor">
      <button type="button" className={`pill btn-pill${online ? '' : ' muted'}`} title={t(statusKey('residentsTitle', net.status))}
        onClick={() => online && setOpen((o) => !o)} aria-expanded={open && online}>
        👥 {online ? t('residentsCount', { count: net.count }) : t(statusKey('residentsStatus', net.status))}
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
                  <b>{r.name}{r.me && <small> ({t('dialogMe')})</small>}{voiceOn && speaking && <em className="voice-speaking" role="img" aria-label={t('voiceTalkingPlain')} title={t('voiceTalkingPlain')}>🔊</em>}</b>
                  <span>{r.where}</span>
                  {/* 목록 열기·닫기 버튼과 따로: 클릭이 위로 번지지 않게 */}
                  {!r.me && r.member && (
                    <button type="button" className="resident-report" aria-label={t('residentReportAria', { name: r.name })} title={t('residentReport')}
                      onClick={(e) => { e.stopPropagation(); openReport(r.id, r.name); }}>🚩</button>
                  )}
                  {voiceOn && !r.me && r.vk && (
                    <button type="button" className={`voice-mute${muted ? ' on' : ''}`} aria-pressed={muted}
                      aria-label={t(muted ? 'residentUnmuteAria' : 'residentMuteAria', { name: r.name })} title={t(muted ? 'residentUnmute' : 'residentMute')}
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
