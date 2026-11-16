import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { loadGlb, fitBody, toonify, templateWheels, toTemplate } from '../game/myVehicle.js';
import { applyWheelChoice } from '../game/wheelChoice.js';
import { Avatar, defaultLook } from '../game/character.js';
import { applySeat, readSeat, validateSeat, seatAnchor, seatFromPoint, seatBounds, registerSeatAvatar } from '../game/seatEdit.js';
import { bodyTop, sizeOf, seatScale } from '../game/driverSeat.js';
import { PERSON } from '../game/seoulMap.js';
import { renderOffWorld } from '../game/toon.js';
import { releaseRenderer } from '../game/webglGuard.js';
import { applyVehicleAppearance, instantiateVehicleModel, disposeVehicleAppearance,disposeVehicleSourceMaterials, paintSlotOf } from '../game/vehicleAppearance.js';
import { surfaceVisible } from '../game/visualModel.js';

// partPick: 부위 색칠 모드 (1116 미리 만든 차) — 차를 누르면 onPickPart(부위). 돌리기는 그대로 된다 (짧게 누르기만 고름)
export default function VehicleSeatPreview({ item, seat, look, pickMode, onPick, onReady, partPick = false, onPickPart }) {
  const host = useRef(null), live = useRef({ seat, pickMode, onPick, onReady,appearance:item.appearance, partPick, onPickPart });
  live.current = { seat, pickMode, onPick, onReady,appearance:item.appearance, partPick, onPickPart };
  const [error, setError] = useState('');
  useEffect(() => {
    const element = host.current;
    if (!element || !item.glbUrl) return;
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
    catch { setError('3D 미리보기를 시작하지 못했습니다.'); return; }
    const scene = new THREE.Scene(), root = new THREE.Group(); scene.add(root);
    const camera = new THREE.PerspectiveCamera(40, 1, .01, 100);
    camera.position.set(4, 3, 5);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, .8, 0); controls.minDistance = 1; controls.maxDistance = 15;
    scene.add(new THREE.HemisphereLight('#ffffff', '#cfe6d8', 2.2));
    const light = new THREE.DirectionalLight('#fff6e0', 1.6); light.position.set(3, 6, 4); scene.add(light);
    scene.add(new THREE.GridHelper(8, 16));
    element.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = 'none';
    const resize = () => {
      const width = element.clientWidth || 480, height = element.clientHeight || 320;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(width, height);
      camera.aspect = width / height; camera.updateProjectionMatrix();
    };
    resize(); const observer = new ResizeObserver(resize); observer.observe(element);
    const avatar = new Avatar(look ?? defaultLook(), { height: 1.7 });
    registerSeatAvatar(avatar);
    const size = sizeOf(avatar, true); scene.add(avatar.root); avatar.root.visible = false;
    const marker = new THREE.Mesh(new THREE.SphereGeometry(.055, 12, 8), new THREE.MeshBasicMaterial({ color: '#ff3575', depthTest: false }));
    marker.renderOrder = 100; marker.visible = false; root.add(marker);
    const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
    let body, source, disposed = false, raf, down,appliedAppearance;
    const template = toTemplate(item);
    loadGlb(item.glbUrl).then(obj => {
      if (disposed) { dispose(obj); return; }
      source = obj;
      body = instantiateVehicleModel(fitBody(toonify(obj))); root.add(body); applyVehicleAppearance(body, item.appearance);
      if (applyWheelChoice(body, item.appearance?.wheels ?? 'auto').templateWheels === 'template') root.add(templateWheels(template));
      const [x,y,z] = template.attachment.seat;
      const bounds = seatBounds(body);
      const autoScale = seatScale({ headTop: size.top, hip: size.hip, carTop: bodyTop(body), seatY: y, base: PERSON });
      let automatic = null;
      try { automatic = seatFromPoint(body, new THREE.Vector3(x,y,z), validateSeat({ schemaVersion: 1, position: [0,0,0], yawDegrees: 0, avatarScale: autoScale * size.top / (Math.max(bounds.size.x,bounds.size.y,bounds.size.z)*.5) })); } catch { /* Surface selection remains available if automatic pose is outside edit bounds. */ }
      live.current.onReady?.(automatic);
    }).catch(() => { if (!disposed) setError('차체를 불러오지 못했습니다. 다시 조회하세요.'); });
    const pointerDown = e => { down = { x: e.clientX, y: e.clientY, id: e.pointerId }; };
    const pointerUp = e => {
      if (!down || down.id !== e.pointerId || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || !body) return;
      const partPick = live.current.partPick && !live.current.pickMode;
      if (!live.current.pickMode && !partPick) return;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.set((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1);
      ray.setFromCamera(mouse, camera);
      const hit = ray.intersectObject(body, true).find(hit=>surfaceVisible(hit.object,body));
      if (hit && partPick) { const slot = paintSlotOf(hit.object, hit.face?.materialIndex); if (slot) live.current.onPickPart?.(slot); }
      else if (hit) live.current.onPick(seatFromPoint(body, hit.point, live.current.seat));
      down = null;
    };
    renderer.domElement.addEventListener('pointerdown', pointerDown);
    renderer.domElement.addEventListener('pointerup', pointerUp);
    const frame = () => {
      if (disposed) return;
      controls.enableRotate = !live.current.pickMode; controls.enablePan = !live.current.pickMode; controls.update();
      if (body) {
        if(appliedAppearance!==live.current.appearance) { applyVehicleAppearance(body,live.current.appearance); appliedAppearance=live.current.appearance; }
        avatar.seatPose(1, true); avatar.root.visible = true;
        const value = readSeat(live.current.seat);
        if (!applySeat(avatar, { body, root }, value, { hip: size.hip, height: size.top })) {
          const [x, y, z] = template.attachment.seat;
          const scale = seatScale({ headTop: size.top, hip: size.hip, carTop: bodyTop(body), seatY: y, base: PERSON });
          avatar.root.scale.setScalar(scale); avatar.root.position.set(x, y - size.hip * scale, z); avatar.root.rotation.y = 0;
        }
        const anchor = seatAnchor(body, value); marker.visible = !!anchor; if (anchor) marker.position.copy(anchor);
      }
      renderOffWorld(renderer, scene, camera); raf = requestAnimationFrame(frame);
    };
    frame();
    return () => {
      disposed = true; cancelAnimationFrame(raf); observer.disconnect(); controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', pointerDown); renderer.domElement.removeEventListener('pointerup', pointerUp);
      // Avatar, toon materials and template wheels use global caches; never dispose them here.
      avatar.dispose();
      disposeVehicleAppearance(body);
      if (source) {
        const geometries = new Set();source.traverse(o=>{if(o.geometry)geometries.add(o.geometry);});
        geometries.forEach(g=>g.dispose());disposeVehicleSourceMaterials(source);
      }
      marker.geometry.dispose(); marker.material.dispose();
      releaseRenderer(renderer);
    };
  }, [item.assetId, item.glbUrl, look]);
  return <>
    <div ref={host} className="seat-preview" aria-label="차량과 탑승 캐릭터 착석 미리보기" />
    {error && <p role="alert">{error}</p>}
  </>;
}

function dispose(root) {
  const geometries = new Set(), materials = new Set();
  root.traverse(o => { if (o.geometry) geometries.add(o.geometry); for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m) materials.add(m); });
  geometries.forEach(g => g.dispose()); materials.forEach(m => { for (const value of Object.values(m)) if (value?.isTexture) value.dispose(); m.dispose(); });
}
