import * as THREE from 'three';
import { U } from './toon.js';
import { setWorldSunShadows } from './worldShadow.js';

// ============================================================
//  하루의 흐름 (실제 7초 = 게임 10분)
//  서울의 겨울 일출·일몰에 맞춰 낮밤을 전환한다.
//   하늘: 보라 → 분홍 → 살구 그라데이션 + 분홍 구름 줄
//   빛: 복숭아빛 하늘광 + 낮게 깔리는 주황 햇빛 + 보랏빛 그늘, 살구색 안개
//   땅 색: 잔디는 올리브·황금빛, 물은 연보라 (toon.js의 uDusk 색 보정)
//  밤은 노을 팔레트를 그대로 어둡게 (별·가로등 불빛). 해·달은 월드 하늘에서 움직인다.
// ============================================================
// [시각, 안개(지평선), 하늘광, 땅광, 세기, 햇빛 색, 햇빛 세기, 그늘(환경광) 색, 환경광 세기, 노을, 밤]
const KEYS = [
  [0.0, '#4a3f78', '#8a80c8', '#3a2c3c', 1.0, '#c4b4f0', 0.6, '#4a3850', 0.38, 1, 1],
  [6.3, '#4a3f78', '#8a80c8', '#3a2c3c', 1.0, '#c4b4f0', 0.6, '#4a3850', 0.38, 1, 1],
  [7.0, '#8a74a8', '#b8a8d8', '#3a3158', 1.35, '#d8b8ff', 0.9, '#5a4a80', 0.35, 1, 0.65],
  [7.7, '#ffcfa6', '#ffd9c0', '#5b4a78', 1.9, '#ffb98a', 1.9, '#6a5a90', 0.4, 0.9, 0.1],
  [8.35, '#d2eaf8', '#ffffff', '#6aa84a', 1.45, '#fff0d2', 2.65, '#ffffff', 0.1, 0, 0],
  [16.3, '#d2eaf8', '#ffffff', '#6aa84a', 1.45, '#fff0d2', 2.65, '#ffffff', 0.1, 0, 0],
  [16.8, '#ffe2c0', '#ffeedd', '#7a8a58', 1.85, '#ffd2a0', 2.4, '#b8a8c8', 0.2, 0.55, 0],
  [17.3, '#ffcfa6', '#ffd9c0', '#5b4a78', 1.95, '#ffb98a', 2.8, '#6a5a90', 0.55, 1, 0],
  [17.65, '#e8b0a0', '#e8c0c0', '#4a3c6a', 1.6, '#ff9f80', 1.8, '#5a4a80', 0.5, 1, 0.65],
  [18.0, '#4a3f78', '#8a80c8', '#3a2c3c', 1.0, '#c4b4f0', 0.6, '#4a3850', 0.38, 1, 1],
  [24, '#4a3f78', '#8a80c8', '#3a2c3c', 1.0, '#c4b4f0', 0.6, '#4a3850', 0.38, 1, 1],
].map(([h, ...v]) => ({ h, hor: new THREE.Color(v[0]), hs: new THREE.Color(v[1]), hg: new THREE.Color(v[2]), hi: v[3], lc: new THREE.Color(v[4]), li: v[5], ac: new THREE.Color(v[6]), ai: v[7], dusk: v[8], night: v[9] }));

// 서울의 동지 무렵 출몰시각을 게임 시계의 고정 겨울 시간표로 사용한다.
export const SUNRISE = 7 + 43 / 60, SUNSET = 17 + 17 / 60;
// 해 방향은 섬 시각 SUN_STEP_MIN 분마다 한 번씩만 바꿈
//  매 프레임 조금씩 돌면 그림자 지도 격자가 매 프레임 돌아 그림자 모서리가 기어가며 반짝이고, 그림자 상자 한 칸 맞춤(shadowSnap)도 소용없음
export const SUN_STEP_MIN = 4;
// 그림자용 광원도 화면의 해와 같은 동서·남쪽 궤적을 쓴다. 낮은 고도만 조금 올려 그림자 지도가 과도하게 늘지 않게 한다.
export function sunDirection(hour, _dusk, _night, out = new THREE.Vector3()) {
  const h = Math.round(hour * (60 / SUN_STEP_MIN)) / (60 / SUN_STEP_MIN);
  const angle = THREE.MathUtils.clamp((h - SUNRISE) / (SUNSET - SUNRISE), 0, 1) * Math.PI;
  const height = Math.sin(angle);
  return out.set(Math.cos(angle), Math.max(0.35, height * 0.8), height * 0.45).normalize();
}
const _sun = new THREE.Vector3();
const SNOW_SUNLIGHT_REMAINING = 0.03;
const SNOW_SKY_DARKEN = 0.1;

