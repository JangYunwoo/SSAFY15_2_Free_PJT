import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';

// 택시 이동 화면: 노란 택시(옆모습)가 오른쪽으로 달림 — 바퀴가 돌고 도로 줄 · 뒤 건물들이 왼쪽으로 지나감
const Wheel = ({ x }) => (
  <g transform={`translate(${x} 62)`}>
    <g className="cab-wheel">
      <circle r="11" fill="#2b2b33" />
      <circle r="5.5" fill="#d9dde3" />
      <path d="M0 -5.5V5.5M-5.5 0H5.5" stroke="#8a9099" strokeWidth="1.6" />
    </g>
  </g>
);
// 뒤 건물 한 토막 (폭 320 · 이어 붙여 돌림) — [x, 위, 폭, 색]
const BLOCKS = [[10, 26, 34, '#7a6a9a'], [52, 6, 28, '#8d7cae'], [88, 34, 46, '#6f5f8f'], [146, 16, 30, '#8d7cae'], [184, 40, 40, '#7a6a9a'], [232, 0, 24, '#6f5f8f'], [264, 30, 52, '#8d7cae']];
const Skyline = () => (
  <svg viewBox="0 0 320 74" width="320" height="74">
    {BLOCKS.map(([x, y, w, c]) => (
      <g key={x}>
        <rect x={x} y={y} width={w} height={74 - y} fill={c} />
        {Array.from({ length: Math.floor((70 - y) / 12) }, (_, r) => <rect key={r} x={x + 6} y={y + 8 + r * 12} width={w - 12} height="4" fill="#ffe7a8" opacity=".55" />)}
      </g>
    ))}
  </svg>
);
export function CabRoad() {
  return (
    <div className="cab-road" aria-hidden="true">
      <div className="cab-city">{[0, 1, 2, 3].map((i) => <Skyline key={i} />)}</div>
      <div className="cab-lane" />
      <svg className="cab-car" viewBox="0 0 160 76" width="176" height="84">
        <ellipse cx="80" cy="72" rx="66" ry="4" fill="rgba(0,0,0,.28)" />
        {/* 지붕 TAXI 표시등 */}
        <rect x="64" y="2" width="30" height="11" rx="3" fill="#fff6c8" stroke="#3a2f1a" strokeWidth="2" />
        <text x="79" y="10.5" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#3a2f1a">TAXI</text>
        {/* 몸통 · 창 */}
        <path d="M40 30 L54 14 H104 L122 30 H140 Q150 30 150 40 V56 Q150 62 144 62 H16 Q10 62 10 56 V42 Q10 30 22 30 Z" fill="#ffd23f" stroke="#3a2f1a" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M48 30 L58 18 H78 V30 Z M84 30 V18 H101 L114 30 Z" fill="#9fd6f2" stroke="#3a2f1a" strokeWidth="2" strokeLinejoin="round" />
        {/* 체크 띠 · 문 선 · 손잡이 */}
        <g fill="#3a2f1a">{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => <rect key={i} x={24 + i * 9} y={i % 2 ? 41 : 45} width="4.5" height="4" />)}</g>
        <path d="M81 31 V58" stroke="#c9a21f" strokeWidth="1.6" />
        <rect x="68" y="35" width="7" height="2.4" rx="1" fill="#3a2f1a" /><rect x="99" y="35" width="7" height="2.4" rx="1" fill="#3a2f1a" />
        {/* 앞 · 뒤 등 */}
        <rect x="143" y="36" width="6" height="6" rx="1.5" fill="#fff3a8" stroke="#3a2f1a" strokeWidth="1.5" />
        <rect x="11" y="36" width="5" height="6" rx="1.5" fill="#ff6b5b" stroke="#3a2f1a" strokeWidth="1.5" />
        <Wheel x={38} /><Wheel x={122} />
      </svg>
    </div>
  );
}

// 알림 말풍선 · 지하철/택시 이동 화면
export default function Overlays() {
  // 완료 카드(QuestComplete · 미션 완료!)가 떠 있는 동안은 네이비 한 줄 알림을 숨김 (같은 소식을 두 번 · 카드 위에 겹쳐 보였음)
  const { t: tr } = useI18n();
  const t = useUi((s) => (s.questDone ? null : s.toast));
  const tv = useUi((s) => s.travel);
  const casino = useUi((s) => s.casinoAnnouncement);
  return (
    <>
      {t && <div id="toast" key={t.id}>{t.msg}</div>}
      {casino && <div id="casinoAnnouncement" key={casino.id} role="status">{tr('overlayJackpot', { name: casino.name, amount: casino.payout.toLocaleString() })}</div>}
      {tv && (
        <div id="travel" className={tv.kind === 'cab' ? 'cab' : ''}>
          {tv.kind === 'cab' ? <CabRoad /> : <div className="travel-tunnel"><div className="travel-train"><i /><i /><i /></div></div>}
          <div className="travel-text">
            {tv.kind === 'subway' && <span className="line2-badge">2</span>} {tv.title}<br /><small>{tv.sub}</small>
          </div>
        </div>
      )}
    </>
  );
}
