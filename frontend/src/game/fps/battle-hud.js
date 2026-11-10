import { getWeapon } from './weapons.js';
import { battleWeaponSlots } from './battle-play-state.js';
import { paintBattleUiIcon } from '../minigames/battleUiIcons.js';

export function mountBattleVitals(root){
  root.querySelector('.fps-bottom').insertAdjacentHTML('afterbegin','<div class="fps-battle-vitals"><div class="fps-battle-health"><div>체력 <strong data-battle-hp></strong></div><div class="fps-battle-health-track"><i></i></div><span data-battle-supplies hidden></span></div><div class="fps-battle-heals" role="img" aria-label="구급상자 0개"><span class="fps-battle-heal-icon" aria-hidden="true"></span><strong data-battle-heals aria-hidden="true">0</strong><span class="fps-heal-key">[H] 회복</span></div></div>');
  paintBattleUiIcon(root.querySelector('.fps-battle-heal-icon'),'loot','heal');
}

const slotViews = new WeakMap();

function updateBattleSlots(node, weaponIds, active, kitHeld, wallKits, wallCooldown, slotIds, selectedSlot) {
  const slots = (slotIds || battleWeaponSlots(weaponIds)).map((id, index) => ({
    id, number: index + 1, label: id ? getWeapon(id)?.shortLabel || '무기' : '빈 슬롯',
    active: Number.isInteger(selectedSlot) ? selectedSlot === index : !!id && id === active && !kitHeld,
  }));
  slots.push({ id: 'cover-kit', number: 4, label: `베리어 ${wallKits}`, active: !!kitHeld });
  const cooldown = wallCooldown > 0 ? Math.ceil(wallCooldown) : 0;
  const signature = JSON.stringify([slots, cooldown]);
  if (slotViews.get(node) === signature) return;
  slotViews.set(node, signature);
  const selected = slots.find(slot => slot.active);
  node.innerHTML = `<div class="fps-battle-slot-row">${slots.map(slot =>
    `<div class="fps-battle-slot" data-active="${slot.active}" aria-label="${slot.number}번 ${slot.label}${slot.number === 4 && cooldown ? `, 재사용 ${cooldown}초` : ''}">` +
    `<span class="fps-battle-slot-number">${slot.number}</span>` +
    (slot.id ? `<img data-model-preview="${slot.id}" alt="" hidden>` : '<span class="fps-battle-empty">빈 슬롯</span>') +
    (slot.number === 4 && cooldown ? `<span class="fps-battle-cooldown" aria-hidden="true">${cooldown}</span>` : '') +
    '</div>').join('')}</div>` +
    `<div class="fps-battle-selected" aria-label="선택 장비 ${selected?.label || '없음'}">` +
    (selected ? `${selected.id?`<img data-model-preview="${selected.id}" alt="" hidden>`:''}<span>${selected.number===4?'베리어':selected.label}</span>` : '<span>장착한 장비가 없어요</span>') + '</div>';
  if (!node.querySelectorAll) return;
  for (const image of node.querySelectorAll('[data-model-preview]')) {
    const id = image.dataset.modelPreview;
    import('./battle-hud-preview.js').then(({ battleHudPreview }) => battleHudPreview(id)).then(src => {
      if (src && image.isConnected && image.dataset.modelPreview === id) {
        image.src = src;
        image.hidden = false;
      }
    }).catch(() => {});
  }
}

