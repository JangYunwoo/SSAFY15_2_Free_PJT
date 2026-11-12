import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { releaseRenderer } from '../game/webglGuard.js';
import { Avatar, defaultLook } from '../game/character.js';
import { useI18n } from '../i18n.js';

const COLORS = ['#2b2b33', '#6b4226', '#ff6b6b', '#ff8fa3', '#ffb703', '#6ad28a', '#5aa9e6', '#9b7ede', '#ffffff'];

export default function HairPaintStudio({ look, onReady }) {
  const { t } = useI18n();
  const host = useRef(null), paint = useRef(null), texture = useRef(null), history = useRef([]), future = useRef([]);
  const settings = useRef(null);
  const [color, setColor] = useState(look?.hair || '#2b2b33'), [size, setSize] = useState(18), [erase, setErase] = useState(false);
  const [mirror, setMirror] = useState(true), [paintMode, setPaintMode] = useState(true), [, redraw] = useState(0);
  settings.current = { color, size, erase, mirror, paintMode, baseColor: look?.hair || '#2b2b33' };

  useEffect(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = look?.hair || '#2b2b33'; ctx.fillRect(0, 0, 512, 512); paint.current = canvas;
    onReady?.({ toBlob: () => new Promise((resolve) => canvas.toBlob(resolve, 'image/png')), isEmpty: () => false,
      data: () => ({ paintMode: 'surface', hairStyle: look?.hairStyle || 'short' }) });
    const el = host.current; if (!el) return undefined;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    renderer.setSize(el.clientWidth || 560, 380); el.append(renderer.domElement);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, (el.clientWidth || 560) / 380, .1, 20);
    scene.add(new THREE.HemisphereLight('#fff', '#bfd8c8', 2.4)); const sun = new THREE.DirectionalLight('#fff5df', 1.4); sun.position.set(3, 5, 4); scene.add(sun);
    const avatar = new Avatar({ ...defaultLook(), ...look, type: 'human', hairItem: 'none', drawnHairCanvas: canvas }, { height: 1.7 }); scene.add(avatar.root);
    camera.position.set(0, 1.42, 3.6); camera.lookAt(0, 1.35, 0); texture.current = avatar.meshes.find((m) => m.userData.hairPaint)?.userData.hairPaintTexture;
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), surfaces = avatar.meshes.filter((m) => m.userData.hairPaint); let drawing = false, rotating = false, lastX = 0, lastUv = null;
    const hit = (e) => { const r = renderer.domElement.getBoundingClientRect(); ndc.set(((e.clientX-r.left)/r.width)*2-1, -((e.clientY-r.top)/r.height)*2+1); ray.setFromCamera(ndc,camera); return ray.intersectObjects(surfaces,false)[0]?.uv || null; };
    const stamp = (uv) => { if (!uv) return; const c=paint.current, x=uv.x*c.width, y=(1-uv.y)*c.height, context=c.getContext('2d'), s=settings.current; context.strokeStyle=s.erase?s.baseColor:s.color; context.lineWidth=s.size; context.lineCap='round'; context.lineJoin='round'; context.beginPath(); const from=lastUv||uv; context.moveTo(from.x*c.width,(1-from.y)*c.height); context.lineTo(x,y); context.stroke(); if(s.mirror){context.beginPath();context.moveTo((1-from.x)*c.width,(1-from.y)*c.height);context.lineTo((1-uv.x)*c.width,y);context.stroke();} lastUv=uv; if(texture.current)texture.current.needsUpdate=true; };
    const down=(e)=>{renderer.domElement.setPointerCapture?.(e.pointerId);lastX=e.clientX;if(settings.current.paintMode){history.current.push(paint.current.toDataURL());future.current=[];drawing=true;lastUv=null;stamp(hit(e));}else rotating=true;};
    const move=(e)=>{if(drawing)stamp(hit(e));if(rotating){avatar.root.rotation.y+=(e.clientX-lastX)*.012;lastX=e.clientX;}};
    const up=()=>{drawing=false;rotating=false;lastUv=null;redraw((n)=>n+1);};
    renderer.domElement.addEventListener('pointerdown',down);renderer.domElement.addEventListener('pointermove',move);renderer.domElement.addEventListener('pointerup',up);renderer.domElement.addEventListener('pointercancel',up);
    let frame; const tick=()=>{frame=requestAnimationFrame(tick);renderer.render(scene,camera);};tick();
    return()=>{cancelAnimationFrame(frame);releaseRenderer(renderer);avatar.dispose();};
  }, [look?.hair, look?.hairStyle, onReady]);

  const restore=(url)=>{const image=new Image();image.onload=()=>{paint.current.getContext('2d').drawImage(image,0,0);if(texture.current)texture.current.needsUpdate=true;redraw((n)=>n+1);};image.src=url;};
  const undo=()=>{if(!history.current.length)return;future.current.push(paint.current.toDataURL());restore(history.current.pop());};
  const redo=()=>{if(!future.current.length)return;history.current.push(paint.current.toDataURL());restore(future.current.pop());};
  return <section><div className="draw-tools"><div className="draw-colors">{COLORS.map((c)=><button key={c} className={`draw-swatch${!erase&&color===c?' sel':''}`} style={{background:c}} onClick={()=>{setColor(c);setErase(false);}} />)}</div>
    <div className="draw-sizes"><button className={`btn${paintMode?' green':''}`} onClick={()=>setPaintMode(true)}>{t('drawModePaint')}</button><button className={`btn${!paintMode?' green':''}`} onClick={()=>setPaintMode(false)}>{t('drawModeRotate')}</button>
      {[8,18,34].map((n)=><button key={n} className={`btn${size===n?' green':''}`} onClick={()=>setSize(n)}>{t(n===8?'drawSizeThin':n===18?'drawSizeMid':'drawSizeBold')}</button>)}
      <button className={`btn${erase?' green':''}`} onClick={()=>setErase(!erase)}>{t('drawEraser')}</button><button className={`btn${mirror?' green':''}`} onClick={()=>setMirror(!mirror)}>{t('drawMirror')}</button><button className="btn" onClick={undo}>↶</button><button className="btn" onClick={redo}>↷</button></div></div>
    <div className="veh-preview" ref={host} style={{height:380,touchAction:'none'}} aria-label={t('hairPaintAria')} /><p className="shop-desc">{t('hairPaintNote')}</p></section>;
}
