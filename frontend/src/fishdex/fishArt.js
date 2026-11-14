// 물고기 그림 · 포획 카드 — 섬 그림체(toon.js)에 맞춘 2D 물고기: 외곽선 없이 면 색만 · 파스텔 색 · 콩알 눈 + 발그레 볼.
//  체형 경로는 fishSilhouette.js (옆모습 fishSilhouette · 앞모습 fishFront), 여기서는 색 · 무늬 · 등급 반짝이를 입힌다.
//  색: 등 = back(진함) · 옆 = base(어종 color 를 섬 색 보정) · 배 = belly(크림) — 3D(caughtFishMesh.js)도 같은 값을 쓴다.
//  React 없이 SVG 문자열을 만든다 (필드 낚시 HUD 는 DOM 문자열, 도감 · 가방은 같은 값을 React 로 그림).
import { familyOf, fishFront, fishSilhouette } from './fishSilhouette.js';
import { GRADE_COLOR, GRADE_LABEL, SIZE_LABEL } from './fishDexView.js';
import { fishPhotoUrl } from './fishPhoto.js';

export const FISH_VIEWS = [{ id: 'side', label: '옆모습' }, { id: 'front', label: '앞모습' }];

const SHADE = '#2e2218';    // 등 · 무늬 그늘 (따뜻한 갈색 기운)
const BEAD = '#1f2226';     // 콩알 눈 (섬 동물 · 주민 눈과 같은 색)
const CREAM = '#fffaea';    // --panel
const BLUSH = '#ff8fa3';    // --pink
const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#7a8b99');
const mix = (a, b, k) => {
  const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [p(hex(a)), p(hex(b))];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
};

// 섬 색 보정 (toon.js soft 와 같은 규칙, three 없이): 채도를 조금 올리고 아주 밝은 색은 눌러 파스텔 쪽으로
function islandSoft(c) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0, l = (max + min) / 2, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  if (d) h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
  if (l < 0.2) { s = Math.min(s, 0.4); l = 0.07 + l * 0.75; if (s < 0.12) { h = 0.07; s = 0.3; } } else {
    s = Math.min(1, s * 1.1 + (s > 0.08 ? 0.03 : 0));
    if (s > 0.2) l = Math.min(l, 0.88);
  }
  const k = (n) => (n + h * 12) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** 물고기 한 마리의 색 · 모양 (도감 · 가방 · 포획 카드 · 3D 공통) */