// 맵의 동쪽은 +X, 남쪽은 +Z. 해와 달은 동쪽에서 떠 남쪽 하늘을 지나 서쪽으로 진다.
// 하늘 오브젝트는 카메라를 중심으로 놓되 방향은 월드 좌표에 고정한다.
const HORIZON_ARC = 0.08; // 원판 가장자리가 지평선을 드나드는 짧은 구간만 아래쪽 궤적도 계산
export function celestialDirection(hour, kind, out = new THREE.Vector3()) {
  const h = ((hour % 24) + 24) % 24;
  const rise = kind === 'sun' ? SUNRISE : SUNSET;
  const duration = kind === 'sun' ? SUNSET - SUNRISE : 24 - SUNSET + SUNRISE;
  const marginHours = duration * HORIZON_ARC / Math.PI;
  let elapsed = (h - rise + 24) % 24;
  if (elapsed >= 24 - marginHours) elapsed -= 24; // 동쪽에서 떠오르기 직전
  if (elapsed < -marginHours || elapsed > duration + marginHours) return null;
  const angle = (elapsed / duration) * Math.PI;
  const height = Math.sin(angle);
  return out.set(Math.cos(angle), height * 0.8, height * 0.45).normalize();
}

const SKY_BODY_DISTANCE = 120;
// 물은 화면 공간에서 y -= z² * uCurve 로 휜다. 높이 h 에서 보이는 가장 높은 물의
// 기울기는 거리 sqrt(h / curve)에서 -2 * sqrt(h * curve)이다.
export function seaHorizonDip(cameraY, waterY, curve) {
  return curve > 0 ? Math.atan(2 * Math.sqrt(Math.max(0, cameraY - waterY) * curve)) : 0;
}

function lowerToSeaHorizon(direction, dip) {
  const horizontal = Math.hypot(direction.x, direction.z);
  const cos = Math.cos(dip), sin = Math.sin(dip);
  const shiftedHorizontal = horizontal * cos + direction.y * sin;
  direction.y = direction.y * cos - horizontal * sin;
  direction.x *= shiftedHorizontal / horizontal;
  direction.z *= shiftedHorizontal / horizontal;
  return direction;
}

function skyBody(kind) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  g.scale(2, 2); // 작은 하늘 오브젝트의 원과 음영도 고해상도로 그린다.
  const glow = g.createRadialGradient(64, 64, 12, 64, 64, 62);
  glow.addColorStop(0, kind === 'sun' ? 'rgba(255,244,192,.8)' : 'rgba(216,228,255,.48)');
  glow.addColorStop(0.48, kind === 'sun' ? 'rgba(255,214,142,.35)' : 'rgba(191,207,241,.16)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 128, 128);
  if (kind === 'sun') {
    g.fillStyle = '#fff1c2';
    g.beginPath(); g.arc(64, 64, 23, 0, Math.PI * 2); g.fill();
  } else {
    // 은백색 만월: 부드러운 명암과 흐린 달무늬로 태양과 구분한다.
    const face = g.createRadialGradient(55, 52, 3, 66, 67, 30);
    face.addColorStop(0, '#fffdf5');
    face.addColorStop(0.55, '#e8edf5');
    face.addColorStop(0.86, '#c5d1e5');
    face.addColorStop(1, '#a3b4d0');
    g.fillStyle = face;
    g.beginPath(); g.arc(64, 64, 23, 0, Math.PI * 2); g.fill();
    g.save();
    g.beginPath(); g.arc(64, 64, 22.7, 0, Math.PI * 2); g.clip();
    for (const [x, y, r, alpha] of [[54, 60, 9, 0.18], [72, 52, 6, 0.14], [70, 72, 8, 0.17], [56, 74, 5, 0.12]]) {
      const shade = g.createRadialGradient(x, y, 0, x, y, r);
      shade.addColorStop(0, `rgba(105,124,164,${alpha})`);
      shade.addColorStop(1, 'rgba(105,124,164,0)');
      g.fillStyle = shade; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.restore();
    g.strokeStyle = 'rgba(250,252,255,.6)';
    g.lineWidth = 1;
    g.beginPath(); g.arc(64, 64, 22.4, 0, Math.PI * 2); g.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: true, fog: false, toneMapped: false });
  const horizon = { value: 1 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSkyHorizon = horizon;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform float uSkyHorizon;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nif (vMapUv.y < uSkyHorizon) discard;');
  };
  material.customProgramCacheKey = () => 'celestial-horizon-v1';
  const sprite = new THREE.Sprite(material);
  sprite.userData.horizon = horizon;
  // 해와 달의 화면상 지름을 비슷하게 유지한다.
  sprite.scale.setScalar(34);
  sprite.renderOrder = -1;
  sprite.visible = false;
  material.opacity = 0;
  return sprite;
}

