import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DEFAULT_LOOK } from '../game/car.js';
import { templateWheels } from '../game/myVehicle.js';
import { chassisFor, mountBody } from '../vehicle/drawing3d/chassis.js';

// ============================================================
//  그린 탈것 3D 미리보기: 드래그로 돌리고 휠·두 손가락으로 확대
//  - 섬에서 탈 때와 같은 몸통(mountBody) · 같은 섀시 바퀴(templateWheels) · 같은 툰 재질
//  - 가만히 두면 천천히 돈다. 한 번 만지면 멈춘다
//  - model.texture 를 꾸미기가 바꾸면 다음 프레임에 그대로 보인다 (모델을 다시 만들지 않음)
// ============================================================
export default function DrawnVehiclePreview({ model, template = null, height = 300, label = '3D 미리보기' }) {
  const hostRef = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !model) return undefined;
    const width = host.clientWidth || 480;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(width, height);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#ffffff', '#cfe6d8', 2.2));
    const sun = new THREE.DirectionalLight('#fff6e0', 1.6);
    sun.position.set(3, 6, 4);
    scene.add(sun);
    scene.add(new THREE.GridHelper(8, 16, '#bcd7c6', '#e2efe7'));

    const tpl = template ?? chassisFor(model);
    const pivot = new THREE.Group();
    pivot.add(mountBody(model, tpl));
    pivot.add(templateWheels(tpl));
    scene.add(pivot);

    const reach = Math.max(DEFAULT_LOOK.width, DEFAULT_LOOK.height, DEFAULT_LOOK.length, model.size?.height ?? 0);
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(reach * 1.5, reach * 0.9, reach * 1.8);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, (model.size?.height ?? DEFAULT_LOOK.height) * 0.5, 0);
    controls.enablePan = false; controls.enableDamping = true;
    controls.minDistance = reach * 0.9; controls.maxDistance = reach * 4;
    controls.maxPolarAngle = Math.PI * 0.49; // 땅 아래로는 안 내려감
    controls.autoRotate = true; controls.autoRotateSpeed = 1.6;
    const stopAuto = () => { controls.autoRotate = false; };
    controls.addEventListener('start', stopAuto);
    controls.update();

    const resize = () => {
      const w = host.clientWidth || width;
      renderer.setSize(w, height); camera.aspect = w / height; camera.updateProjectionMatrix();
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(host);

    let raf = 0;
    const tick = () => { raf = requestAnimationFrame(tick); controls.update(); renderer.render(scene, camera); };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      controls.removeEventListener('start', stopAuto);
      controls.dispose();
      // 몸통 지오메트리·텍스처는 model 이 주인이라 여기서 놓지 않는다. 미리보기가 만든 바퀴만 놓음
      pivot.children[1]?.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [model, template, height]);

  return <div className="veh-preview drawn-preview" ref={hostRef} style={{ height }} role="img" aria-label={label} data-testid="drawn-preview" />;
}