export function fishArt(fish) {
  const base = islandSoft(hex(fish?.color));
  return {
    shape: fishSilhouette(fish?.shape),
    base,
    back: mix(base, SHADE, 0.26),       // 등 쪽 (따뜻한 그늘)
    belly: mix(base, CREAM, 0.62),      // 배 쪽 (크림)
    line: mix(base, SHADE, 0.45),       // 무늬 · 아가미 (테두리는 그리지 않음)
    fin: mix(base, CREAM, 0.32),        // 지느러미 (조금 밝게)
    mouth: mix(base, SHADE, 0.6),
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

// 콩알 눈: 세로로 살짝 긴 까만 알 + 반사광 하나 (주민 기본 눈 'dot' 과 같은 결)
const eyeSvg = ([x, y, r]) => `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(r * 0.6).toFixed(2)}" ry="${(r * 0.78).toFixed(2)}" fill="${BEAD}"/>`
  + `<circle cx="${(x + r * 0.2).toFixed(1)}" cy="${(y - r * 0.32).toFixed(1)}" r="${(r * 0.22).toFixed(2)}" fill="#fff"/>`;
const blushSvg = ([x, y, r]) => `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${r.toFixed(2)}" ry="${(r * 0.55).toFixed(2)}" fill="${BLUSH}" opacity=".5"/>`;

function patternSvg(kind, d, a) {
  if (!d) return '';
  if (kind === 'spots') return `<path d="${d}" fill="${a.back}" opacity=".55"/>`;
  if (kind === 'freckles') return `<path d="${d}" fill="${a.line}" opacity=".22"/>`;
  if (kind === 'stripe') return `<path d="${d}" fill="none" stroke="${CREAM}" stroke-width="2.2" stroke-linecap="round" opacity=".75"/>`;
  if (kind === 'spines') return `<path d="${d}" fill="none" stroke="${a.back}" stroke-width=".8" stroke-linecap="round" opacity=".5"/>`;
  return `<path d="${d}" fill="none" stroke="${a.back}" stroke-width="1.1" stroke-linecap="round" opacity="${kind === 'scales' ? '.55' : '.7'}"/>`;
}

function sideSvg(fish, a) {
  const s = a.shape, j = 'stroke-linejoin="round" stroke-linecap="round"';
  const finPath = (d) => `<path d="${d}" fill="${a.fin}"/>`;
  return `<path d="${s.tail}" fill="${a.back}"/>`
    + s.fins.map(finPath).join('') + s.anal.map(finPath).join('')
    + (s.rays ? `<path d="${s.rays}" fill="none" stroke="${a.back}" stroke-width=".7" opacity=".3" ${j}/>` : '')
    + `<path d="${s.body}" fill="${a.base}"/>`
    + `<path d="${s.back}" fill="${a.back}"/>`
    + `<path d="${s.belly}" fill="${a.belly}"/>`
    + patternSvg(s.patternKind, s.pattern, a)
    + `<path d="${s.shine}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity=".42"/>`
    + `<path d="${s.gill}" fill="none" stroke="${a.back}" stroke-width="1" opacity=".45" ${j}/>`
    + `<path d="${s.pectoral}" fill="${a.fin}" opacity=".95"/>`
    + s.blush.map(blushSvg).join('')
    + s.eyes.map((e) => eyeSvg(e, a)).join('')
    + `<path d="${s.mouth}" fill="none" stroke="${a.mouth}" stroke-width="${s.lips ? 1.6 : 1.1}" ${j}/>`
    + (s.whiskers ? `<path d="${s.whiskers}" fill="none" stroke="${a.back}" stroke-width="1.1" ${j}/>` : '');
}

function frontSvg(fish, a, id) {
  const f = fishFront(fish?.shape), j = 'stroke-linejoin="round" stroke-linecap="round"';
  const mirror = (svg) => `${svg}<g transform="translate(60 0) scale(-1 1)">${svg}</g>`;
  const clip = `${id}-front`;
  const m = f.mouth;
  return `<defs><clipPath id="${clip}"><path d="${f.body}"/></clipPath></defs>`
    + (f.tail ? `<path d="${f.tail}" fill="${a.back}"/>` : '')
    + `<path d="${f.dorsal}" fill="${a.fin}"/>`
    + (f.ventral ? `<path d="${f.ventral}" fill="${a.fin}"/>` : '')
    + (f.pectoral ? mirror(`<path d="${f.pectoral}" fill="${a.fin}"/>`) : '')
    + `<path d="${f.body}" fill="${a.base}"/>`
    + `<g clip-path="url(#${clip})"><path d="${f.back}" fill="${a.back}"/><path d="${f.belly}" fill="${a.belly}"/>`
    + patternSvg(familyOf(fish?.shape).pattern, f.pattern, a) + '</g>'
    + `<path d="${f.shine}" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity=".42"/>`
    + mirror(f.blush.map(blushSvg).join(''))
    + (f.mirrorEyes ? mirror(f.eyes.map((e) => eyeSvg(e, a)).join('')) : f.eyes.map((e) => eyeSvg(e, a)).join(''))
    + `<ellipse cx="${m.cx}" cy="${m.cy.toFixed(1)}" rx="${m.rx.toFixed(2)}" ry="${m.ry.toFixed(2)}" fill="${a.mouth}"${m.lips ? ` stroke="${mix(a.base, BLUSH, 0.35)}" stroke-width="1.6"` : ''}/>`
    + (f.whiskers ? mirror(`<path d="${f.whiskers}" fill="none" stroke="${a.back}" stroke-width="1.1" ${j}/>`) : '');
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
  const photo = fishPhotoUrl(caught.speciesCode ?? caught.code);
  const fallback = fishSvg(caught, `catch-${total}`);
  const picture = photo ? `<img data-catch-photo src="${esc(photo)}" alt="${esc(caught.name || '물고기')}" decoding="async"><span data-catch-fallback hidden>${fallback}</span>` : fallback;
  return `<div class="fish-catch-card${grade === 'S' || grade === 'S+' ? ' rare' : ''}">`
    + (grade ? `<span class="fish-catch-grade" style="background:${GRADE_COLOR[grade]}">${esc(grade)} · ${esc(GRADE_LABEL[grade])}</span>` : '')
    + `<div class="fish-catch-pic">${picture}</div>`
    + `<strong>${esc(caught.name)}</strong>`
    + `<small>${esc(caught.lengthCm)}cm${size ? ` · ${esc(size)}` : ''}${price ? ` · ${esc(price)}` : ''}</small>`
    + (total > 0 ? `<em>이번 낚시 ${total + 1}마리째</em>` : '')
    + '</div>';
}
