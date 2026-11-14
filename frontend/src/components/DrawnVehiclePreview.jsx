import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { releaseRenderer } from '../game/webglGuard.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DEFAULT_LOOK } from '../game/car.js';
import { templateWheels } from '../game/myVehicle.js';
import { chassisFor, mountBody } from '../vehicle/drawing3d/chassis.js';
import { twoViewRegionAt } from '../vehicle/drawing3d/twoView.js';
import { renderOffWorld } from '../game/toon.js';
import { useI18n } from '../i18n.js';

// ============================================================
//  그린 탈것 3D 미리보기: 드래그로 돌리고 휠·두 손가락으로 확대
//  - 섬에서 탈 때와 같은 몸통(mountBody) · 같은 섀시 바퀴(templateWheels) · 같은 툰 재질
//  - 가만히 두면 천천히 돈다. 한 번 만지면 멈춘다
//  - model.texture 를 꾸미기가 바꾸면 다음 프레임에 그대로 보인다 (모델을 다시 만들지 않음)
//  - refit 이 바뀌면 렌더러는 그대로 두고 몸통 · 바퀴만 다시 얹는다 (두께 · 바퀴 맞춤 게이지 → 바퀴 자리 · 띄움)
// ============================================================
export default function DrawnVehiclePreview({ model, template = null, height = 300, label = null, onPick = null, refit = 0 }) {
  const { t } = useI18n();
  const hostRef = useRef(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const remountRef = useRef(null), refitSeen = useRef(refit);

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

    const pivot = new THREE.Group();
    const dropWheels = () => pivot.children[1]?.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); });
    const mount = () => {
      const tpl = template ?? chassisFor(model);
      pivot.add(mountBody(model, tpl));
      pivot.add(templateWheels(tpl));
    };
    mount();
    remountRef.current = () => { dropWheels(); pivot.clear(); mount(); };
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

    // 누르기(끌지 않고 떼기) = 몸통의 한 점 고르기: 옆면이면 텍스처 좌표(u, v · v 아래로), 두께 면이면 side='edge'
    //  꾸미기가 영역 고르기·스티커 붙이기에 쓴다. 회전 끌기와 겹치지 않게 5px 넘게 움직이면 무시
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down = null;
    const onDown = (e) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e) => {
      if (!down || !onPickRef.current) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 5) return;
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObject(pivot.children[0], true)[0];
      if (!hit) return;
      // 자동차(차체 + 그림 색): 차체 · 보조 조각만 고른다
      if (model.kind === 'chassis') {
        const tag = hit.object.userData.meshTag;
        if (tag === 'body' || tag === 'secondary') onPickRef.current({ side: 'slot', slot: tag });
        return;
      }
      // 앞 + 옆 두 장 몸: 그 점에서 가장 무게가 큰 그림(앞 · 옆 · 지붕 · 뒷면)의 영역
      if (model.kind === 'inflate' && model.view === 'both' && hit.face && hit.uv && hit.object.geometry === model.mesh.geometry) {
        const P = hit.object.geometry.attributes.position, local = hit.object.worldToLocal(hit.point.clone());
        const tri = new THREE.Triangle(...[hit.face.a, hit.face.b, hit.face.c].map((i) => new THREE.Vector3().fromBufferAttribute(P, i)));
        const b = tri.getBarycoord(local, new THREE.Vector3());
        onPickRef.current({ side: 'region', region: twoViewRegionAt(model, hit.face, hit.uv, b ? b.toArray() : undefined).region });
        return;
      }
      // 부풀린 몸(2판)의 1번 재질은 뒤 장(뒷면 색), 압출 몸통은 두께 면
      if (hit.face?.materialIndex === 1) onPickRef.current(model.kind === 'inflate' && hit.uv ? { side: 'back', u: hit.uv.x, v: hit.uv.y } : { side: 'edge' });
      else if (hit.uv) onPickRef.current({ side: 'face', u: hit.uv.x, v: hit.uv.y });
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    const resize = () => {
      const w = host.clientWidth || width;
      renderer.setSize(w, height); camera.aspect = w / height; camera.updateProjectionMatrix();
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(host);

    let raf = 0;
    const tick = () => { raf = requestAnimationFrame(tick); controls.update(); renderOffWorld(renderer, scene, camera); };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      controls.removeEventListener('start', stopAuto);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      controls.dispose();
      // 몸통 지오메트리·텍스처는 model 이 주인이라 여기서 놓지 않는다. 미리보기가 만든 바퀴만 놓음
      dropWheels();
      remountRef.current = null;
      releaseRenderer(renderer);
    };
  }, [model, template, height]);

  useEffect(() => {
    if (refitSeen.current === refit) return;
    refitSeen.current = refit;
    remountRef.current?.();
  }, [refit]);

  return <div className="veh-preview drawn-preview" ref={hostRef} style={{ height }} role="img" aria-label={label ?? t('drawn3dPreview')} data-testid="drawn-preview" />;
}
