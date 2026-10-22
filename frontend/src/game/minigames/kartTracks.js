import DATA from '../../../../shared/kart-tracks.json' with { type: 'json' };
import { TRACK_SHAPE, KART_TUNING, RACE } from './kartConfig.js';
import { buildTrack, project, surfaceAt, respawnPoses, gridPoses } from './kartTrack.js';

// ============================================================
//  카트 트랙 정의 · 싱글 모드 규칙 (순수 데이터 + 검증)
//  - 트랙 정의는 shared/kart-tracks.json 한 곳 (백엔드 KartTrackCatalog 가 같은 파일로 기록을 검증)
//  - 모든 트랙이 같은 물리·같은 AI·같은 collider 를 씀. 트랙마다 다른 것은 중심선·폭·패드·제한 시간뿐
//  - 지름길 방지: 순서형 gate(트랙마다 8개) + 서로 다른 구간의 벽이 겹치지 않을 만큼 떨어진 중심선
// ============================================================

export const TRACK_DATA_VERSION = DATA.version;
export const DEFAULT_TRACK_ID = DATA.defaultTrack;
export const TRACK_TIERS = Object.freeze({ BEGINNER: '초보', TECHNICAL: '테크니컬', SPEED: '스피드' });

const cache = new Map();
const freezeDef = (t) => Object.freeze({ ...t, ctrl: Object.freeze(t.ctrl.map((p) => Object.freeze([...p]))), pads: Object.freeze([...t.pads]) });
export const TRACK_DEFS = Object.freeze(DATA.tracks.map(freezeDef));
export const TRACK_IDS = Object.freeze(TRACK_DEFS.map((t) => t.id));

// 내가 그린 서킷 (kartCircuit.js 가 만든 정의 하나). 서버 카탈로그에 없으므로 기록·보상·고스트·멀티 대상이 아님
export const CUSTOM_TRACK_ID = 'custom';
export const isCustomTrack = (id) => id === CUSTOM_TRACK_ID;
let customDef = null;
export function setCustomTrack(def) {
  customDef = def ? freezeDef({ ...def, id: CUSTOM_TRACK_ID }) : null;
  cache.delete(CUSTOM_TRACK_ID);
  return customDef;
}
export const customTrackDef = () => customDef;
export const trackDef = (id) => (isCustomTrack(id) ? customDef : TRACK_DEFS.find((t) => t.id === id) || null);
// 트랙 선택 순서: 기본 코스 + (있으면) 내 서킷
export const selectableTrackIds = () => (customDef ? [...TRACK_IDS, CUSTOM_TRACK_ID] : [...TRACK_IDS]);

// 정의 → kartTrack 이 쓰는 shape (TRACK_SHAPE 와 같은 모양)
export function trackShape(def) {
  return Object.freeze({
    halfRoad: def.halfRoad, curb: def.curb, wall: def.wall, samples: def.samples,
    checkpoints: def.checkpoints, laps: def.laps, pads: def.pads, padRadius: TRACK_SHAPE.padRadius,
  });
}

// 정의 → 트랙 기하 (캐시 없이 새로 만듦)
export function buildTrackFromDef(def) {
  const t = buildTrack(trackShape(def), { ctrl: def.ctrl, startNear: { x: def.startNear[0], z: def.startNear[1] }, id: def.id, arcDivisions: def.arcDivisions ?? null });
  t.def = def;
  return t;
}

// 트랙 기하는 정의마다 한 번만 만든다 (불변 · 경기끼리 공유). 내 서킷은 바꿀 때 캐시를 비움
export function getTrack(id = DEFAULT_TRACK_ID) {
  const def = trackDef(id);
  if (!def) throw new Error(`unknown kart track ${id}`);
  if (!cache.has(id)) cache.set(id, buildTrackFromDef(def));
  return cache.get(id);
}

// ---------- 싱글 레이스 모드 ----------
//  saved: 서버 상세 기록 대상 · reward: 순위 보상 대상 · ai: AI 3대 출전
export const MODES = Object.freeze({
  GRAND_PRIX: Object.freeze({ id: 'GRAND_PRIX', label: 'AI 그랑프리', kartCount: 4, ai: true, saved: true, reward: true }),
  TIME_ATTACK: Object.freeze({ id: 'TIME_ATTACK', label: '타임어택', kartCount: 1, ai: false, saved: true, reward: false }),
  PRACTICE: Object.freeze({ id: 'PRACTICE', label: '연습', kartCount: 1, ai: false, saved: false, reward: false, laps: 99, duration: 900 }),
  // 18단계 실시간 멀티: 내 카트만 내 화면에서 달리고 판정·순위·보상은 서버(방). 다른 사람은 받은 위치로 그림
  MULTI: Object.freeze({ id: 'MULTI', label: '멀티 레이스', kartCount: 1, ai: false, saved: false, reward: false, multi: true }),
});
export const MODE_IDS = Object.freeze(Object.keys(MODES));
export const DEFAULT_MODE = 'GRAND_PRIX';
// 내 서킷에서 고를 수 있는 모드: 타임어택(서버 기록·고스트)과 멀티(서버 방)는 서버가 아는 코스만
export const CUSTOM_MODE_IDS = Object.freeze(['GRAND_PRIX', 'PRACTICE']);
export const modesFor = (trackId) => (isCustomTrack(trackId) ? CUSTOM_MODE_IDS : MODE_IDS);

