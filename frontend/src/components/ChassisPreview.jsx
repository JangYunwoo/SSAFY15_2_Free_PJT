import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CHASSIS, makeChassisModel } from '../game/vehicleChassis.js';
import { DEFAULT_BODY_COLOR } from '../game/myVehicle.js';
import { disposeCustomizedBody } from '../vehicle/vehicleAppearance.js';

// ============================================================
//  상점 · 차고의 차종 차 미리보기 (섬과 같은 makeChassisBody · 같은 툰 재질)
//  - 렌더러 하나를 열어 두고 차종·등급이 바뀌면 차만 갈아 끼운다
//  - 차체 geometry · 재질은 섬의 다른 차와 같이 쓰는 캐시라 dispose 하지 않는다. 공유 표시가 없는 것(바퀴 타이어)만 놓음
//  - 카메라는 가장 긴 차(외형 최대 2.70) 기준으로 고정: 차종끼리 크기 차이가 그대로 보인다
// ============================================================
const REACH = Math.max(...Object.values(CHASSIS).map((c) => Math.max(c.look.length, c.look.width, c.look.height)));

function release(obj) {
  obj.traverse((o) => { if (o.isMesh && !o.geometry?.userData?.shared) o.geometry?.dispose?.(); });
  // 꾸민 차(편집기 주행 모습)는 그 차가 가진 칠 · 스티커 texture 재질만 놓음 (공유 캐시는 그대로)
  if (obj.userData?.lookBody) disposeCustomizedBody(obj.userData.lookBody);
}

// model 을 주면 그 차를 그대로 보여 준다 (편집기 "주행 모습" — lookBody.buildLookModel). 받은 model 은 이 미리보기가 정리한다
export default function ChassisPreview({ bodyClass = 'OPEN', grade = 'COMMON', realModel = null, color = DEFAULT_BODY_COLOR, height = 180, model = null, label = null }) {
  const hostRef = useRef(null);
  const stageRef = useRef(null); // { pivot, car }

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
    const tick = () => { raf = requestAnimationFrame(tick); spin += 0.008; pivot.rotation.y = spin; renderer.render(scene, camera); };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      const car = stageRef.current?.car;
      if (car) release(car);
      stageRef.current = null;
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [height]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (stage.car) { stage.pivot.remove(stage.car); release(stage.car); }
    stage.car = model ?? makeChassisModel(bodyClass, color, { grade, realModel });
    stage.pivot.add(stage.car);
  }, [bodyClass, grade, realModel, color, height, model]);

  return <div className="vm-preview" ref={hostRef} style={{ height }} role="img" aria-label={label ?? `${bodyClass} ${grade} 차 미리보기`} />;
}
