import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { releaseRenderer } from '../game/webglGuard.js';
import { loadGlb, fitBody, toonify, templateWheels } from '../game/myVehicle.js';
import { applyWheelChoice } from '../game/wheelChoice.js';
import { DEFAULT_LOOK } from '../game/car.js';
import { applyVehicleAppearance, instantiateVehicleModel, vehiclePaintKind } from '../game/vehicleAppearance.js';
import { VIEWS } from '../vehicle/viewControls.js';
import { renderOffWorld } from '../game/toon.js';
import { useI18n } from '../i18n.js';

// ============================================================
//  만들어진 차 돌려 보기
//  - 섬에 들어가기 전에 "이게 내가 그린 차가 맞나"를 확인하는 창
//  - 드래그로 돌리고, 가만히 두면 천천히 돈다
//  - 바닥 격자를 깔아 둠: 차가 땅에 붙어 있는지(y=0) 눈으로 보임
//  - appearance(차체 색 초안)를 주면 모델을 다시 받지 않고 색만 바로 바꿔 보여 줌 (섬에서와 같은 셰이더)
//    onPaint(kind): 불러온 모델이 칠할 수 있는지 ('vertex-weight-v1' | 'unsupported')
// ============================================================
// views: 정면 · 왼쪽 · 오른쪽 · 후면 단추 (AI 결과 확인). 차를 돌려서 그 면을 카메라 쪽으로
const CAM_AZIMUTH = Math.atan2(1.5, 1.8); // 아래 카메라 자리(1.5R, ·, 1.8R)의 방위각
// wheels: 바퀴 방식(auto · generated · default) · onWheels(resolved): 이 모델에서 고를 수 있는 방식 · 자동 선택 이유
export default function VehiclePreview({ url, height = 280, fit = 'car', appearance = null, onPaint = null, views = false, wheels = 'auto', onWheels = null }) {
  const { t } = useI18n();
  const ctl = useRef({ want: null }); // 단추로 고른 차 회전 (그리기 루프가 읽음)
  const [view, setView] = useState(null);
  const hostRef = useRef(null);
  const bodyRef = useRef(null);
  const appearanceRef = useRef(appearance);
  const onPaintRef = useRef(onPaint);
  const [error, setError] = useState('');
  appearanceRef.current = appearance;
  onPaintRef.current = onPaint;
  const wheelsRef = useRef(wheels), onWheelsRef = useRef(onWheels);
  wheelsRef.current = wheels;
  onWheelsRef.current = onWheels;

  // 색 초안이 바뀌면 uniform 만 바꿈 (모델 다시 받기 · 셰이더 다시 컴파일 없음)
  useEffect(() => { if (bodyRef.current) applyVehicleAppearance(bodyRef.current, appearance); }, [appearance]);
  // 바퀴 방식이 바뀌면 그 자리에서 바꿔 끼움 (모델 다시 받기 없음)
  useEffect(() => { if (bodyRef.current) onWheelsRef.current?.(applyWheelChoice(bodyRef.current, wheels)); }, [wheels]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !url) return undefined;
    setError('');

    const width = host.clientWidth || 480;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(width, height);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    scene.add(new THREE.HemisphereLight('#ffffff', '#cfe6d8', 2.2));
    const sun = new THREE.DirectionalLight('#fff6e0', 1.6);
    sun.position.set(3, 6, 4);
    scene.add(sun);
    scene.add(new THREE.GridHelper(8, 16, '#bcd7c6', '#e2efe7'));

    const pivot = new THREE.Group();
    scene.add(pivot);

    let raf = 0, disposed = false, spin = 0.5, dragging = false, lastX = 0, auto = true;

    // 카메라는 기본 차(첫 번째 모델)에 맞춰 고정. 차마다 카메라를 옮기면 화면에서 차 크기가 달라 보인다
    const reach = Math.max(DEFAULT_LOOK.width, DEFAULT_LOOK.height, DEFAULT_LOOK.length);
    camera.position.set(reach * 1.5, reach * 0.9, reach * 1.8);
    camera.lookAt(0, DEFAULT_LOOK.height * 0.45, 0);

    loadGlb(url)
      .then((obj) => {
        if (disposed) return;
        // 차만 기본 차 크기로 줄여서 놓는다 (섬에서와 같은 배율 · 바닥 y=0 · 가운데)
        if (fit === 'model') {
          const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
          obj.position.sub(new THREE.Vector3(center.x, box.min.y, center.z)); pivot.add(obj);
          const reach = Math.max(size.x, size.y, size.z, 0.2);
          camera.position.set(reach * 1.5, reach, reach * 1.8); camera.lookAt(0, size.y * 0.45, 0);
        } else {
          // 섬에서 탈 때와 같은 툰 재질·파스텔 색, 같은 바퀴 정책으로 미리 보여 줌 (차체만 온 GLB 면 템플릿 바퀴를 단다)
          const body = instantiateVehicleModel(fitBody(toonify(obj)));
          applyVehicleAppearance(body, appearanceRef.current);
          bodyRef.current = body;
          pivot.add(body);
          const w = applyWheelChoice(body, wheelsRef.current); // 섬 · 다른 주민 화면과 같은 바퀴
          if (w.templateWheels === 'template') pivot.add(templateWheels());
          onWheelsRef.current?.(w);
          onPaintRef.current?.(vehiclePaintKind(body));
        }
      })
      .catch(() => { if (!disposed) { setError(t('vehiclePreviewLoadFailed')); onPaintRef.current?.('unsupported'); } });

    const onDown = (e) => { dragging = true; auto = false; lastX = e.clientX; ctl.current.want = null; setView(null); };
    const onMove = (e) => { if (dragging) { spin += (e.clientX - lastX) * 0.01; lastX = e.clientX; } };
    const onUp = () => { dragging = false; };
    renderer.domElement.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (ctl.current.want != null) { auto = false; spin = ctl.current.want; }
      else if (auto) spin += 0.006;
      pivot.rotation.y = spin;
      renderOffWorld(renderer, scene, camera);
    };
    tick();

    return () => {
      disposed = true;
      bodyRef.current = null;
      cancelAnimationFrame(raf);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      // GPU 자원은 직접 놓아 줘야 한다. 창을 여닫을 때마다 쌓이면 결국 브라우저가 느려진다
      scene.traverse((o) => {
        if (o.isMesh) {
          o.geometry?.dispose?.();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => { m?.map?.dispose?.(); m?.dispose?.(); });
        }
      });
      releaseRenderer(renderer);
    };
  }, [url, height, fit, t]);

  const look = (v) => { ctl.current.want = CAM_AZIMUTH - VIEWS[v]; setView(v); };
  return <>
    <div className="veh-preview" ref={hostRef} style={{ height }} />
    {views && (
      <div className="vm-orbit-tools" role="group" aria-label={t('vehiclePreviewDirection')}>
        {Object.keys(VIEWS).map((v) => <button key={v} type="button" className={`btn${view === v ? ' green' : ''}`} aria-pressed={view === v} onClick={() => look(v)}>{t(`vehicleView${v[0].toUpperCase()}${v.slice(1)}`)}</button>)}
      </div>
    )}
    {error && <p role="alert">{error}</p>}
  </>;
}
