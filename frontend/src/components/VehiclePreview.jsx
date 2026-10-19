import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { loadGlb } from '../game/myVehicle.js';

// ============================================================
//  만들어진 차 돌려 보기
//  - 섬에 들어가기 전에 "이게 내가 그린 차가 맞나"를 확인하는 창
//  - 드래그로 돌리고, 가만히 두면 천천히 돈다
//  - 바닥 격자를 깔아 둠: 차가 땅에 붙어 있는지(y=0) 눈으로 보임
// ============================================================
export default function VehiclePreview({ url, height = 280 }) {
  const hostRef = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !url) return undefined;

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

    loadGlb(url)
      .then((obj) => {
        if (disposed) return;
        pivot.add(obj);
        // 차마다 크기가 달라서 화면에 꽉 차게 카메라를 맞춘다
        const box = new THREE.Box3().setFromObject(obj);
        const size = new THREE.Vector3(); box.getSize(size);
        const center = new THREE.Vector3(); box.getCenter(center);
        obj.position.x -= center.x;
        obj.position.z -= center.z;
        const reach = Math.max(size.x, size.y, size.z) || 2;
        camera.position.set(reach * 1.5, reach * 0.9, reach * 1.8);
        camera.lookAt(0, size.y * 0.45, 0);
      })
      .catch(() => { /* 못 불러오면 빈 바닥만 보인다. 창을 깨뜨리지는 않음 */ });

    const onDown = (e) => { dragging = true; auto = false; lastX = e.clientX; };
    const onMove = (e) => { if (dragging) { spin += (e.clientX - lastX) * 0.01; lastX = e.clientX; } };
    const onUp = () => { dragging = false; };
    renderer.domElement.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (auto) spin += 0.006;
      pivot.rotation.y = spin;
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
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
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [url, height]);

  return <div className="veh-preview" ref={hostRef} style={{ height }} />;
}
