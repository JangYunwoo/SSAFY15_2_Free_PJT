// ============================================================
//  그린 탈것 재질 (무광 · 유광 · 메탈릭) — 섬의 툰 재질(toonMat) 위에서만 바꾼다
//  - 크롬·환경 반사는 쓰지 않는다 (vehicle-visual-style-spec: 금속 재질 금지 → 메탈릭도 "툰 명암 + 차가운 가장자리 빛")
//  - 재질을 바꿀 때 셰이더를 다시 만들지 않게: 가장자리 빛은 uniform, 명암 단계는 gradientMap 텍스처만 바꿈
// ============================================================
import * as THREE from 'three';
import { toonMat } from '../../game/toon.js';

function ramp(steps) {
  const t = new THREE.DataTexture(new Uint8Array(steps), steps.length, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}

// 명암 단계 · 가장자리 빛 세기 · 빛 색
export const FINISH_STYLE = {
  matte: { ramp: [100, 180, 255], rim: 0, rimColor: '#ffffff' },          // 섬 기본 3단 (toon.js gradientMap 과 같은 값)
  glossy: { ramp: [115, 195, 240, 255], rim: 0.22, rimColor: '#fff6e0' }, // 밝은 하이라이트 한 단 + 따뜻한 윤기
  metallic: { ramp: [70, 140, 215, 255], rim: 0.34, rimColor: '#d6e6ff' }, // 대비 큰 명암 + 차가운 가장자리
};
const RAMPS = {};
const rampOf = (finish) => (RAMPS[finish] ??= ramp(FINISH_STYLE[finish].ramp));

/** toonMat 에 가장자리 빛(uniform)을 단다. 기존 지평선·노을 패치(stylize)는 그대로 거친 뒤 덧붙임 */
export function finishMat(params) {
  return withRim(toonMat(params));
}

/** 이미 만든 툰 재질에 가장자리 빛 uniform 을 단다 (꾸민 차 칠 재질도 같은 마감을 쓴다) */
export function withRim(m) {
  const base = m.onBeforeCompile;
  const uniforms = { uRim: { value: 0 }, uRimColor: { value: new THREE.Color('#ffffff') } };
  m.onBeforeCompile = (sh, r) => {
    base.call(m, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRim; uniform vec3 uRimColor;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float siRim = 1.0 - max(dot(normalize(vViewPosition), normal), 0.0);
        totalEmissiveRadiance += uRimColor * smoothstep(0.5, 1.0, siRim) * uRim;`);
  };
  m.customProgramCacheKey = () => 'seoulisland-toon-finish';
  m.userData.finishUniforms = uniforms;
  return m;
}

/** 재질 하나에 마감 적용 (uniform · gradientMap 만) */
export function applyFinish(material, finish = 'matte') {
  const s = FINISH_STYLE[finish] ?? FINISH_STYLE.matte;
  material.gradientMap = rampOf(FINISH_STYLE[finish] ? finish : 'matte');
  const u = material.userData.finishUniforms;
  if (u) { u.uRim.value = s.rim; u.uRimColor.value.set(s.rimColor); }
  material.userData.finish = finish;
}
