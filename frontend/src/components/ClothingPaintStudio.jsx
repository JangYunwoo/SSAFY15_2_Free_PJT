import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { releaseRenderer } from '../game/webglGuard.js';
import { Avatar, defaultLook } from '../game/character.js';
import { useI18n } from '../i18n.js';

const COLORS = ['#24242b', '#ffffff', '#ef6a6a', '#f28fac', '#f2b93b', '#72c98b', '#6da2df', '#9278d3', '#76553b'];

export default function ClothingPaintStudio({ look, onReady }) {
  const { t } = useI18n();
  const host = useRef(null), paint = useRef(null), textures = useRef([]), history = useRef([]), future = useRef([]), settings = useRef(null);
  const [color, setColor] = useState('#24242b'), [size, setSize] = useState(18), [erase, setErase] = useState(false);
  const [mirror, setMirror] = useState(false), [paintMode, setPaintMode] = useState(true), [, redraw] = useState(0);
  settings.current = { color, size, erase, mirror, paintMode };

  // 모습은 값으로 비교 (새 객체가 와도 렌더러 · 그리던 판을 다시 만들지 않게)
  const lookKey = JSON.stringify(look || {});
  useEffect(() => {
    const look = JSON.parse(lookKey);
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 512, 512); paint.current = canvas;
    onReady?.({ toBlob: () => new Promise((resolve) => canvas.toBlob(resolve, 'image/png')), isEmpty: () => false,
      data: () => ({ paintMode: 'surface', clothingTemplate: 'tee-v1' }) });
    const el = host.current; if (!el) return undefined;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(el.clientWidth || 560, 430); el.append(renderer.domElement);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, (el.clientWidth || 560) / 430, 0.1, 20);
    scene.add(new THREE.HemisphereLight('#ffffff', '#bfd8c8', 2.4));
    const sun = new THREE.DirectionalLight('#fff5df', 1.4); sun.position.set(3, 5, 4); scene.add(sun);
    const avatar = new Avatar({ ...defaultLook(), ...look, type: 'human', top: 'tee', onepiece: 'none', outer: 'none', drawnTopCanvas: canvas }, { height: 1.7 });
    scene.add(avatar.root); camera.position.set(0, 1.16, 3.45); camera.lookAt(0, 1.05, 0);
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let surfaces = [], drawing = false, rotating = false, lastX = 0, lastUv = null;
    const refreshSurfaces = () => {
      surfaces = avatar.meshes.filter((mesh) => mesh.userData.clothingPaint && mesh.visible);
      textures.current = [...new Set(surfaces.map((mesh) => mesh.userData.clothingPaintTexture).filter(Boolean))];
    };
    const hit = (event) => {
      refreshSurfaces(); const rect = renderer.domElement.getBoundingClientRect();
      ndc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1); ray.setFromCamera(ndc, camera);
      const found = ray.intersectObjects(surfaces, false)[0]; if (!found?.uv) return null;
      const [repeat, offset] = found.object.userData.paintUv || [1, 0]; return new THREE.Vector2(found.uv.x * repeat + offset, found.uv.y);
    };
    const stamp = (uv) => {
      if (!uv) return; const c = paint.current, x = uv.x * c.width, y = (1 - uv.y) * c.height, context = c.getContext('2d'), state = settings.current;
      context.strokeStyle = state.erase ? '#ffffff' : state.color; context.lineWidth = state.size; context.lineCap = 'round'; context.lineJoin = 'round';
      const from = lastUv || uv; context.beginPath(); context.moveTo(from.x * c.width, (1 - from.y) * c.height); context.lineTo(x, y); context.stroke();
      if (state.mirror) { context.beginPath(); context.moveTo((1 - from.x) * c.width, (1 - from.y) * c.height); context.lineTo((1 - uv.x) * c.width, y); context.stroke(); }
      lastUv = uv; textures.current.forEach((texture) => { texture.needsUpdate = true; });
    };
    const down = (event) => { renderer.domElement.setPointerCapture?.(event.pointerId); lastX = event.clientX;
      if (settings.current.paintMode) { history.current.push(paint.current.toDataURL()); future.current = []; drawing = true; lastUv = null; stamp(hit(event)); } else rotating = true; };
    const move = (event) => { if (drawing) stamp(hit(event)); if (rotating) { avatar.root.rotation.y += (event.clientX - lastX) * 0.012; lastX = event.clientX; } };
    const up = () => { drawing = false; rotating = false; lastUv = null; redraw((value) => value + 1); };
    renderer.domElement.addEventListener('pointerdown', down); renderer.domElement.addEventListener('pointermove', move);
    renderer.domElement.addEventListener('pointerup', up); renderer.domElement.addEventListener('pointercancel', up);
    let frame; const tick = () => { frame = requestAnimationFrame(tick); refreshSurfaces(); renderer.render(scene, camera); }; tick();
    return () => { cancelAnimationFrame(frame); releaseRenderer(renderer); avatar.dispose(); };
  }, [lookKey, onReady]);

  const restore = (url) => { const image = new Image(); image.onload = () => { paint.current.getContext('2d').drawImage(image, 0, 0); textures.current.forEach((t) => { t.needsUpdate = true; }); redraw((value) => value + 1); }; image.src = url; };
  const undo = () => { if (!history.current.length) return; future.current.push(paint.current.toDataURL()); restore(history.current.pop()); };
  const redo = () => { if (!future.current.length) return; history.current.push(paint.current.toDataURL()); restore(future.current.pop()); };
  return <section><div className="draw-tools"><div className="draw-colors">{COLORS.map((value) => <button key={value} aria-label={t('clothingColorAria', { color: value })} className={`draw-swatch${!erase && color === value ? ' sel' : ''}`} style={{ background: value }} onClick={() => { setColor(value); setErase(false); }} />)}</div>
    <div className="draw-sizes"><button className={`btn${paintMode ? ' green' : ''}`} onClick={() => setPaintMode(true)}>{t('drawModePaint')}</button><button className={`btn${!paintMode ? ' green' : ''}`} onClick={() => setPaintMode(false)}>{t('drawModeRotate')}</button>
      {[8, 18, 34].map((value) => <button key={value} className={`btn${size === value ? ' green' : ''}`} onClick={() => setSize(value)}>{t(value === 8 ? 'drawSizeThin' : value === 18 ? 'drawSizeMid' : 'drawSizeBold')}</button>)}
      <button className={`btn${erase ? ' green' : ''}`} onClick={() => setErase(!erase)}>{t('drawEraser')}</button><button className={`btn${mirror ? ' green' : ''}`} onClick={() => setMirror(!mirror)}>{t('drawMirror')}</button><button className="btn" onClick={undo}>{t('drawBack')}</button><button className="btn" onClick={redo}>{t('drawForward')}</button></div></div>
    <div className="veh-preview" ref={host} style={{ height: 430, touchAction: 'none' }} aria-label={t('clothingPaintAria')} />
    <p className="shop-desc">{t('clothingPaintNote')}</p></section>;
}
