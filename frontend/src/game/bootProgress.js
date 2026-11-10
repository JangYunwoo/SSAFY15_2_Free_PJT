// ============================================================
//  처음 들어갈 때 로딩 진행률 (LoadingScreen.jsx 가 ui.boot 를 그림)
//  - 단계(글꼴 · 섬 짓기 · 내 기록 · 화면 준비)는 끝날 때마다 몫만큼 채움
//  - 3D 모델 · 그림(GLB · 텍스처)은 three.js 기본 로딩 관리자가 센 "받은 개수 / 받을 개수" 로 채움
//  - 받을 개수가 늘면 비율이 잠깐 줄 수 있어서, 보여 주는 값은 줄어들지 않게 둠
// ============================================================
import * as THREE from 'three';
import { ui } from './ui.js';

// [단계, 몫(%)] — 다 더하면 100
export const BOOT_STEPS = Object.freeze([
  ['fonts', 10],
  ['world', 20],
  ['assets', 45],
  ['save', 10],
  ['warm', 15],
]);

// 끝난 단계 + 받은 파일 비율 → 0~100 정수 (100 은 finish 때만)
//  partial: 아직 안 끝난 단계가 얼마나 했는지 (0~1 · 섬 GPU 올리기처럼 오래 걸리는 단계)
export function bootPercent(done, loaded = 0, total = 0, partial = {}) {
  let pct = 0;
  for (const [step, weight] of BOOT_STEPS) {
    if (done.has(step)) pct += weight;
    else if (step === 'assets' && total > 0) pct += weight * Math.min(1, loaded / total);
    else if (partial[step] > 0) pct += weight * Math.min(1, partial[step]);
  }
  return Math.max(0, Math.min(99, Math.floor(pct)));
}

// 개발자 도구 Performance 탭 · 측정 스크립트에서 보는 'boot:<이름>' 구간 (화면에는 영향 없음)
export function bootMeasure(name, start) {
  try { performance.measure(`boot:${name}`, { start, end: performance.now() }); } catch { /* measure 를 못 쓰는 브라우저 */ }
}

export function startBootProgress(manager = THREE.DefaultLoadingManager, report = (boot) => ui.set({ boot })) {
  const done = new Set();
  let loaded = 0, total = 0, shown = 0, step = BOOT_STEPS[0][0], finished = false;
  const began = { [step]: performance.now() }, partial = {};
  const prev = { onStart: manager.onStart, onProgress: manager.onProgress, onLoad: manager.onLoad, onError: manager.onError };
  const push = () => {
    if (finished) return;
    shown = Math.max(shown, bootPercent(done, loaded, total, partial));
    report({ pct: shown, step, loaded, total });
  };
  const count = (_url, l, t) => { loaded = l; total = t; push(); };
  manager.onStart = (url, l, t) => { count(url, l, t); prev.onStart?.(url, l, t); };
  manager.onProgress = (url, l, t) => { count(url, l, t); prev.onProgress?.(url, l, t); };
  manager.onError = (url) => { loaded += 1; push(); prev.onError?.(url); }; // 못 받은 파일도 "끝난 것"으로 셈 (막대가 멈추지 않게)
  manager.onLoad = () => { loaded = total; push(); prev.onLoad?.(); };
  push();
  return {
    // 이 단계를 시작함 (화면 아래 안내 글자)
    step(name) { step = name; began[name] = performance.now(); push(); },
    // 이 단계가 끝남 → 그 몫만큼 채움
    done(name) { done.add(name); if (began[name] != null) bootMeasure(name, began[name]); push(); },
    // 이 단계를 k(0~1) 만큼 함 → 그 몫의 k 만큼 채움
    progress(name, k) { partial[name] = k; push(); },
    // 다 끝남: 100% 를 보여 주고 로딩 관리자를 원래대로
    finish() {
      if (finished) return;
      Object.assign(manager, prev);
      report({ pct: 100, step: 'ready', loaded, total });
      finished = true;
    },
    // 실패 · 정리: 관리자만 원래대로 (화면 값은 그대로)
    stop() { if (!finished) { Object.assign(manager, prev); finished = true; } },
  };
}