// ---------- 하늘 그림 (원래 동글서울 배경 그대로, 1024×576을 절반 크기로) ----------
export const SW = 512, SH = 288; const S = 0.5;
export function skyLayer(kind) {
  const c = document.createElement('canvas'); c.width = SW; c.height = SH;
  const g = c.getContext('2d');
  g.scale(S, S);
  const w = SW / S, h = SH / S;
  const stops = {
    day: [[0, '#3f8ee4'], [0.45, '#6cb1ee'], [1, '#c9e5f8']],
    dusk: [[0, '#7A6BB5'], [0.42, '#E59FA8'], [0.78, '#FFC59C'], [1, '#FFD7AB']],
    night: [[0, '#1e1a44'], [0.5, '#3a3170'], [1, '#6a5aa0']],
  }[kind];
  const gr = g.createLinearGradient(0, 0, 0, h * (kind === 'day' ? 0.72 : 0.55));
  stops.forEach((st) => gr.addColorStop(st[0], st[1]));
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  // 구름과 별은 각각 별도 레이어에서 움직이고, 해와 달은 월드 오브젝트로 그린다.
  return c;
}

// ---------- 흘러가는 구름 (하늘 그림 두 배 너비 띠, 오른쪽 끝이 왼쪽 처음과 이어짐) ----------
export const CW = SW * 2;
function starField() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  const glow = g.createRadialGradient(32, 32, 0, 32, 32, 31);
  glow.addColorStop(0, 'rgba(255,253,235,0.95)');
  glow.addColorStop(0.25, 'rgba(241,246,255,0.62)');
  glow.addColorStop(1, 'rgba(241,246,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const field = new THREE.Group();
  const positions = [[], [], []];
  let seed = 7; const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 95; i++) {
    const azimuth = random() * Math.PI * 2;
    const elevation = Math.asin(0.08 + random() * 0.91);
    const radius = 315, horizontal = radius * Math.cos(elevation);
    const bucket = Math.floor(random() * positions.length);
    positions[bucket].push(horizontal * Math.cos(azimuth), radius * Math.sin(elevation), horizontal * Math.sin(azimuth));
  }
  for (const [index, vertices] of positions.entries()) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    const material = new THREE.PointsMaterial({ map: texture, size: [7, 10, 14][index], sizeAttenuation: false,
      transparent: true, depthWrite: false, depthTest: true, fog: false, toneMapped: false });
    const stars = new THREE.Points(geometry, material);
    stars.userData.skyLayer = true;
    stars.frustumCulled = false;
    stars.renderOrder = -2;
    field.add(stars);
  }
  return { field, texture };
}

export const CLOUD_SHELL_RADIUS = 650;
const CLOUD_VARIANTS = 15;
const CLOUD_MAX_COUNT = 40;
const CLOUD_WEATHER_SECONDS = 240;
const CLOUD_COUNT_FADE_SECONDS = 120;
// 태양은 동쪽(+X)에서 서쪽(-X)으로 간다. 구름은 서풍을 따라 반대 방향으로 평행 이동한다.
export const CLOUD_WIND_SPEED = 0.6;
const CLOUD_FADE_START = THREE.MathUtils.degToRad(60);
const CLOUD_FADE_END = THREE.MathUtils.degToRad(69);

