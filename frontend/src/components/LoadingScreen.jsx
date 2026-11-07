import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';
import { sproutPose } from '../game/bootSprout.js';

// 처음 들어갈 때 로딩 화면: 하늘색 바탕 · 진행률만큼 자라는 새싹 (씨앗 → 떡잎 → 잎 → 꽃봉오리 → 꽃) · 노랑→주황 막대
//  로고 · 카드 · 자동차 없음 · 단계 문구와 퍼센트는 같은 크기 (2026-11-06)
//  진행률은 엔진이 실제로 받은 파일 · 끝낸 단계로 셈 (game/bootProgress.js) · 새싹 모양은 game/bootSprout.js
const STEP_KEY = { fonts: 'bootStepFonts', world: 'bootStepWorld', assets: 'bootStepAssets', save: 'bootStepSave', warm: 'bootStepWarm', ready: 'bootStepReady' };
const PETALS = [[0, -10.5], [10, -3.2], [6.2, 8.5], [-6.2, 8.5], [-10, -3.2]];
const SPARKS = ['M30 52 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3 Z', 'M128 40 l2.4 5.6 5.6 2.4 -5.6 2.4 -2.4 5.6 -2.4 -5.6 -5.6 -2.4 5.6 -2.4 Z', 'M122 92 l2 4.6 4.6 2 -4.6 2 -2 4.6 -2 -4.6 -4.6 -2 4.6 -2 Z'];
const LEAF_PAIRS = [
  ['M80 0 C68 0 60 -8 58 -16 C68 -16 78 -10 80 0 Z', 'M80 0 C92 0 100 -8 102 -16 C92 -16 82 -10 80 0 Z', '#8fd45a', '#7cc95a'],
  ['M80 0 C64 2 54 -8 52 -20 C66 -20 78 -12 80 0 Z', 'M80 0 C96 2 106 -8 108 -20 C94 -20 82 -12 80 0 Z', '#6fbf4a', '#5fae42'],
  ['M80 0 C68 1 62 -6 60 -14 C70 -14 78 -8 80 0 Z', 'M80 0 C92 1 98 -6 100 -14 C90 -14 82 -8 80 0 Z', '#8fd45a', '#7cc95a'],
];

function Sprout({ pct }) {
  const pose = sproutPose(pct / 100);
  const scale = (s) => ({ transform: `scale(${s})` });
  return (
    <svg className={`boot-sprout${pose.done ? ' done' : ''}`} viewBox="0 0 160 160" aria-hidden="true">
      <ellipse cx="80" cy="136" rx="52" ry="13" fill="#c99a69" />
      <ellipse cx="80" cy="131" rx="44" ry="9" fill="#b98a5c" />
      <ellipse cx="80" cy="129" rx="36" ry="6" fill="#a8794e" />
      <circle cx="48" cy="137" r="2.4" fill="#e3c8a2" /><circle cx="111" cy="139" r="2" fill="#e3c8a2" /><circle cx="98" cy="134" r="1.6" fill="#8f6640" />
      <g className="boot-seed" style={scale(pose.seed)}>
        <ellipse cx="80" cy="126" rx="7" ry="5" fill="#8a5a32" />
        <path d="M76 124 Q80 121 84 124" stroke="#c99462" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      </g>
      <g className="boot-sway">
        {pose.stem && <path d={pose.stem} stroke="#5aa83c" strokeWidth="5" fill="none" strokeLinecap="round" />}
        {pose.leaves.map((leaf, i) => leaf.s > 0 && (
          <g key={i} transform={`translate(0 ${leaf.y})`}>
            <path className="boot-leaf l" d={LEAF_PAIRS[i][0]} fill={LEAF_PAIRS[i][2]} style={scale(leaf.s)} />
            <path className="boot-leaf r" d={LEAF_PAIRS[i][1]} fill={LEAF_PAIRS[i][3]} style={scale(leaf.s)} />
          </g>
        ))}
        <g transform={`translate(80 ${pose.tipY})`}>
          {pose.bud > 0 && <g className="boot-bloom" style={scale(pose.bud)}>
            <ellipse cx="0" cy="-6" rx="6" ry="8" fill="#ff8fb1" /><path d="M-6 -2 Q0 4 6 -2 L4 2 Q0 6 -4 2 Z" fill="#5aa83c" />
          </g>}
          {pose.bloom > 0 && <g className="boot-bloom" style={scale(pose.bloom)}>
            {PETALS.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="8" fill={i % 2 ? '#ffa7c1' : '#ff8fb1'} />)}
            <circle r="6" fill="#ffd23f" /><circle cx="-1.6" cy="-1.6" r="1.8" fill="#fff3b0" />
          </g>}
        </g>
      </g>
      <g fill="#ffd23f">{SPARKS.map((d) => <path key={d} className="boot-spark" d={d} />)}</g>
    </svg>
  );
}

export default function LoadingScreen({ error }) {
  const boot = useUi((s) => s.boot);
  const { t } = useI18n();
  const pct = Math.round(boot?.pct ?? 0);
  const step = STEP_KEY[boot?.step] || 'bootStepFonts';
  return (
    <div id="loading" className={error ? 'boot-error' : ''} role="status" aria-live="polite">
      {error ? <p className="boot-error-text">{error}</p> : <>
        <Sprout pct={pct} />
        <div className="boot-box">
          <div className="boot-bar" style={{ '--p': pct / 100 }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('loading')}>
            <i />
          </div>
          <div className="boot-info">
            <span className="boot-step">{t(step)}</span>
            <b className="boot-pct">{pct}%</b>
          </div>
        </div>
      </>}
    </div>
  );
}
