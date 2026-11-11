import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { releaseRenderer } from '../game/webglGuard.js';
import { Avatar, defaultLook } from '../game/character.js';
import { useI18n } from '../i18n.js';

export default function DrawnHairPreview({ art, look, mode }) {
  const { t } = useI18n();
  const hostRef = useRef(null);
  // 모습은 값으로 비교: 부르는 쪽이 매번 새 객체({ ...look })를 넘겨도 렌더러(WebGL 연결)를 다시 만들지 않게
  const lookKey = JSON.stringify(look || {});
  useEffect(() => {
    const host = hostRef.current; if (!host || !art) return undefined;
    const look = JSON.parse(lookKey);
    const width = host.clientWidth || 420, height = 300;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(width, height); host.append(renderer.domElement);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 20);
    scene.add(new THREE.HemisphereLight('#ffffff', '#cfe6d8', 2.4));
    const sun = new THREE.DirectionalLight('#fff6e0', 1.5); sun.position.set(3, 5, 4); scene.add(sun);
    const avatar = new Avatar({ ...defaultLook(), ...look, type: 'human', hairItem: 'none', ...(mode === 'surface' ? { drawnHairMode: 'surface', drawnHairSurfaceArt: art } : { drawnHairArt: art }) }, { height: 1.7 });
    scene.add(avatar.root); camera.position.set(0, 1.42, 3.6); camera.lookAt(0, 1.35, 0);
    let frame = 0, spin = -0.18; const tick = () => { frame = requestAnimationFrame(tick); spin += 0.004; avatar.root.rotation.y = Math.sin(spin) * 0.38; renderer.render(scene, camera); }; tick();
    return () => { cancelAnimationFrame(frame); avatar.dispose(); releaseRenderer(renderer); };
  }, [art, lookKey, mode]);
  return <div className="veh-preview" ref={hostRef} style={{ height: 300 }} aria-label={t('hairPreviewAria')} />;
}