export function cloudZenithOpacity(elevation) {
  return 1 - THREE.MathUtils.smoothstep(elevation, CLOUD_FADE_START, CLOUD_FADE_END);
}

export function cloudCountForPeriod(period) {
  let hash = Math.imul(period + 1, 0x9e3779b1);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  const sample = ((hash ^ (hash >>> 13)) >>> 0) / 0x100000000;
  // 맑은 날이 더 흔하지만 드물게 구름이 많은 날도 나오도록 분포를 낮은 쪽으로 기울인다.
  return 8 + Math.floor(sample * sample * 33);
}

export function cloudPresence(index, time) {
  const period = Math.max(0, Math.floor(time / CLOUD_WEATHER_SECONDS));
  const previous = cloudCountForPeriod(Math.max(0, period - 1));
  const next = cloudCountForPeriod(period);
  const phase = time - period * CLOUD_WEATHER_SECONDS;
  const blend = THREE.MathUtils.smoothstep(phase, 0, CLOUD_COUNT_FADE_SECONDS);
  return (index < previous ? 1 - blend : 0) + (index < next ? blend : 0);
}

function cloudLayout() {
  let seed = 73;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: CLOUD_MAX_COUNT }, (_, index) => {
    const angle = index * Math.PI * (3 - Math.sqrt(5)) + (random() - 0.5) * 0.35;
    const nearHorizon = index % 3 === 0;
    const size = 0.8 + random() * 0.5;
    // 중간 하늘까지 구름을 올리되 관찰자 머리 위는 따로 부드럽게 비운다.
    const elevation = nearHorizon ? 0.08 + random() * 0.14 : 0.26 + random() * 0.44;
    return {
      variant: index % CLOUD_VARIANTS,
      azimuth: angle,
      polar: Math.PI / 2 - elevation,
      width: 0.3 * size,
      height: 0.13 * size,
    };
  });
}

