import {practiceMapPicker} from './battleFpsMaps.js';
import * as THREE from 'three';
import {loadWeaponPreview,rotateWeaponPreview,releaseWeaponPreview as releaseModel} from './battleWeaponPreview.js';
import {BATTLE_WEAPON_IDS,WEAPONS,WEAPON_MENU_GROUPS} from '../fps/weapons.js';
import {practiceLoadout,togglePracticeWeapon} from '../fps/practice-weapons.js';
import {battleHudPreview} from '../fps/battle-hud-preview.js';
import {TutorialMenuPad} from './battleTutorial.js';
import {battleWorkbenchHeader} from './battleWorkshopView.js';
import '../../styles/battle-weapon-catalog.css';

const element=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
export function paintBattleWeaponCatalog(game) {
  const panel=element('section',null,'panel battle-ui battle-ui-panel battle-workbench battle-weapon-catalog');
  panel.setAttribute('aria-label','무기 살펴보기');
  battleWorkbenchHeader(game,panel,'무기 살펴보기','catalog');
  const body=element('div',null,'battle-catalog-body battle-workbench-content'),list=element('div',null,'battle-catalog-list'),detail=element('section',null,'battle-catalog-detail');
  const title=element('h3'),stage=element('div',null,'battle-catalog-stage'),canvas=element('canvas'),status=element('p',null,'battle-catalog-status'),stats=element('p',null,'battle-catalog-stats');
  canvas.setAttribute('role','img');canvas.tabIndex=0;status.setAttribute('role','status');stage.append(canvas,status);detail.append(title,stage,stats);
  const footer=element('div',null,'battle-catalog-footer'),slots=element('div',null,'battle-practice-loadout'),launch=element('div',null,'battle-catalog-launch'),slotStatus=element('p',null,'battle-catalog-slot-status');
  slots.setAttribute('role','group');slots.setAttribute('aria-label','연습 장비');slotStatus.setAttribute('role','status');
  const start=element('button','이 무기로 연습하기','btn battle-ui-button');start.type='button';start.dataset.uiAction='primary';
  launch.append(practiceMapPicker(game),start);footer.append(slots,launch,slotStatus);body.append(list,detail,footer);panel.append(body);
  document.getElementById('miniOverlay').replaceChildren(panel);
  game.practiceLoadout=practiceLoadout(game.practiceLoadout,game.practiceWeapon);
  let selected=BATTLE_WEAPON_IDS[0],renderer,model,serial=0,disposed=false;
  const slotCards=[];
  function paintSlot(index){
    const card=slotCards[index],id=index===3?'cover-kit':game.practiceLoadout[index];
    const name=index===3?'베리어':id?WEAPONS[id].shortLabel:'빈 슬롯';
    card.dataset.weapon=id||'';card.dataset.empty=String(!id);card.title=`${index+1}번 ${name}`;
    card.setAttribute('aria-label',`${index+1}번 ${name} · ${index===3?'고정':id?'클릭하여 비우기':'선택한 무기 장착'}`);
    card.replaceChildren(element('span',String(index+1),'battle-practice-slot-number'));
    if(id){const image=element('img');image.alt='';card.append(image);battleHudPreview(id).then(src=>{if(!disposed&&card.contains(image)&&src)image.src=src;});}
  }
  for(let index=0;index<4;index++){
    const card=element(index===3?'div':'button',null,'battle-practice-slot');card.dataset.practiceSlot=String(index);
    if(index===3)card.setAttribute('role','img');
    else{card.type='button';card.onclick=()=>{
      const next=togglePracticeWeapon(game.practiceLoadout,index,selected);
      slotStatus.textContent=next===game.practiceLoadout?`${index+1}번에는 ${index===2?'근접무기':'총'}을 넣어 주세요.`:'';
      if(next!==game.practiceLoadout){game.practiceLoadout=next;paintSlot(index);}
    };}
    slots.append(card);slotCards.push(card);paintSlot(index);
  }
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(35,1,.01,100);
  scene.add(new THREE.HemisphereLight(0xffffff,0x8b7357,2));const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(4,5,3);scene.add(light);
  try{renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));}catch{status.textContent='이 브라우저에서는 무기 모습을 표시할 수 없어요.';}
  const clear=()=>{if(!model)return;model.removeFromParent();releaseModel(model);model=null;renderer?.clear();};
  const render=()=>{if(!renderer||!model||disposed)return;const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.render(scene,camera);};
  const rotate=(x,y)=>{if(!model)return;rotateWeaponPreview(model,x,y);render();};
  let pointer;
  canvas.onpointerdown=event=>{if(event.button!==0)return;pointer={id:event.pointerId,x:event.clientX,y:event.clientY};canvas.focus();canvas.setPointerCapture(event.pointerId);};
  canvas.onpointermove=event=>{if(pointer?.id!==event.pointerId)return;rotate((event.clientX-pointer.x)*.012,(event.clientY-pointer.y)*.012);pointer.x=event.clientX;pointer.y=event.clientY;};
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{pointer=null;};
  canvas.onkeydown=event=>{const delta={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,-.12],ArrowDown:[0,.12]}[event.key];if(!delta)return;event.preventDefault();event.stopPropagation();rotate(...delta);};
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(render):null;observer?.observe(canvas);
  const buttons=[];
  function select(id){
    selected=id;const weapon=WEAPONS[id];title.textContent=weapon.label;canvas.setAttribute('aria-label',weapon.label+' 입체 미리보기 · 드래그 또는 방향키로 회전');slotStatus.textContent='';
    stats.textContent=`${weapon.modeLabel} · 피해 ${weapon.damage} · 사거리 ${weapon.range} · ${weapon.ammoMode==='none'?'탄약 무제한':weapon.ammoMode==='reserve'?'보유 '+weapon.reserve:(weapon.ammoMode==='fuel'?'연료 ':'탄창 ')+weapon.magazineSize}`;
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.weapon===id)));
    const request=++serial;clear();if(!renderer)return;status.hidden=false;status.textContent='무기 모습을 불러오는 중…';
    loadWeaponPreview(id).then(loaded=>{
      if(disposed||request!==serial){releaseModel(loaded);return;}
      model=loaded;scene.add(model);model.updateMatrixWorld(true);
      const bounds=new THREE.Box3();
      model.traverseVisible(part=>{if(!part.isMesh)return;part.geometry.computeBoundingBox();bounds.union(part.geometry.boundingBox.clone().applyMatrix4(part.matrixWorld));});
      const center=bounds.getCenter(new THREE.Vector3()),extent=Math.max(...bounds.getSize(new THREE.Vector3()).toArray(),.1);
      camera.position.copy(center).add(new THREE.Vector3(1.25,.55,1.55).multiplyScalar(extent));camera.near=extent/100;camera.far=extent*20;camera.lookAt(center);
      status.hidden=true;render();
    },()=>{if(!disposed&&request===serial)status.textContent='미리보기를 불러오지 못했어요. 연습은 시작할 수 있어요.';});
  }
  for(const group of WEAPON_MENU_GROUPS){const ids=group.ids.filter(id=>BATTLE_WEAPON_IDS.includes(id));if(!ids.length)continue;const section=element('section');section.append(element('h3',group.label));for(const id of ids){const b=element('button',WEAPONS[id].shortLabel,'btn battle-ui-button');b.type='button';b.dataset.weapon=id;b.onclick=()=>select(id);buttons.push(b);section.append(b);}list.append(section);}
  start.onclick=()=>game.startFpsPractice();
  const menuPad=new TutorialMenuPad();let padFrame=0,lastPadTime=0;
  const pollPad=now=>{
    padFrame=0;if(disposed||!panel.isConnected)return;
    const pad=Array.from(navigator.getGamepads?.()||[]).find(p=>p?.connected);if(!pad){menuPad.sample(null,now);return;}
    const dt=Math.min((now-lastPadTime)/1000,.05);lastPadTime=now;
    if(document.querySelector('dialog[open]'))menuPad.sample(null,now);
    else{
      const command=menuPad.sample(pad,now),active=document.activeElement;
      if(command.move){
        const horizontal=pad.buttons?.[14]?.pressed||pad.buttons?.[15]?.pressed||Math.abs(pad.axes?.[0]||0)>.6;
        if(active?.tagName==='SELECT'&&horizontal){active.selectedIndex=(active.selectedIndex+command.move+active.options.length)%active.options.length;active.dispatchEvent(new Event('change',{bubbles:true}));}
        else{const controls=[...panel.querySelectorAll('button:not(:disabled),select,canvas[tabindex]')].filter(e=>e.getClientRects().length);controls[(controls.indexOf(active)+command.move+controls.length)%controls.length]?.focus();}
      }
      if(command.confirm&&active?.tagName==='BUTTON')active.click();
      if(command.back)game.openMultiplayer();
      if(active===canvas){const x=pad.axes?.[2]||0,y=pad.axes?.[3]||0;if(Math.abs(x)>.18||Math.abs(y)>.18)rotate(Math.abs(x)>.18?x*dt*2:0,Math.abs(y)>.18?y*dt*2:0);}
    }
    if(!disposed)padFrame=requestAnimationFrame(pollPad);
  };
  const watchPad=()=>{if(!padFrame&&!disposed)padFrame=requestAnimationFrame(pollPad);};
  window.addEventListener('gamepadconnected',watchPad);watchPad();
  game.catalogDispose=()=>{disposed=true;serial++;observer?.disconnect();cancelAnimationFrame(padFrame);window.removeEventListener('gamepadconnected',watchPad);canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=canvas.onkeydown=null;clear();renderer?.dispose();renderer?.forceContextLoss();game.catalogDispose=null;};
  select(BATTLE_WEAPON_IDS.includes(game.practiceWeapon)?game.practiceWeapon:selected);buttons.find(b=>b.dataset.weapon===selected)?.focus();
}
