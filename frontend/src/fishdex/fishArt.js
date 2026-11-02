// 물고기 그림 · 포획 카드 — 우리 게임 UI 결(크림 패널 · 갈색 잉크 테두리 · 둥근 스티커 · 주황 포인트)에 맞춘 2D 물고기.
//  체형 경로는 fishSilhouette.js (옆모습 fishSilhouette · 앞모습 fishFront), 여기서는 색 · 선 · 무늬 · 등급 반짝이를 입힌다.
//  색: 등 = back(진함) · 옆 = base(어종 color) · 배 = belly(크림) — 3D(caughtFishMesh.js)도 같은 값을 쓴다.
//  React 없이 SVG 문자열을 만든다 (필드 낚시 HUD 는 DOM 문자열, 도감 · 가방은 같은 값을 React 로 그림).
import { familyOf, fishFront, fishSilhouette } from './fishSilhouette.js';
import { GRADE_COLOR, GRADE_LABEL, SIZE_LABEL } from './fishDexView.js';

export const FISH_VIEWS = [{ id: 'side', label: '옆모습' }, { id: 'front', label: '앞모습' }];

const INK = '#4a3520';      // 우리 UI 잉크(--fg #6B4F2E)보다 한 톤 진한 갈색
const CREAM = '#fffaea';    // --panel
const BLUSH = '#ff8fa3';    // --pink
const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#7a8b99');
const mix = (a, b, k) => {
  const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [p(hex(a)), p(hex(b))];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
};

