import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Avatar, charTexturesSettled } from '../game/character.js';
import Portrait from './Portrait.jsx';
import { useI18n } from '../i18n.js';

export default function ShopCharacterPreview({ look, closeUp = false }) {
  const { t } = useI18n();
  const hostRef = useRef(null);
  const [fallback, setFallback] = useState(false);
  const key = JSON.stringify(look);
  useEffect(() => {
    const host = hostRef.current;
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
    catch { setFallback(true); return; }
    setFallback(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#ffffff', '#cfe6d8', 2.2));
    const sun = new THREE.DirectionalLight('#fff6e0', 2); sun.position.set(2, 5, 6); scene.add(sun);
    const avatar = new Avatar(JSON.parse(key), { height: 1.7 });
    avatar.animate(0.016, 0, {});
    avatar.meshes.forEach((mesh) => mesh.layers.set(0));
    scene.add(avatar.root); avatar.root.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false; controls.enableZoom = false;
    controls.minPolarAngle = Math.PI * 0.35; controls.maxPolarAngle = Math.PI * 0.6;
    const box = new THREE.Box3().setFromObject(closeUp ? avatar.joints.head : avatar.root);
    const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const render = () => renderer.render(scene, camera);
    const resize = () => {
      const width = host.clientWidth || 218, height = host.clientHeight || 220;
      renderer.setSize(width, height); camera.aspect = width / height;
      const half = Math.max(size.y / 2, size.x / 2 / camera.aspect) * 1.15;
      const distance = half / Math.tan(THREE.MathUtils.degToRad(15)) + size.z / 2;
      camera.position.set(center.x, center.y, center.z + distance);
      controls.target.copy(center); camera.updateProjectionMatrix(); controls.update(); render();
    };
    controls.addEventListener('change', render);
    const observer = new ResizeObserver(resize); observer.observe(host); resize();
    let live = true;
    void charTexturesSettled().then(() => { if (live) render(); });
    return () => {
      live = false; observer.disconnect(); controls.dispose(); avatar.dispose();
      renderer.dispose(); renderer.domElement.remove();
    };
  }, [key, closeUp]);
  return <section className="shop-character-preview" aria-label={t('shopItemRotateTitle')}>
    <div ref={hostRef} className="shop-character-stage">
      {fallback && <Portrait look={look} size={128} />}
    </div>
    <small>{t('shopItemRotateTitle')}</small>
  </section>;
}
