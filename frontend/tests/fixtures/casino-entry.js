import * as THREE from 'three';
import { CasinoInterior } from '../../src/game/casinoInterior.js';

const renderer = new THREE.WebGLRenderer({ canvas: document.querySelector('canvas'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.setSize(1280, 720);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const failures = [];
THREE.DefaultLoadingManager.onError = (url) => failures.push(url);
window.runCasinoEntry = async (firstPerson = false) => {
  const started = performance.now();
  const room = new CasinoInterior({ rouletteFloor: true });
  room.resize(1280 / 720);
  const constructed = performance.now();
  let loaded, compiled;
  await room.prepareEntry(async (scene, camera) => {
    loaded = performance.now();
    await renderer.compileAsync(scene, camera);
    compiled = performance.now();
  });
  const warmedPrograms = renderer.info.programs.length;
  room.view.start({ fp: firstPerson });
  room.update(0, 0, new Set(), false);
  renderer.render(room.scene, room.camera);
  renderer.getContext().finish();
  await new Promise(requestAnimationFrame);
  const finished = performance.now();
  const frame = { ...renderer.info.render };
  const counts = { meshes: 0, vertices: 0, triangles: 0, texturedMeshes: 0, lights: 0 };
  const textures = new Set();
  room.scene.traverse(part => {
    if (part.isLight) counts.lights++;
    if (!part.isMesh) return;
    counts.meshes++;
    counts.vertices += part.geometry.attributes.position.count;
    counts.triangles += (part.geometry.index?.count ?? part.geometry.attributes.position.count) / 3;
    const materials = Array.isArray(part.material) ? part.material : [part.material];
    if (materials.some(material => material.map)) counts.texturedMeshes++;
    materials.forEach(material => Object.values(material).forEach(value => { if (value?.isTexture) textures.add(value); }));
  });
  window.casinoRoom = room;
  window.inspectCasinoView = (position, target) => {
    room.camera.position.set(...position);
    room.camera.lookAt(...target);
    renderer.render(room.scene, room.camera);
    renderer.getContext().finish();
  };
  return {
    firstPerson, totalMs: finished - started, constructMs: constructed - started, loadMs: loaded - constructed,
    compileMs: compiled - loaded, firstFrameMs: finished - compiled,
    failures: [...failures, ...room.assetErrors.map(error => error.asset)],
    missingTextures: [...textures].filter(texture => !texture.image || texture.image.complete === false).map(texture => texture.name || texture.id),
    counts: { ...counts, textures: textures.size, colliders: room.colliders.length, spots: room.spots.length },
    floorModels: room.scene.getObjectByName('casino-complete-floor')?.children.map(model => model.name),
    warmedPrograms, renderedPrograms: renderer.info.programs.length,
    frame, resources: performance.getEntriesByType('resource').filter(item => /\.(glb|png|webp)(\?|$)/.test(item.name)).map(item => ({ name: new URL(item.name).pathname, start: item.startTime - started, duration: item.duration, bytes: item.encodedBodySize, transferBytes: item.transferSize })),
    renderer: renderer.getContext().getParameter(renderer.getContext().getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? renderer.getContext().RENDERER),
  };
};
