import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { releaseRenderer } from '../game/webglGuard.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { useI18n } from '../i18n.js';

// 물고기 도감 상세의 3D (드래그 회전 · 확대). 상세를 열 때만 이 파일을 불러온다 (React.lazy).
// url = 승인된 GLB (모바일은 낮은 LOD). 불러오지 못하면 onFail 로 2D 로 돌아간다.
export default function FishModelView({ url, name, mobile = false, onFail }) {
  const { t } = useI18n();
  const hostRef = useRef(null);
  const [state, setState] = useState('loading');
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !url) return undefined;
    let alive = true;
    const renderer = new THREE.WebGLRenderer({ antialias: !mobile, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 2));
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6f8193, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(2, 4, 3); scene.add(sun);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false; controls.enableDamping = true;
    let model = null, reach = 1;
    const center = new THREE.Vector3();
    const resize = () => {
      const width = host.clientWidth || 300, height = host.clientHeight || 200;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      const d = (reach * 1.6) / Math.min(camera.aspect, 1);
      camera.position.copy(center).add(new THREE.Vector3(0, d * 0.35, d)); // 옆모습 (머리 = +X)
      camera.updateProjectionMatrix(); controls.update();
    };
    new GLTFLoader().load(url, (gltf) => {
      if (!alive) return;
      model = gltf.scene;
      scene.add(model);
      const box = new THREE.Box3().setFromObject(model);
      box.getCenter(center);
      const size = box.getSize(new THREE.Vector3());
      reach = Math.max(size.x, size.y, size.z, 0.1);
      controls.target.copy(center);
      controls.minDistance = reach * 0.6; controls.maxDistance = reach * 5;
      resize();
      setState('ready');
    }, undefined, () => { if (alive) { setState('error'); onFail?.(); } });
    const observer = new ResizeObserver(resize); observer.observe(host); resize();
    renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
    return () => {
      alive = false;
      observer.disconnect(); renderer.setAnimationLoop(null); controls.dispose();
      model?.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.geometry?.dispose();
        (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => { m?.map?.dispose(); m?.dispose(); });
      });
      releaseRenderer(renderer);
    };
  }, [url, mobile, onFail]);
  return (
    <div className="fishdex-3d-wrap">
      <div ref={hostRef} className="fishdex-3d" role="img" aria-label={t('fish3dAria', { name })} />
      <small>{state === 'loading' ? t('fish3dModelLoading') : state === 'error' ? t('fish3dModelFailed') : t('fish3dControls')}</small>
    </div>
  );
}
