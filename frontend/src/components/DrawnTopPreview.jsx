import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { releaseRenderer } from '../game/webglGuard.js';
import { Avatar, defaultLook } from '../game/character.js';
import { useI18n } from '../i18n.js';

export default function DrawnTopPreview({ art, look }) {
  const { t } = useI18n();
  const hostRef = useRef(null);
  // 모습은 값으로 비교 (새 객체가 와도 렌더러를 다시 만들지 않게)
  const lookKey = JSON.stringify(look || {});
  useEffect(() => {
    const host = hostRef.current; if (!host || !art) return undefined;
    const look = JSON.parse(lookKey);
    const width = host.clientWidth || 420, height = 320, renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(width, height); host.append(renderer.domElement);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 20);
    scene.add(new THREE.HemisphereLight('#ffffff', '#cfe6d8', 2.4)); const sun = new THREE.DirectionalLight('#fff6e0', 1.5); sun.position.set(3, 5, 4); scene.add(sun);
    const avatar = new Avatar({ ...defaultLook(), ...look, type: 'human', top: 'tee', onepiece: 'none', outer: 'none', drawnTopSurfaceArt: art }, { height: 1.7 });
    scene.add(avatar.root); camera.position.set(0, 1.16, 3.45); camera.lookAt(0, 1.05, 0);
    let frame, angle = -0.5; const tick = () => { frame = requestAnimationFrame(tick); angle += 0.004; avatar.root.rotation.y = angle; renderer.render(scene, camera); }; tick();
    return () => { cancelAnimationFrame(frame); avatar.dispose(); releaseRenderer(renderer); };
  }, [art, lookKey]);
  return <div className="veh-preview" ref={hostRef} style={{ height: 320 }} aria-label={t('clothingPreviewAria')} />;
}
