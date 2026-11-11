import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { releaseRenderer } from '../game/webglGuard.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ITEMS } from '../data/catalog.js';
import { makeFurniture } from '../game/furniture.js';
import { useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';

export function keepFurniturePanelSize(event) {
  const panel = event.currentTarget.closest('#shopPanel');
  if (panel && !panel.style.height) {
    const style = getComputedStyle(panel);
    const extra = style.boxSizing === 'border-box' ? 0 :
      parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    panel.style.height = `${panel.getBoundingClientRect().height - extra}px`;
  }
}

export default function FurniturePreview({ itemId }) {
  const { language, t } = useI18n();
  const hostRef = useRef(null);
  const item = ITEMS[itemId];
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !item) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x778899, 2.5));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(3, 5, 4); scene.add(light);
    const model = makeFurniture(item);
    // 게임에서 공유하는 자원은 미리보기 종료 시 해제하지 않는다.
    model.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.geometry = obj.geometry.clone();
      obj.material = Array.isArray(obj.material) ? obj.material.map((m) => m.clone()) : obj.material.clone();
    });
    scene.add(model);
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const reach = Math.max(size.x, size.y, size.z, 1);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(center);
    controls.enablePan = false; controls.enableDamping = true;
    controls.minDistance = reach; controls.maxDistance = reach * 6;
    const resize = () => {
      const width = host.clientWidth || 320, height = host.clientHeight || 140;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      const distance = reach * 1.9 / Math.min(camera.aspect, 1);
      camera.position.copy(center).add(new THREE.Vector3(distance, distance * 0.65, distance));
      camera.updateProjectionMatrix(); controls.update();
    };
    const observer = new ResizeObserver(resize); observer.observe(host); resize();
    renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
    return () => {
      observer.disconnect(); renderer.setAnimationLoop(null); controls.dispose();
      model.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.geometry.dispose();
        (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose());
      });
      releaseRenderer(renderer);
    };
  }, [item]);
  if (!item) return null;
  const name = localizeItemName(item.name, item.id, language);
  return <section className="furniture-preview" aria-label={t('furniturePreviewAria', { name })}>
    <b>{t('furniturePreviewTitle', { name })}</b>
    <div ref={hostRef} className="furniture-preview-canvas" />
    <small>{t('furniturePreviewHint')}</small>
  </section>;
}
