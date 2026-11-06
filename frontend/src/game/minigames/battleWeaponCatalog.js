import {practiceMapPicker} from './battleFpsMaps.js';
import * as THREE from 'three';
import {loadWeaponPreview,releaseWeaponPreview as releaseModel} from './battleWeaponPreview.js';
import { BATTLE_WEAPON_IDS, WEAPONS, WEAPON_MENU_GROUPS } from '../fps/weapons.js';
import {battleWorkbenchHeader} from './battleWorkshopView.js';
import '../../styles/battle-weapon-catalog.css';

const element=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
export function paintBattleWeaponCatalog(game) {
  const panel=element('section',null,'panel battle-ui battle-ui-panel battle-workbench battle-weapon-catalog');
  panel.setAttribute('aria-label','무기 살펴보기');
  battleWorkbenchHeader(game,panel,'무기 살펴보기','catalog');
  const body=element('div',null,'battle-catalog-body battle-workbench-content'),list=element('div',null,'battle-catalog-list'),detail=element('section',null,'battle-catalog-detail');
  const title=element('h3'),canvas=element('canvas'),status=element('p','무기를 고르면 모습을 볼 수 있어요.');
  canvas.setAttribute('role','img');
  const stats=element('p'),start=element('button','이 무기로 연습하기','btn battle-ui-button');start.type='button';start.dataset.uiAction='primary';
  detail.append(title,canvas,status,stats,practiceMapPicker(game),start);body.append(list,detail);panel.append(body);
  document.getElementById('miniOverlay').replaceChildren(panel);
  let selected=BATTLE_WEAPON_IDS[0],renderer,model,serial=0,disposed=false;
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(35,1,.01,100);
  scene.add(new THREE.HemisphereLight(0xffffff,0x8b7357,2));const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(4,5,3);scene.add(light);
  try{renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));}catch{status.textContent='이 브라우저에서는 무기 모습을 표시할 수 없어요.';}
  const clear = () => {
    if (!model) return;
    model.removeFromParent();
    releaseModel(model);
    model = null;
  };
  const render=()=>{if(!renderer||!model||disposed)return;const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.render(scene,camera);};
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(render):null;observer?.observe(canvas);
  const buttons=[];
  function select(id){
    selected=id;const weapon=WEAPONS[id];title.textContent=weapon.label;canvas.setAttribute('aria-label',weapon.label+' 입체 미리보기');
    stats.textContent=`${weapon.modeLabel} · 피해 ${weapon.damage} · 사거리 ${weapon.range} · ${weapon.ammoMode==='none'?'탄약 무제한':weapon.ammoMode==='reserve'?'보유 '+weapon.reserve:(weapon.ammoMode==='fuel'?'연료 ':'탄창 ')+weapon.magazineSize}`;
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.weapon===id)));
    const request=++serial;clear();if(!renderer)return;status.hidden=false;status.textContent='무기 모습을 불러오는 중…';
    loadWeaponPreview(id).then(loaded => {
      if (disposed || request !== serial) {
        releaseModel(loaded);
        return;
      }
      model = loaded;
      scene.add(model);
      const pouch = model.getObjectByName('pouch_root');
      if (pouch) pouch.visible = false;
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3();
      model.traverseVisible(part => {
        if (!part.isMesh) return;
        part.geometry.computeBoundingBox();
        bounds.union(part.geometry.boundingBox.clone().applyMatrix4(part.matrixWorld));
      });
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const extent = Math.max(size.x, size.y, size.z, .1);
      camera.position.copy(center).add(new THREE.Vector3(1.25, .55, 1.55).multiplyScalar(extent));
      camera.near = extent / 100;
      camera.far = extent * 20;
      camera.lookAt(center);
      status.hidden = true;
      render();
    }, () => {
      if (request === serial) status.textContent = '미리보기를 불러오지 못했어요. 연습은 시작할 수 있어요.';
    });
  }
  for(const group of WEAPON_MENU_GROUPS){const ids=group.ids.filter(id=>BATTLE_WEAPON_IDS.includes(id));if(!ids.length)continue;const section=element('section');section.append(element('h3',group.label));for(const id of ids){const b=element('button',WEAPONS[id].shortLabel,'btn battle-ui-button');b.type='button';b.dataset.weapon=id;b.onclick=()=>select(id);buttons.push(b);section.append(b);}list.append(section);}
  start.onclick=()=>game.startFpsPractice(selected);
  game.catalogDispose=()=>{disposed=true;serial++;observer?.disconnect();clear();renderer?.dispose();game.catalogDispose=null;};
  select(game.practiceWeapon||selected);buttons.find(b=>b.dataset.weapon===selected)?.focus();
}