function cloudTexture() {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 256;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
export function cloudLayer(kind) {
  const c = document.createElement('canvas'); c.width = CW; c.height = SH;
  const g = c.getContext('2d');
  g.scale(S, S);
  const w = CW / S;
  g.filter = 'blur(1.2px)'; // 뭉게구름 가장자리를 부드럽게
  // 띠 끝을 넘는 구름은 반대편에도 한 번 더 그려서 이음매 없이 반복
  const wrap = (fn) => { for (const ox of [-w, 0, w]) fn(ox); };
  // 같은 구름을 시간대별로 색만 바꿔 그리면 낮·노을·밤을 지나도 구름이 사라지거나 순간 이동하지 않는다.
  const [shade, light] = {
    day: ['rgba(214,230,246,0.96)', 'rgba(255,255,255,0.98)'],
    dusk: ['rgba(154,112,151,0.72)', 'rgba(255,191,178,0.82)'],
    night: ['rgba(100,92,150,0.82)', 'rgba(164,157,209,0.78)'],
  }[kind];
  let a = 11; const r = () => ((a = (a * 16807) % 2147483647) / 2147483647);
  const puffs = (x, y, k, n) => { const out = []; for (let i = 0; i < n; i++) { const t = n === 1 ? 0.5 : i / (n - 1), rad = (18 + 16 * Math.sin(t * Math.PI) + r() * 8) * k; out.push([x + (t - 0.5) * 150 * k, y - rad * 0.55, rad]); } return out; };
  const draw = (ps, col, base) => wrap((ox) => {
    g.save(); g.beginPath(); g.rect(-w, 0, w * 3, base); g.clip(); g.fillStyle = col;
    for (const [px, py, pr] of ps) { g.beginPath(); g.arc(px + ox, py, pr, 0, Math.PI * 2); g.fill(); }
    g.restore();
  });
  [[170, 92, 1.1, 6], [500, 60, 1.35, 7], [800, 112, 1.0, 6], [960, 54, 0.7, 4], [330, 150, 0.6, 4], [660, 168, 0.55, 4],
    [1250, 80, 1.2, 6], [1560, 128, 0.8, 5], [1820, 58, 1.1, 6], [1420, 170, 0.5, 4], [1980, 140, 0.65, 4]].forEach(([x, y, k, n]) => {
    const ps = puffs(x, y, k, n);
    draw(ps, shade, y);
    draw(ps.map(([px, py, pr]) => [px - pr * 0.08, py - pr * 0.16, pr * 0.9]), light, y - 4 * k);
  });
  return c;
}
// 구름이 흘러가는 빠르기 (하늘 그림 픽셀/초): 한 바퀴(띠 너비)에 약 6분
export const CLOUD_SPEED = 2.8;

export class DayNight {
  constructor(world) {
    this.world = world;
    this.layers = { day: skyLayer('day'), dusk: skyLayer('dusk'), night: skyLayer('night') };
    this.sky = document.createElement('canvas'); this.sky.width = SW; this.sky.height = SH;
    this.skyTex = new THREE.CanvasTexture(this.sky); this.skyTex.colorSpace = THREE.SRGBColorSpace;
    world.scene.background = this.skyTex;
    // 별은 카메라를 중심으로 한 하늘 구체에, 구름은 월드에 고정된 더 먼 구면에 둔다.
    this.skyDome = new THREE.Group();
    const stars = starField();
    this.starDome = stars.field;
    this.starTexture = stars.texture;
    this.skyDome.add(this.starDome);
    this.cloudTextures = Array.from({ length: CLOUD_VARIANTS }, cloudTexture);
    this.cloudField = new THREE.Group();
    this.cloudSprites = cloudLayout().map((layout) => {
      const material = new THREE.MeshBasicMaterial({ map: this.cloudTextures[layout.variant], transparent: true,
        depthWrite: false, depthTest: true, side: THREE.DoubleSide, fog: false, toneMapped: false });
      const geometry = new THREE.SphereGeometry(CLOUD_SHELL_RADIUS, 16, 6,
        layout.azimuth - layout.width / 2, layout.width,
        layout.polar - layout.height / 2, layout.height);
      geometry.computeBoundingSphere();
      const cloud = new THREE.Mesh(geometry, material);
      cloud.userData.layout = layout;
      cloud.userData.center = geometry.boundingSphere.center.clone();
      cloud.userData.skyLayer = true;
      cloud.renderOrder = -0.5;
      this.cloudField.add(cloud);
      return cloud;
    });
    world.scene.add(this.skyDome, this.cloudField);
    if (typeof Image !== 'undefined') {
      this.cloudAtlases = Array.from({ length: Math.ceil(CLOUD_VARIANTS / 4) }, (_, atlasIndex) => {
        const atlas = new Image();
        atlas.onload = () => {
          if (this._disposed) return;
          const cellW = atlas.width / 2, cellH = atlas.height / 2;
          for (let cell = 0; cell < 4; cell++) {
            const texture = this.cloudTextures[atlasIndex * 4 + cell];
            if (!texture) break;
            texture.image.getContext('2d').drawImage(atlas,
              (cell % 2) * cellW, Math.floor(cell / 2) * cellH,
              cellW, cellH, 0, 0, 512, 256);
            texture.needsUpdate = true;
          }
        };
        atlas.src = `${import.meta.env?.BASE_URL ?? '/'}textures/sky-cloud-atlas-v${atlasIndex + 1}.png`;
        return atlas;
      });
    }
    this.sunDisc = skyBody('sun'); this.moonDisc = skyBody('moon');
    world.scene.add(this.sunDisc, this.moonDisc);
    this._a = {}; this.lastKey = '';
  }

  sample(h) {
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
    const a = KEYS[i], b = KEYS[i + 1], k = THREE.MathUtils.smoothstep(h, a.h, b.h);
    const o = this._a;
    for (const key of ['hor', 'hs', 'hg', 'lc', 'ac']) (o[key] ||= new THREE.Color()).lerpColors(a[key], b[key], k);
    for (const key of ['hi', 'li', 'ai', 'dusk', 'night']) o[key] = a[key] + (b[key] - a[key]) * k;
    o.top = o.hor; // (예전 코드 호환)
    return o;
  }

  drawSky(dusk, night, snow = 0) {
    const key = `${dusk.toFixed(2)},${night.toFixed(2)},${snow.toFixed(2)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const g = this.sky.getContext('2d');
    g.globalAlpha = 1; g.drawImage(this.layers.day, 0, 0);
    if (dusk > 0) { g.globalAlpha = dusk; g.drawImage(this.layers.dusk, 0, 0); }
    if (night > 0) { g.globalAlpha = night; g.drawImage(this.layers.night, 0, 0); }
    if (snow > 0) {
      g.globalAlpha = snow * SNOW_SKY_DARKEN;
      g.fillStyle = '#000000';
      g.fillRect(0, 0, SW, SH);
    }
    g.globalAlpha = 1;
    this.skyTex.needsUpdate = true;
  }

  // 미니게임 무대: 시간대 빛을 약하게만 입힘 (게임하기 어렵지 않게, 땅 색 보정은 끔)
  applyMini(g, hour) {
    U.uDusk.value = 0;
    if (g.meta.indoor || g.fixedDaylight) return;
    const sc = g.scene;
    if (!g._dn) {
      const L = [];
      sc.traverse((o) => {
        if (o.isHemisphereLight) L.push({ o, c: o.color.clone(), g: o.groundColor.clone(), i: o.intensity });
        else if (o.isDirectionalLight) L.push({ o, c: o.color.clone(), i: o.intensity });
      });
      g._dn = { L, bg: sc.background?.isColor ? sc.background.clone() : null, fog: sc.fog ? sc.fog.color.clone() : null };
    }
    if (!this.ref) { const r = this.sample(12); this.ref = { lc: r.lc.clone(), hs: r.hs.clone(), hg: r.hg.clone(), hi: r.hi, li: r.li }; }
    const s = this.sample(hour), ref = this.ref, K = 0.55;
    const ratio = (c, a, b) => c.set(Math.min(2, a.r / Math.max(0.02, b.r)), Math.min(2, a.g / Math.max(0.02, b.g)), Math.min(2, a.b / Math.max(0.02, b.b)));
    const tmp = this._t ||= new THREE.Color(), one = this._one ||= new THREE.Color(1, 1, 1);
    for (const l of g._dn.L) {
      if (l.g) {
        l.o.color.copy(l.c).multiply(ratio(tmp, s.hs, ref.hs).lerp(one, 1 - K));
        l.o.groundColor.copy(l.g).multiply(ratio(tmp, s.hg, ref.hg).lerp(one, 1 - K));
        l.o.intensity = l.i * (1 + (s.hi / ref.hi - 1) * K);
      } else {
        l.o.color.copy(l.c).multiply(ratio(tmp, s.lc, ref.lc).lerp(one, 1 - K));
        l.o.intensity = l.i * (1 + (s.li / ref.li - 1) * K);
      }
    }
    const sky = tmp.copy(s.hor);
    const mix = Math.min(0.75, 0.15 + 0.6 * Math.max(s.night, s.dusk));
    if (g._dn.bg) sc.background.copy(g._dn.bg).lerp(sky, mix);
    if (g._dn.fog) sc.fog.color.copy(g._dn.fog).lerp(sky, mix);
  }

  update(hour, t, camera, snowIntensity = 0) {
    const w = this.world, s = this.sample(hour);
    const snow = Number.isFinite(snowIntensity) ? THREE.MathUtils.clamp(snowIntensity, 0, 1) : 0;
    const sunlight = 1 - (1 - SNOW_SUNLIGHT_REMAINING) * snow;
    w.scene.fog.color.copy(s.hor).multiplyScalar(1 - SNOW_SKY_DARKEN * snow);
    const vf = w.viewFog || 1; // 남산 전망대에서 보는 동안 안개를 멀리 (tour.js VIEW)
    w.scene.fog.near = (75 - 15 * s.dusk) * vf; w.scene.fog.far = (165 - 15 * s.dusk) * vf;
    w.hemi.color.copy(s.hs); w.hemi.groundColor.copy(s.hg); w.hemi.intensity = s.hi;
    // 야간에도 같은 방향광을 쓰므로 일몰 시각에 배율을 해제하면 갑자기 밝아진다.
    // 눈이 그칠 때에만 원래 밝기로 되돌린다.
    w.sun.color.copy(s.lc); w.sun.intensity = s.li * sunlight;
    w.amb.color.copy(s.ac); w.amb.intensity = s.ai;
    U.night.value = s.night;
    U.uDusk.value = s.dusk;
    U.uNight.value = s.night;
    w.setLamps?.(Math.max(s.dusk * 0.9, s.night));
    this.drawSky(s.dusk, s.night, snow);
    this.skyDome.position.copy(camera.position);
    this.starDome.rotation.y = t * CLOUD_SPEED / CW * Math.PI * 2 * 0.1;
    for (const points of this.starDome.children) points.material.opacity = s.night; // 별은 낮에도 같은 자리에 있지만 밝은 하늘에 가려 보이지 않는다.
    this.starDome.visible = s.night > 0.01;
    const cloudColor = (this._cloudColor ||= new THREE.Color()).set('#ffffff')
      .lerp(this._duskCloudColor ||= new THREE.Color('#f5bfad'), s.dusk)
      .lerp(this._nightCloudColor ||= new THREE.Color('#a9afce'), s.night);
    const cloudDrift = t * CLOUD_WIND_SPEED / CLOUD_SHELL_RADIUS;
    const cos = Math.cos(cloudDrift), sin = Math.sin(cloudDrift);
    for (const [index, cloud] of this.cloudSprites.entries()) {
      // 월드 중심의 구면을 따라 흐른다. 관찰자가 이동해도 구름 면이나 위치를 따라 옮기지 않는다.
      cloud.rotation.y = cloudDrift;
      const center = cloud.userData.center;
      const centerX = center.x * cos + center.z * sin;
      const centerZ = center.z * cos - center.x * sin;
      const elevation = Math.atan2(center.y - camera.position.y,
        Math.hypot(centerX - camera.position.x, centerZ - camera.position.z));
      cloud.material.color.copy(cloudColor);
      cloud.material.opacity = 0.94 * cloudPresence(index, t) * cloudZenithOpacity(elevation);
      cloud.visible = cloud.material.opacity > 0.01;
    }
    const horizonDip = seaHorizonDip(camera.position.y, w.water?.position.y ?? -0.55, U.uCurve.value);
    for (const [kind, disc] of [['sun', this.sunDisc], ['moon', this.moonDisc]]) {
      const direction = celestialDirection(hour, kind, this._bodyDir ||= new THREE.Vector3());
      // 원판의 아래쪽은 바다 곡률로 내려간 수평선에서 자른다.
      // 원판이 완전히 아래로 내려가면 visible=false 로 렌더링을 건너뛴다.
      const horizonUv = direction ? 0.5 - direction.y * SKY_BODY_DISTANCE / disc.scale.y : 1;
      const visible = !!direction && horizonUv < 0.5 + 23 / 128;
      if (disc.visible !== visible) {
        disc.visible = visible;
      }
      disc.material.opacity = visible ? (kind === 'sun' ? sunlight : 1) : 0;
      if (visible) {
        disc.userData.horizon.value = horizonUv;
        disc.position.copy(camera.position).addScaledVector(lowerToSeaHorizon(direction, horizonDip), SKY_BODY_DISTANCE);
      }
    }

    // 해가 지면 약한 야간 방향광은 남기되 실시간 그림자와 발밑 원형 그림자는 끈다.
    const castSunShadow = hour > SUNRISE && hour < SUNSET;
    if (w.sun.castShadow !== castSunShadow) setWorldSunShadows(w.scene, w.sun, castSunShadow);
    // 빛 방향 (sunDirection · 섬 시각 몇 분마다 한 번씩만 바뀜)
    w.sunOffset.copy(sunDirection(hour, s.dusk, s.night, _sun).multiplyScalar(30));
  }

  dispose() {
    this._disposed = true;
    for (const atlas of this.cloudAtlases || []) atlas.onload = null;
    this.world.scene.remove(this.sunDisc, this.moonDisc, this.skyDome, this.cloudField);
    for (const disc of [this.sunDisc, this.moonDisc]) { disc.material.map.dispose(); disc.material.dispose(); }
    for (const points of this.starDome.children) { points.material.dispose(); points.geometry.dispose(); }
    this.starTexture.dispose();
    for (const cloud of this.cloudSprites) { cloud.material.dispose(); cloud.geometry.dispose(); }
    for (const texture of this.cloudTextures) texture.dispose();
    this.skyTex.dispose();
  }
}
