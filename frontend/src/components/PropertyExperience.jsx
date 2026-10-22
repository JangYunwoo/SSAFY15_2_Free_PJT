import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EXTERIOR_NAMES, makePropertyExterior } from '../game/propertyExteriors.js';
import '../styles/property.css';

// Native modal dialogs keep keyboard focus inside the active property screen.
// Portaling also prevents the HUD's zoom setting from shifting the board off center.
export function PropertyModal({ children, onClose, label, board = false, className = '' }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    const opener = document.activeElement;
    node.showModal();
    return () => {
      node.close();
      if(opener instanceof HTMLElement && opener.isConnected) opener.focus({preventScroll:true});
    };
  }, []);
  return createPortal(<dialog ref={dialog} id={board ? 'shopPanel' : undefined}
    className={board ? 'panel shop-realty' : `property-modal ${className}`} aria-label={label}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); onClose(); }}
    onKeyDown={e => e.stopPropagation()}>
    {children}
  </dialog>, document.body);
}

export function PropertyPreview({ style }) {
  const host = useRef(null);
  const changeView = useRef(null);
  const [view,setView] = useState('orbit');
  const [error,setError] = useState(false);
  useEffect(() => {
    const el=host.current;
    let renderer;
    try { renderer=new THREE.WebGLRenderer({antialias:true,alpha:true}); }
    catch { setError(true); return; }
    setError(false);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1,2)); el.appendChild(renderer.domElement);
    const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(38,1,.1,100);
    scene.add(new THREE.HemisphereLight('#ffffff','#9b9d85',2.5));
    const light=new THREE.DirectionalLight('#ffffff',2); light.position.set(4,6,5); scene.add(light);
    const model=makePropertyExterior(style); scene.add(model);
    const controls=new OrbitControls(camera,renderer.domElement);
    controls.enablePan=false; controls.enableDamping=true; controls.minDistance=2; controls.maxDistance=40;
    const bounds=new THREE.Box3().setFromObject(model),center=bounds.getCenter(new THREE.Vector3());
    const corners=[];
    for(const x of [bounds.min.x,bounds.max.x]) for(const y of [bounds.min.y,bounds.max.y]) for(const z of [bounds.min.z,bounds.max.z]) corners.push(new THREE.Vector3(x,y,z).sub(center));
    let preset='orbit';
    const frame=() => {
      const direction=new THREE.Vector3(...(preset==='top'?[0,1,.001]:preset==='front'?[0,.1,1]:[1,.65,1])).normalize();
      camera.up.set(...(preset==='top'?[0,0,-1]:[0,1,0]));
      const right=new THREE.Vector3().crossVectors(camera.up,direction).normalize();
      const up=new THREE.Vector3().crossVectors(direction,right).normalize();
      const halfWidth=Math.max(...corners.map(v=>Math.abs(v.dot(right))));
      const halfHeight=Math.max(...corners.map(v=>Math.abs(v.dot(up))));
      const depth=Math.max(...corners.map(v=>Math.abs(v.dot(direction))));
      const tangent=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
      const distance=(Math.max(halfWidth/(tangent*camera.aspect),halfHeight/tangent)+depth)*1.08;
      camera.position.copy(center).addScaledVector(direction,distance);controls.target.copy(center);controls.update();
    };
    changeView.current = next => {preset=next;frame();};
    setView('orbit');
    const resize=() => {
      const width=el.clientWidth || 320,height=el.clientHeight || 220;
      renderer.setSize(width,height); camera.aspect=width/height; camera.updateProjectionMatrix();frame();
    };
    const observer=new ResizeObserver(resize); observer.observe(el); resize();
    renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene,camera); });
    return () => { changeView.current=null; observer.disconnect(); renderer.setAnimationLoop(null); controls.dispose(); model.geometry.dispose(); model.material.dispose(); renderer.dispose(); renderer.domElement.remove(); };
  },[style]);
  return <figure className="property-exterior"><div ref={host} role="img" aria-label={`${EXTERIOR_NAMES[style] || '건물'} 외관 모형`} />
    {!error && <nav className="property-preview-controls" aria-label="건물 보기 방향">{[['orbit','입체'],['front','정면'],['top','위에서']].map(([key,label])=><button type="button" key={key} aria-pressed={view===key} onClick={()=>{setView(key);changeView.current?.(key);}}>{label}</button>)}</nav>}
    <figcaption className={error ? 'property-preview-error' : undefined}>{error ? '3D 외관을 표시하지 못했어요. 상세 정보에서 건물 정보를 확인해 주세요.' : `${EXTERIOR_NAMES[style] || '건물'} 외관 모형 · 드래그로 회전`}</figcaption></figure>;
}
