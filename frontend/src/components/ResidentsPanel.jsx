import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { openReport } from '../game/reportTarget.js';
import Portrait from './Portrait.jsx';
import { useI18n } from '../i18n.js';
import { localizeZone } from '../i18n/content.js';

// 날짜 카드 한 줄에 들어가는 짧은 상태 (긴 설명은 STATUS_TITLE · 마우스를 올리면) — 번역 키
const CHIP = { off: 'residentsChipOff', connecting: 'residentsChipConnecting', offline: 'residentsChipOffline', kicked: 'residentsChipKicked', away: 'residentsChipAway' };
const STATUS_TITLE = { off: 'residentsTitleOff', offline: 'residentsTitleOffline', kicked: 'residentsTitleKicked', away: 'residentsTitleAway' };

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
//  시트는 밖을 누르거나 Esc 로 닫힘 · onOpenChange 로 카드 모서리를 폄
export default function ResidentsPanel({ onOpenChange }) {
  const { t, tn, language } = useI18n();
  const net = useUi((s) => s.net);
  const residents = useUi((s) => s.residents);
  const myLook = useUi((s) => s.player?.look);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false); // 닫히는 애니메이션 동안만 시트를 남겨 둠
  const root = useRef(null);
  const online = net.status === 'online';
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
      <button type="button" className={`residents-chip${online ? '' : ' muted'}`} title={t(STATUS_TITLE[net.status] || 'residentsTitleOnline')}
        onClick={() => { if (!online) return; if (open) close(); else { setClosing(false); setOpen(true); } }} aria-expanded={shown} aria-controls="residents">
        <ResidentsIcon />
        {online ? <span>{tn('residents', net.count)}</span> : <span>{t(CHIP[net.status] || 'residentsChipConnecting')}</span>}
      </button>
      {(shown || (closing && online)) && (
        <div id="residents" className={`residents-sheet${shown ? '' : ' closing'}`} role="region" aria-label={t('residentsSheetTitle')}>
          <h3>{t('residentsSheetTitle')}</h3>
          <ul>
            {residents.map((r) => {
              return (
                <li key={r.id} className={r.me ? 'me' : ''}>
                  {/* 프로필 얼굴 (꾸민 모습 그대로) · 생김새를 모르면 윗옷 색 점 */}
                  {(r.me ? myLook : r.look) ? <Portrait look={r.me ? myLook : r.look} size={28} className="resident-face" /> : <i style={{ background: r.shirt || 'var(--accent)' }} />}
                  <b>{r.name}{r.me && <small>{t('residentsMe')}</small>}</b>
                  <span>{localizeZone(r.where, language)}</span>
                  {/* 목록 열기·닫기 버튼과 따로: 클릭이 위로 번지지 않게 */}
                  {!r.me && r.member && (
                    <button type="button" className="resident-report" aria-label={t('residentReportAria', { name: r.name })} title={t('residentReport')}
                      onClick={(e) => { e.stopPropagation(); openReport(r.id, r.name); }}>🚩</button>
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