export function renderBattleMap(map, arena) {
  if (!map || !arena?.bounds || map.dataset.map === arena.id) return;
  const {minX,minZ,maxX,maxZ}=arena.bounds;
  map.setAttribute('viewBox',[minX,minZ,maxX-minX,maxZ-minZ].join(' '));
  const terrain=map.querySelector('.fps-battle-map-terrain');terrain.replaceChildren();
  const add=(tag,kind,attributes)=>{
    const element=document.createElementNS('http://www.w3.org/2000/svg',tag);
    element.setAttribute('data-map-kind',kind);
    for(const [name,value] of Object.entries(attributes))element.setAttribute(name,value);
    terrain.append(element);
  };
  const rect=(item,kind)=>add('rect',kind,{x:item.x-item.width/2,y:item.z-item.depth/2,width:item.width,height:item.depth});
  const scenery=arena.scenery || {};
  for(const path of scenery.paths || [])add('polyline','path',{points:path.points.map(([x,z])=>`${x},${z}`).join(' '),'stroke-width':path.width});
  for(const water of scenery.water || [])rect(water,'water');
  for(const solid of arena.solids || []){
    if(!['wall','building','greenhouse-shell','lab-wall','cargo','bridge','fountain','cover','blocker'].includes(solid.kind)||solid.boundary||!solid.width||!solid.depth)continue;
    rect(solid,'landmark');
  }
  if(scenery.core)add('circle','landmark',{cx:scenery.core.x,cy:scenery.core.z,r:scenery.core.radius});
  if(scenery.ring)add('circle','ring',{cx:scenery.ring.centerX,cy:scenery.ring.centerZ,r:(scenery.ring.innerRadius+scenery.ring.outerRadius)/2});
  for(const tree of scenery.trees || [])add('circle','tree',{cx:tree.x,cy:tree.z,r:Math.max(1.5,tree.crownRadius*.55)});
  map.dataset.map=arena.id;
}

export function mountBattleHud(root, arena) {
  root.classList.add('fps-battle-ui');
  mountBattleVitals(root);
  root.querySelector('.fps-weapon').insertAdjacentHTML('beforeend','<div class="fps-battle-slots" data-battle-slots></div>');
  root.querySelector('.fps-hud').insertAdjacentHTML('beforeend','<svg class="fps-battle-map" role="img" aria-label="안전지대와 내 위치"><g class="fps-battle-map-terrain"></g><circle class="fps-battle-zone"/><path class="fps-battle-marker" d="M 0 -8 L 5 5 L 0 3 L -5 5 Z"/></svg>');
  root.querySelector('[data-weapon-slots]').hidden = true;
  renderBattleMap(root.querySelector('.fps-battle-map'),arena);
}

export function updateBattleHud(root, {hp, heals=0, healIn=0, weaponIds=[], active, kitHeld=false, wallKits=0, wallCooldown=0, pose, zone, slotIds, selectedSlot}) {
  if(Number.isInteger(selectedSlot)&&selectedSlot<3&&slotIds&&!slotIds[selectedSlot]){
    root.fpsUnarmed=true;root.querySelector('[data-weapon-name]').textContent='빈손';
    root.querySelector('[data-weapon-state]').textContent='상자 가까이에서 [F] 무기 획득';
    for(const selector of ['[data-ammo]','[data-reserve]','[data-weapon-mode]'])root.querySelector(selector).textContent='';
    for(const selector of ['[data-capacity]','.fps-ammo-divider','[data-reload-control]'])root.querySelector(selector).hidden=true;
  }else root.fpsUnarmed=kitHeld;
  if(kitHeld){
    root.querySelector('[data-weapon-name]').textContent='베리어';
    root.querySelector('[data-ammo]').textContent=String(wallKits);
    for(const selector of ['[data-reserve]','[data-weapon-mode]','[data-weapon-state]'])root.querySelector(selector).textContent='';
    for(const selector of ['[data-capacity]','.fps-ammo-divider'])root.querySelector(selector).hidden=true;
  }
  root.querySelector('[data-battle-hp]').textContent=`${Math.ceil(hp)} / 100`;
  root.querySelector('.fps-battle-health-track i').style.width=`${Math.max(0,Math.min(100,hp))}%`;
  const supplies=root.querySelector('[data-battle-supplies]');supplies.hidden=healIn<=0;supplies.textContent=healIn>0?`회복 중 ${Math.ceil(healIn)}초`:'';
  root.querySelector('[data-battle-heals]').textContent=String(heals);
  root.querySelector('.fps-battle-heals').setAttribute('aria-label',`구급상자 ${heals}개 · H 키로 회복`);
  updateBattleSlots(root.querySelector('[data-battle-slots]'), weaponIds, active, kitHeld, wallKits, wallCooldown, slotIds, selectedSlot);
  if (pose) root.querySelector('.fps-battle-marker').setAttribute('transform',`translate(${pose.x} ${pose.z}) rotate(${-pose.yaw*180/Math.PI})`);
  if (zone) { const circle=root.querySelector('.fps-battle-zone');circle.setAttribute('cx',zone.x);circle.setAttribute('cy',zone.z);circle.setAttribute('r',zone.radius); }
}