/** 물고기 한 마리의 색 · 모양 (도감 · 가방 · 포획 카드 · 3D 공통) */
export function fishArt(fish) {
  const base = hex(fish?.color);
  return {
    shape: fishSilhouette(fish?.shape),
    base,
    back: mix(base, '#2e2218', 0.3),    // 등 쪽 (따뜻한 그늘)
    belly: mix(base, CREAM, 0.6),       // 배 쪽 (크림)
    line: mix(base, INK, 0.62),         // 테두리 (갈색 잉크)
    fin: mix(base, CREAM, 0.3),         // 지느러미 (조금 밝게)
    mouth: mix(base, '#3a1f18', 0.65),
  };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeId = (id) => String(id ?? 'fish').replace(/[^a-zA-Z0-9_-]/g, '_');
const gradeOf = (fish) => (fish?.grade && GRADE_COLOR[fish.grade] ? fish.grade : null);

// 등급 반짝이 (UI 등급 배지 색). S+ 3개 · S 2개 · A 1개
const SPARKLES = { 'S+': 3, S: 2, A: 1 };
function sparkles(grade, spots) {
  const n = SPARKLES[grade] || 0;
  if (!n) return '';
  const c = GRADE_COLOR[grade];
  return spots.slice(0, n).map(([x, y, s]) => `<path class="fish-sparkle" d="M${x} ${y - s} Q${x + s * 0.18} ${y - s * 0.18} ${x + s} ${y} Q${x + s * 0.18} ${y + s * 0.18} ${x} ${y + s} Q${x - s * 0.18} ${y + s * 0.18} ${x - s} ${y} Q${x - s * 0.18} ${y - s * 0.18} ${x} ${y - s} Z" fill="${c}" stroke="${CREAM}" stroke-width="0.9" stroke-linejoin="round"/>`).join('');
}

const eyeSvg = ([x, y, r], a) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#fff" stroke="${a.line}" stroke-width="${Math.max(0.8, r * 0.28).toFixed(2)}"/>`
  + `<circle cx="${(x + r * 0.18).toFixed(1)}" cy="${(y + r * 0.08).toFixed(1)}" r="${(r * 0.6).toFixed(2)}" fill="#2a1d12"/>`
  + `<circle cx="${(x + r * 0.38).toFixed(1)}" cy="${(y - r * 0.2).toFixed(1)}" r="${(r * 0.24).toFixed(2)}" fill="#fff"/>`
  + `<circle cx="${(x - r * 0.05).toFixed(1)}" cy="${(y + r * 0.35).toFixed(1)}" r="${(r * 0.1).toFixed(2)}" fill="#fff" opacity=".8"/>`;
const blushSvg = ([x, y, r]) => `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${r.toFixed(2)}" ry="${(r * 0.55).toFixed(2)}" fill="${BLUSH}" opacity=".38"/>`;

function patternSvg(kind, d, a) {
  if (!d) return '';
  if (kind === 'spots') return `<path d="${d}" fill="${a.back}" opacity=".55"/>`;
  if (kind === 'freckles') return `<path d="${d}" fill="${a.line}" opacity=".28"/>`;
  if (kind === 'stripe') return `<path d="${d}" fill="none" stroke="${CREAM}" stroke-width="2.2" stroke-linecap="round" opacity=".75"/>`;
  if (kind === 'spines') return `<path d="${d}" fill="none" stroke="${a.line}" stroke-width=".7" stroke-linecap="round" opacity=".55"/>`;
  return `<path d="${d}" fill="none" stroke="${a.back}" stroke-width="1.1" stroke-linecap="round" opacity="${kind === 'scales' ? '.55' : '.7'}"/>`;
}

function sideSvg(fish, a) {
  const s = a.shape, sw = 1.6, j = 'stroke-linejoin="round" stroke-linecap="round"';
  const finPath = (d) => `<path d="${d}" fill="${a.fin}" stroke="${a.line}" stroke-width="${sw}" ${j}/>`;
  return `<path d="${s.tail}" fill="${a.back}" stroke="${a.line}" stroke-width="${sw}" ${j}/>`
    + s.fins.map(finPath).join('') + s.anal.map(finPath).join('')
    + (s.rays ? `<path d="${s.rays}" fill="none" stroke="${a.line}" stroke-width=".7" opacity=".4" ${j}/>` : '')
    + `<path d="${s.body}" fill="${a.base}"/>`
    + `<path d="${s.back}" fill="${a.back}"/>`
    + `<path d="${s.belly}" fill="${a.belly}"/>`
    + patternSvg(s.patternKind, s.pattern, a)
    + `<path d="${s.shine}" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" opacity=".55"/>`
    + `<path d="${s.body}" fill="none" stroke="${a.line}" stroke-width="${sw + 0.2}" ${j}/>`
    + `<path d="${s.gill}" fill="none" stroke="${a.line}" stroke-width="1.1" opacity=".55" ${j}/>`
    + `<path d="${s.pectoral}" fill="${a.fin}" stroke="${a.line}" stroke-width="1.1" opacity=".95" ${j}/>`
    + s.blush.map(blushSvg).join('')
    + s.eyes.map((e) => eyeSvg(e, a)).join('')
    + `<path d="${s.mouth}" fill="none" stroke="${a.line}" stroke-width="${s.lips ? 1.8 : 1.2}" ${j}/>`
    + (s.whiskers ? `<path d="${s.whiskers}" fill="none" stroke="${a.line}" stroke-width="1.1" ${j}/>` : '');
}

function frontSvg(fish, a, id) {
  const f = fishFront(fish?.shape), sw = 1.5, j = 'stroke-linejoin="round" stroke-linecap="round"';
  const mirror = (svg) => `${svg}<g transform="translate(60 0) scale(-1 1)">${svg}</g>`;
  const clip = `${id}-front`;
  const m = f.mouth;
  return `<defs><clipPath id="${clip}"><path d="${f.body}"/></clipPath></defs>`
    + (f.tail ? `<path d="${f.tail}" fill="${a.back}" stroke="${a.line}" stroke-width="${sw}" ${j}/>` : '')
    + `<path d="${f.dorsal}" fill="${a.fin}" stroke="${a.line}" stroke-width="${sw}" ${j}/>`
    + (f.ventral ? `<path d="${f.ventral}" fill="${a.fin}" stroke="${a.line}" stroke-width="${sw}" ${j}/>` : '')
    + (f.pectoral ? mirror(`<path d="${f.pectoral}" fill="${a.fin}" stroke="${a.line}" stroke-width="${sw}" ${j}/>`) : '')
    + `<path d="${f.body}" fill="${a.base}"/>`
    + `<g clip-path="url(#${clip})"><path d="${f.back}" fill="${a.back}"/><path d="${f.belly}" fill="${a.belly}"/>`
    + patternSvg(familyOf(fish?.shape).pattern, f.pattern, a) + '</g>'
    + `<path d="${f.shine}" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>`
    + `<path d="${f.body}" fill="none" stroke="${a.line}" stroke-width="${sw + 0.2}" ${j}/>`
    + mirror(f.blush.map(blushSvg).join(''))
    + (f.mirrorEyes ? mirror(f.eyes.map((e) => eyeSvg(e, a)).join('')) : f.eyes.map((e) => eyeSvg(e, a)).join(''))
    + `<ellipse cx="${m.cx}" cy="${m.cy.toFixed(1)}" rx="${m.rx.toFixed(2)}" ry="${m.ry.toFixed(2)}" fill="${a.mouth}" stroke="${m.lips ? mix(a.base, BLUSH, 0.35) : a.line}" stroke-width="${m.lips ? 1.8 : 1.1}"/>`
    + (f.whiskers ? mirror(`<path d="${f.whiskers}" fill="none" stroke="${a.line}" stroke-width="1.1" ${j}/>`) : '');
}

/**
 * 물고기 SVG 문자열. view = 'side'(viewBox 0 0 120 60 · 머리 = 오른쪽) | 'front'(viewBox 0 0 60 60).
 * id 는 한 화면 안에서 겹치지 않게 (앞모습 clipPath 이름).
 */
export function fishSvg(fish, id = 'fish', view = 'side') {
  const a = fishArt(fish), grade = gradeOf(fish), sid = safeId(id);
  const front = view === 'front';
  const label = `${esc(fish?.name || '물고기')} ${front ? '앞모습' : '옆모습'} 그림`;
  const spots = front ? [[52, 9, 4.2], [7, 12, 3.2], [53, 50, 2.8]] : [[8, 9, 4.2], [113, 9, 3.4], [6, 51, 2.8]];
  return `<svg class="fish-art ${front ? 'front' : 'side'}" viewBox="${front ? '0 0 60 60' : '0 0 120 60'}" role="img" aria-label="${label}"${grade ? ` data-grade="${esc(grade)}"` : ''}>`
    + (front ? frontSvg(fish, a, sid) : sideSvg(fish, a))
    + sparkles(grade, spots)
    + '</svg>';
}

/** 아직 낚지 않은 물고기: 체형만 보이는 실루엣 (이름 · 색 · 무늬 없음) */
export function fishSilhouetteSvg(shape, view = 'side') {
  const front = view === 'front';
  const ink = '#6b4f2e';
  let parts;
  if (front) {
    const f = fishFront(shape);
    const mirror = (svg) => `${svg}<g transform="translate(60 0) scale(-1 1)">${svg}</g>`;
    parts = (f.tail ? `<path d="${f.tail}"/>` : '') + `<path d="${f.dorsal}"/>`
      + (f.ventral ? `<path d="${f.ventral}"/>` : '')
      + (f.pectoral ? mirror(`<path d="${f.pectoral}"/>`) : '') + `<path d="${f.body}"/>`;
  } else {
    const s = fishSilhouette(shape);
    parts = `<path d="${s.tail}"/>` + s.fins.map((d) => `<path d="${d}"/>`).join('') + s.anal.map((d) => `<path d="${d}"/>`).join('') + `<path d="${s.body}"/>`;
  }
  const [x, y] = front ? [30, 37] : [64, 37];
  return `<svg class="fish-art unknown ${front ? 'front' : 'side'}" viewBox="${front ? '0 0 60 60' : '0 0 120 60'}" role="img" aria-label="아직 낚지 않은 물고기 실루엣">`
    + `<g fill="${ink}" opacity=".42" stroke="${ink}" stroke-width="1.2" stroke-linejoin="round">${parts}</g>`
    + `<text x="${x}" y="${y}" text-anchor="middle" font-size="16" font-weight="700" fill="${CREAM}">?</text></svg>`;
}

/** 필드 낚시 포획 카드 (HUD 위 · 몇 초 뒤 사라짐): 그림 · 등급 · 이름 · 길이 · 판매가 · 몇 번째 */
export function catchCardHtml(caught, total = 0) {
  if (!caught) return '';
  const grade = gradeOf(caught);
  const size = SIZE_LABEL[caught.sizeClass] || '';
  const price = Number.isFinite(caught.salePrice) ? `${caught.salePrice.toLocaleString()}냥` : '';
  return `<div class="fish-catch-card${grade === 'S' || grade === 'S+' ? ' rare' : ''}">`
    + (grade ? `<span class="fish-catch-grade" style="background:${GRADE_COLOR[grade]}">${esc(grade)} · ${esc(GRADE_LABEL[grade])}</span>` : '')
    + `<div class="fish-catch-pic">${fishSvg(caught, `catch-${total}`)}</div>`
    + `<strong>${esc(caught.name)}</strong>`
    + `<small>${esc(caught.lengthCm)}cm${size ? ` · ${esc(size)}` : ''}${price ? ` · ${esc(price)}` : ''}</small>`
    + (total > 0 ? `<em>이번 낚시 ${total + 1}마리째</em>` : '')
    + '</div>';
}
