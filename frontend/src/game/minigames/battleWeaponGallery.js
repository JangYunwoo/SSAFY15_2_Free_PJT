import * as THREE from 'three';
import {BATTLE_WEAPON_IDS as ids,WEAPONS} from '../fps/weapons.js';
import {loadWeaponPreview,releaseWeaponPreview} from './battleWeaponPreview.js';

const wrap=i=>(i%ids.length+ids.length)%ids.length;
export function galleryPose(offset,inspect=false){
  return {x:inspect?0:offset*3.25,y:inspect?0:-.36*offset*offset,z:inspect?0:-.7*Math.abs(offset),rotation:inspect?0:-offset*.13};
}

export function createWeaponGallery(root,{motionEnabled=()=>true}={}){
  root.className='battle-weapon-gallery';root.setAttribute('role','region');root.setAttribute('aria-label','무기 3D 갤러리');
  root.innerHTML='<div class="battle-gallery-stage"><canvas tabindex="0" role="img" aria-label="라이플 3D 모델"></canvas><p class="battle-gallery-status" role="status">무기 불러오는 중…</p><button class="battle-gallery-arrow" type="button" data-gallery-prev aria-label="이전 무기"><img src="/battle-assets/ui/buttons/ranger-gallery-arrow-v1.png" alt="" draggable="false"></button><button class="battle-gallery-arrow" type="button" data-gallery-next aria-label="다음 무기"><img src="/battle-assets/ui/buttons/ranger-gallery-arrow-v1.png" alt="" draggable="false"></button></div><footer><div aria-live="polite"><h4></h4><p></p></div></footer>';
  const canvas=root.querySelector('canvas'),stage=canvas.parentElement,status=root.querySelector('[role=status]');
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(34,1,.1,100);
  camera.position.set(0,1,8);camera.lookAt(0,0,0);
  scene.add(new THREE.HemisphereLight(0xffffff,0x8b7357,2.5));
  const light=new THREE.DirectionalLight(0xffffff,3);light.position.set(2,4,5);scene.add(light);
  let renderer,active=0,position=0,inspect=false,disposed=false,raf=0,visible=true,drag=null,turnX=0,turnY=0;
  const models=new Map(),pending=new Set(),failed=new Set();
  try{renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));renderer.setClearColor(0xffffff,0);renderer.toneMapping=THREE.ACESFilmicToneMapping;}
  catch{status.textContent='3D 보기를 사용할 수 없어요. 무기 탭에서 다시 확인해 주세요.';}
  function updateText(){
    const weapon=WEAPONS[ids[wrap(active)]];
    root.querySelector('h4').textContent=weapon.label;
    root.querySelector('footer p').textContent=inspect?'드래그로 회전 · Esc로 돌아가기':weapon.modeLabel+' · 피해 '+weapon.damage+' · 사거리 '+weapon.range;
    canvas.setAttribute('aria-label',weapon.label+' 3D 모델 · '+(inspect?'드래그로 회전':'좌우 방향키로 무기 변경, Enter로 자세히 보기'));
    root.dataset.inspect=String(inspect);root.dataset.weapon=weapon.id;
  }
  function needed(){return new Set([-2,-1,0,1,2].map(n=>ids[wrap(active+n)]));}
  function ensure(){
    if(!renderer)return;
    const keep=needed();
    for(const [id,model] of models)if(!keep.has(id)){model.removeFromParent();releaseWeaponPreview(model);models.delete(id);}
    for(const id of keep)if(!models.has(id)&&!pending.has(id)&&!failed.has(id)){
      pending.add(id);loadWeaponPreview(id).then(model=>{
        if(disposed||!needed().has(id)){releaseWeaponPreview(model);return;}
        models.set(id,model);scene.add(model);wake();
      },()=>{failed.add(id);wake();}).finally(()=>pending.delete(id));
    }
  }
  function render(){
    raf=0;if(disposed||!visible||document.hidden||!renderer)return;
    const animate=motionEnabled();root.dataset.motion=animate?'on':'off';
    if(!drag||inspect)position+= (active-position)*(animate? .14:1);
    if(Math.abs(active-position)<.001)position=active;
    for(const [id,model] of models){
      let delta=ids.indexOf(id)-wrap(active);
      if(delta>ids.length/2)delta-=ids.length;if(delta<-ids.length/2)delta+=ids.length;
      const pose=galleryPose(delta+active-position,inspect);
      model.visible=!inspect||delta===0;model.position.set(pose.x,pose.y,pose.z);
      model.rotation.set(inspect?turnX:.08,inspect?turnY:1.1,pose.rotation);
    }
    const current=ids[wrap(active)];
    status.hidden=models.has(current);status.textContent=failed.has(current)?'무기를 불러오지 못했어요. 다른 무기를 선택해 주세요.':'무기 불러오는 중…';
    renderer.render(scene,camera);
    if(position!==active)wake();
  }
  function wake(){if(!disposed&&!raf&&visible&&!document.hidden)raf=requestAnimationFrame(render);}
  function change(next){active=next;inspect=false;turnX=turnY=0;updateText();ensure();wake();}
  function showDetail(value){inspect=value;turnX=.08;turnY=1.1;updateText();wake();}
  const prev=()=>change(active-1),next=()=>change(active+1);
  root.querySelector('[data-gallery-prev]').onclick=prev;root.querySelector('[data-gallery-next]').onclick=next;
  const down=e=>{if(e.button!==0)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,moved:false};canvas.setPointerCapture(e.pointerId);};
  const move=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>7)drag.moved=true;
    if(inspect){turnY+=(e.clientX-drag.lastX)*.012;turnX=Math.max(-1.4,Math.min(1.4,turnX+(e.clientY-drag.lastY)*.012));}
    else position=active-(e.clientX-drag.x)/Math.max(100,canvas.clientWidth*.25);
    wake();
    drag.lastX=e.clientX;drag.lastY=e.clientY;
  };
  const up=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const value=drag;drag=null;
    if(e.type==='pointercancel'){wake();return;}
    if(!value.moved){
      if(inspect){showDetail(false);return;}
      const x=(e.clientX-canvas.getBoundingClientRect().left)/canvas.clientWidth;
      if(x<.3)prev();else if(x>.7)next();else showDetail(true);
    }else if(!inspect&&Math.abs(e.clientX-value.x)>25)change(active+(e.clientX<value.x?1:-1));
  };
  let wheelAt=0;
  const wheel=e=>{if(Math.abs(e.deltaX)<=Math.abs(e.deltaY)&&!canvas.matches(':focus'))return;e.preventDefault();if(performance.now()-wheelAt<180)return;wheelAt=performance.now();change(active+Math.sign(e.deltaX||e.deltaY));};
  const key=e=>{
    if(e.target!==canvas)return;
    if(['ArrowLeft','ArrowRight','Enter','Escape'].includes(e.key)){e.preventDefault();e.stopPropagation();if(e.key==='ArrowLeft')prev();else if(e.key==='ArrowRight')next();else showDetail(e.key==='Enter'?!inspect:false);}
  };
  const resize=()=>{if(!renderer||disposed)return;const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();wake();};
  const observer=new ResizeObserver(resize);observer.observe(stage);
  const intersection=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;if(visible)wake();});intersection.observe(root);
  const visibility=()=>{if(!document.hidden)wake();};document.addEventListener('visibilitychange',visibility);
  canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);canvas.addEventListener('wheel',wheel,{passive:false});root.addEventListener('keydown',key);
  updateText();ensure();resize();
  return ()=>{disposed=true;cancelAnimationFrame(raf);observer.disconnect();intersection.disconnect();document.removeEventListener('visibilitychange',visibility);for(const [type,fn] of [['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',up],['wheel',wheel]])canvas.removeEventListener(type,fn);root.removeEventListener('keydown',key);for(const model of models.values())releaseWeaponPreview(model);models.clear();renderer?.dispose();renderer?.forceContextLoss();};
}