// 이 트랙·모드의 경기 설정 (createRace 에 그대로 넘김)
export function raceSetup(trackId = DEFAULT_TRACK_ID, modeId = DEFAULT_MODE) {
  let mode = MODES[modeId];
  if (!mode) throw new Error(`unknown kart mode ${modeId}`);
  if (!modesFor(trackId).includes(modeId)) throw new Error(`kart mode ${modeId} is not available on ${trackId}`);
  if (isCustomTrack(trackId)) mode = Object.freeze({ ...mode, saved: false, reward: false }); // 내 서킷: 달리기만 · 기록·보상 없음
  const track = getTrack(trackId), def = track.def;
  return { track, def, mode, kartCount: mode.kartCount, laps: mode.laps ?? def.laps, duration: mode.duration ?? def.duration };
}

// 보상: 그랑프리만 순위 보상 (서버 KartRaceRules.reward 와 같은 공식). 타임어택·연습·내 서킷은 0
export function modeReward(modeId, { dnf, finishRank, finishTime, trackId = null }) {
  if (!MODES[modeId]?.reward || isCustomTrack(trackId) || dnf || !finishRank) return 0;
  return RACE.rewardByRank[finishRank - 1] + Math.ceil(Math.max(0, RACE.duration - finishTime));
}

// ---------- 트랙 검증 ----------
//  실패 이유 목록 (빈 배열 = 합격). 정의를 고치면 tests/kartTracks.test.js 가 바로 잡음
const wrap = (i, n) => ((i % n) + n) % n;
export function validateTrack(track) {
  const problems = [], sh = track.shape, def = track.def || {};
  // gate: 정확히 checkpoints 개, arc 순서대로, 서로 충분히 떨어짐
  if (track.gates.length !== sh.checkpoints) problems.push(`gate ${track.gates.length} != ${sh.checkpoints}`);
  const minGap = track.len / (sh.checkpoints + 1) * 0.5;
  const gs = track.gateS;
  for (let i = 1; i < gs.length; i++) if (!(gs[i] - gs[i - 1] > minGap)) problems.push(`gate ${i - 1}→${i} gap ${(gs[i] - gs[i - 1]).toFixed(1)}m`);
  // 폭: 아스팔트 < 연석 끝 < 벽, 카트 두 대가 나란히 지나갈 폭
  if (!(sh.halfRoad > 0 && sh.curb > 0 && sh.halfRoad + sh.curb < sh.wall)) problems.push('width order halfRoad+curb < wall');
  if (sh.halfRoad * 2 < KART_TUNING.radius * 4 + 1) problems.push(`road too narrow ${sh.halfRoad * 2}m`);
  // 지름길: 서로 다른 구간(arc 로 2×wall 보다 먼 곳)의 중심선이 벽 두 개 + 여유보다 가까우면 벽이 겹쳐 가로지를 수 있음
  const minSep = sh.wall * 2 + 2;
  let sep = Infinity;
  for (let i = 0; i < track.N; i += 2) for (let j = i + 2; j < track.N; j += 2) {
    const ds = Math.min(Math.abs(track.s[i] - track.s[j]), track.len - Math.abs(track.s[i] - track.s[j]));
    if (ds < sh.wall * 4) continue;
    sep = Math.min(sep, Math.hypot(track.pts[i].x - track.pts[j].x, track.pts[i].z - track.pts[j].z));
  }
  if (sep < minSep) problems.push(`sections ${sep.toFixed(2)}m apart (< ${minSep}m) — shortcut through the wall`);
  // 급커브: 4m 구간 heading 변화로 본 반경이 카트가 돌 수 있는 반경(저속 yaw 기준)보다 커야 함
  let minR = Infinity;
  const win = Math.max(2, Math.round(4 / (track.len / track.N)));
  for (let i = 0; i < track.N; i++) {
    let a = 0; for (let k = 0; k < win; k++) a += track.dTheta[wrap(i + k, track.N)];
    const L = (track.len / track.N) * win;
    if (Math.abs(a) > 1e-6) minR = Math.min(minR, L / Math.abs(a));
  }
  if (minR < 2.5) problems.push(`corner radius ${minR.toFixed(2)}m < 2.5m`); // 저속 최대 yaw 로 도는 반경(약 1.6m)보다 넉넉히
  // 노면: 패드는 아스팔트 위
  for (const pad of track.pads) {
    const pr = project(track, pad.p, pad.index);
    if (surfaceAt(track, pr.dist) !== 'asphalt') problems.push(`pad ${pad.id} not on asphalt`);
  }
  // 복귀 자리·출발 격자: 모두 아스팔트/연석 위, 벽 안
  const poses = [...gridPoses(track, 4)];
  for (const g of [track.finish, ...track.gates]) poses.push(...respawnPoses(track, g, [[0, 0], [0, -1.6], [0, 1.6], [-3, 0], [-6, 1.6]]));
  for (const p of poses) {
    const pr = project(track, p, null);
    if (surfaceAt(track, pr.dist) === 'grass') problems.push(`pose (${p.x.toFixed(1)},${p.z.toFixed(1)}) on grass`);
  }
  // 기록 하한: 서버가 쓰는 최소 랩 시간 ≤ 중심선 길이 / 최고 속도 (정상 주행을 거절하지 않게)
  if (def.minLapSeconds != null && !(def.minLapSeconds > 0 && def.minLapSeconds <= (track.len * 0.6) / KART_TUNING.speedCap)) problems.push(`minLapSeconds ${def.minLapSeconds} vs len ${track.len.toFixed(1)}`);
  return problems;
}

// 트랙 경계 상자 (배경·잔디·나무 배치용)
export function trackBounds(track, pad = 0) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of track.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  return { x0: x0 - pad, x1: x1 + pad, z0: z0 - pad, z1: z1 + pad };
}
