import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { releaseRenderer } from '../game/webglGuard.js';
import { CHASSIS, makeChassisModel } from '../game/vehicleChassis.js';
import { DEFAULT_BODY_COLOR } from '../game/myVehicle.js';
import { disposeCustomizedBody } from '../vehicle/vehicleAppearance.js';
import { clampZoom, dragAzimuth, orbitCamera, pinchZoom, START_AZIMUTH, VIEWS, wheelZoom, ZOOM } from '../vehicle/viewControls.js';
import { renderOffWorld } from '../game/toon.js';
import { useI18n } from '../i18n.js';

// ============================================================
//  상점 · 차고의 차종 차 미리보기 (섬과 같은 makeChassisBody · 같은 툰 재질)
//  - 렌더러 하나를 열어 두고 차종·등급이 바뀌면 차만 갈아 끼운다
//  - 차체 geometry · 재질은 섬의 다른 차와 같이 쓰는 캐시라 dispose 하지 않는다. 공유 표시가 없는 것(바퀴 타이어)만 놓음
//  - 카메라는 가장 긴 차(외형 최대 2.70) 기준으로 고정: 차종끼리 크기 차이가 그대로 보인다
//  - interactive: 끌어서 돌리기 · 휠/두 손가락 확대 · 정면/옆/뒤 단추 (편집기 3D 미리보기). 기본은 예전처럼 저절로 돎
// ============================================================
const REACH = Math.max(...Object.values(CHASSIS).map((c) => Math.max(c.look.length, c.look.width, c.look.height)));

function release(obj) {
  obj.traverse((o) => { if (o.isMesh && !o.geometry?.userData?.shared) o.geometry?.dispose?.(); });
  // 꾸민 차(편집기 주행 모습)는 그 차가 가진 칠 · 스티커 texture 재질만 놓음 (공유 캐시는 그대로)
  if (obj.userData?.lookBody) disposeCustomizedBody(obj.userData.lookBody);
}

// model 을 주면 그 차를 그대로 보여 준다 (편집기 "주행 모습" — lookBody.buildLookModel). 받은 model 은 이 미리보기가 정리한다
export default function ChassisPreview({ bodyClass = 'OPEN', grade = 'COMMON', realModel = null, color = DEFAULT_BODY_COLOR, height = 180, model = null, label = null, interactive = false }) {
  const { t } = useI18n();
  const hostRef = useRef(null);
  const stageRef = useRef(null); // { pivot, car }
  // interactive 카메라: 그리기 루프는 ref 를 읽고, 단추 표시는 state 를 쓴다
  const cam = useRef({ azimuth: START_AZIMUTH, zoom: ZOOM.start, spinning: true });
  const [spinning, setSpinning] = useState(true);
  const [zoom, setZoomState] = useState(ZOOM.start);
  const [view, setView] = useState(null);
  const stopSpin = () => { cam.current.spinning = false; setSpinning(false); };
  const setZoom = (z) => { cam.current.zoom = clampZoom(z); setZoomState(cam.current.zoom); };
  const lookFrom = (v) => { stopSpin(); cam.current.azimuth = VIEWS[v]; setView(v); };
  const toggleSpin = () => { cam.current.spinning = !cam.current.spinning; setSpinning(cam.current.spinning); if (cam.current.spinning) setView(null); };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
    catch { return undefined; } // WebGL 이 없으면 미리보기 없이 상점만
    const width = host.clientWidth || 320;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(width, height);
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 50);
    camera.position.set(REACH * 1.25, REACH * 0.7, REACH * 1.5);
    camera.lookAt(0, 0.5, 0);
    scene.add(new THREE.HemisphereLight('#ffffff', '#cfe6d8', 2.2));
    const sun = new THREE.DirectionalLight('#fff6e0', 1.6); sun.position.set(3, 6, 4); scene.add(sun);
    const pivot = new THREE.Group(); scene.add(pivot);
    stageRef.current = { pivot, car: null };
    let raf = 0, spin = 0.6;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (interactive) {
        const c = cam.current;
        if (c.spinning) c.azimuth += 0.008;
        const p = orbitCamera(c.azimuth, c.zoom, REACH);
        camera.position.set(p.x, p.y, p.z);
        camera.lookAt(0, 0.5, 0);
      } else { spin += 0.008; pivot.rotation.y = spin; }
      renderOffWorld(renderer, scene, camera);
    };
    tick();
    // 끌어서 돌리기 · 두 손가락 확대 · 휠 확대 (interactive 일 때만)
    const el = renderer.domElement;
    const pointers = new Map();
    let pinch = null;
    const down = (e) => { pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture?.(e.pointerId); stopSpin(); setView(null);
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: cam.current.zoom }; } };
    const move = (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinch) { const [a, b] = [...pointers.values()]; setZoom(pinchZoom(pinch.zoom, pinch.dist, Math.hypot(a.x - b.x, a.y - b.y))); return; }
      cam.current.azimuth += dragAzimuth(e.clientX - prev.x, el.clientWidth);
    };
    const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; };
    const wheel = (e) => { e.preventDefault(); stopSpin(); setZoom(wheelZoom(cam.current.zoom, e.deltaY)); };
    if (interactive) {
      el.style.touchAction = 'none';
      el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      el.addEventListener('wheel', wheel, { passive: false });
    }
    return () => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      cancelAnimationFrame(raf);
      const car = stageRef.current?.car;
      if (car) release(car);
      stageRef.current = null;
      releaseRenderer(renderer);
    };
  }, [height, interactive]); // eslint-disable-line react-hooks/exhaustive-deps -- 카메라 조작 함수는 ref 만 바꾼다

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (stage.car) { stage.pivot.remove(stage.car); release(stage.car); }
    stage.car = model ?? makeChassisModel(bodyClass, color, { grade, realModel });
    stage.pivot.add(stage.car);
  }, [bodyClass, grade, realModel, color, height, model]);

  const preview = <div className="vm-preview" ref={hostRef} style={{ height }} role="img" aria-label={label ?? t('vehicleChassisPreview', { bodyClass, grade })} />;
  if (!interactive) return preview;
  return (
    <div className="vm-orbit">
      {preview}
      <div className="vm-orbit-tools" role="group" aria-label={t('vehiclePreviewControls')}>
        {Object.keys(VIEWS).map((v) => (
          <button key={v} type="button" className={`btn${view === v ? ' green' : ''}`} aria-pressed={view === v} onClick={() => lookFrom(v)}>{t(`vehicleView${v[0].toUpperCase()}${v.slice(1)}`)}</button>
        ))}
        <button type="button" className="btn" aria-label={t('vehicleZoomIn')} disabled={zoom >= ZOOM.max} onClick={() => { stopSpin(); setZoom(cam.current.zoom + ZOOM.step); }}>＋</button>
        <button type="button" className="btn" aria-label={t('vehicleZoomOut')} disabled={zoom <= ZOOM.min} onClick={() => { stopSpin(); setZoom(cam.current.zoom - ZOOM.step); }}>－</button>
        <button type="button" className={`btn${spinning ? ' green' : ''}`} aria-pressed={spinning} onClick={toggleSpin}>{t(spinning ? 'vehicleAutoRotateStop' : 'vehicleAutoRotateStart')}</button>
      </div>
      <small className="garage-note">{t('vehiclePreviewControlHelp')}</small>
    </div>
  );
}
