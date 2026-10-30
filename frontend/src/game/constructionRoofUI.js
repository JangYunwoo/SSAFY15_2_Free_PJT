import {ROOF_BOARD,moveRoofPiece,rotateRoofPiece,roofPieceFit} from './constructionRoofAssembly.js';

export function mountRoofAssemblyUI(host,getState,lock,isPlaying,signal){
  const section=document.createElement('section');section.className='lab-roof-assembly';section.hidden=true;section.tabIndex=-1;
  section.setAttribute('aria-label','지붕 패널 조립');
  section.innerHTML=`<header><span>마지막 공정 · 지붕 조립</span><b>맞추고, 돌리고, 잠금!</b></header><p>같은 모양의 자리에 가까이 놓으면 자동으로 끼워져요. 초록 테두리를 확인하세요.</p><svg viewBox="0 0 500 420" aria-label="지붕 조립판"><defs><pattern id="lab-roof-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M 20 0 L 0 0 0 20" fill="none" stroke="#d9d6bf" stroke-width=".7"/></pattern></defs><rect x="4" y="4" width="492" height="412" rx="20" fill="url(#lab-roof-grid)"/><g class="roof-slots"></g><g class="roof-pieces"></g></svg><p class="roof-status" role="status" aria-live="polite"></p><div class="roof-controls"><button type="button" data-roof="previous">이전 패널</button><button type="button" data-roof="rotate-left">↶ 15°</button><button type="button" data-roof="rotate-right">↷ 15° · R</button><button type="button" data-roof="next">다음 패널</button><button type="button" data-roof="lock">잠금 고정 · Space</button></div><small>방향키: 선택한 패널 이동 · R: 회전 · Space: 고정 · 조립 후 크레인으로 1회 설치 · Puzz SVG 레이아웃 응용</small>`;
  host.append(section);const svg=section.querySelector('svg'),slots=section.querySelector('.roof-slots'),pieces=section.querySelector('.roof-pieces'),status=section.querySelector('.roof-status');
  let current=null,drag=null;
  const roof=()=>getState().roofAssembly;
  const allowed=()=>isPlaying()&&roof()?.active;
  function choose(delta){const r=roof();for(let n=1;n<=r.pieces.length;n++){const i=(r.selected+delta*n+r.pieces.length*2)%r.pieces.length;if(!r.pieces[i].locked){r.selected=i;break;}}}
  function act(action){
    if(!allowed())return;
    const r=roof();
    if(action==='rotate-left'||action==='rotate-right'){
      rotateRoofPiece(r,r.selected,action==='rotate-left'?-15:15);
      if(roofPieceFit(r,r.selected)?.canSnap)lock(r.selected);
    }
    if(action==='previous'||action==='next')choose(action==='next'?1:-1);
    if(action==='lock')lock(r.selected);
    update();
  }
  section.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>act(b.dataset.roof),{signal}));
  function point(e){const b=svg.getBoundingClientRect(),scale=Math.min(b.width/ROOF_BOARD.width,b.height/ROOF_BOARD.height);return {x:(e.clientX-b.left-(b.width-ROOF_BOARD.width*scale)/2)/scale,y:(e.clientY-b.top-(b.height-ROOF_BOARD.height*scale)/2)/scale};}
  svg.addEventListener('pointerdown',e=>{
    if(!allowed())return;const group=e.target.closest('[data-panel]');if(!group)return;
    const r=roof(),index=Number(group.dataset.panel),p=r.pieces[index];if(p.locked)return;
    e.preventDefault();r.selected=index;const q=point(e);drag={pointer:e.pointerId,index,dx:p.x-q.x,dy:p.y-q.y};svg.setPointerCapture(e.pointerId);update();
  },{signal});
  svg.addEventListener('pointermove',e=>{if(!allowed()||!drag||drag.pointer!==e.pointerId)return;const p=point(e);moveRoofPiece(roof(),drag.index,p.x+drag.dx,p.y+drag.dy);update();},{signal});
  svg.addEventListener('pointerup',e=>{
    if(!drag||drag.pointer!==e.pointerId)return;
    const index=drag.index;drag=null;
    if(allowed()&&roofPieceFit(roof(),index)?.canSnap)lock(index);
    update();
  },{signal});
  for(const event of ['pointercancel','lostpointercapture'])svg.addEventListener(event,()=>drag=null,{signal});
  svg.addEventListener('focusin',e=>{const g=e.target.closest('[data-panel]');if(allowed()&&g&&!roof().pieces[Number(g.dataset.panel)].locked){roof().selected=Number(g.dataset.panel);update();}},{signal});
  host.addEventListener('keydown',e=>{
    if(!allowed()||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyR','KeyQ','Space'].includes(e.code))return;
    e.preventDefault();e.stopPropagation();const r=roof(),p=r.pieces[r.selected],step=e.shiftKey?2:8;
    if(e.code==='Space'){if(!e.repeat)act('lock');return;}
    if(e.code==='KeyR'||e.code==='KeyQ'){if(!e.repeat)act(e.code==='KeyR'?'rotate-right':'rotate-left');return;}
    moveRoofPiece(r,r.selected,p.x+(e.code==='ArrowRight'?step:e.code==='ArrowLeft'?-step:0),p.y+(e.code==='ArrowDown'?step:e.code==='ArrowUp'?-step:0));update();
  },{signal,capture:true});
  function update(){
    const r=roof(),active=!!r?.active;section.hidden=!active;
    if(!active){drag=null;current=null;return;}
    if(current!==r){
      current=r;section.focus({preventScroll:true});const colors=['#8dbcb5','#dbb875','#9aaecb'];
      slots.innerHTML=r.pieces.map((p,i)=>`<g transform="translate(${p.targetX} ${p.targetY}) rotate(${p.targetAngle})"><path d="${p.path}" transform="${p.pathTransform}" fill="${colors[i]}22" stroke="${colors[i]}" stroke-width="3" stroke-dasharray="6 5"/><text x="0" y="6" text-anchor="middle" fill="#6b4f2e" font-size="16">${i+1}</text></g>`).join('');
      pieces.innerHTML=r.pieces.map((p,i)=>`<g data-panel="${i}" role="button" tabindex="0" aria-label="지붕 패널 ${i+1}"><path d="${p.path}" transform="${p.pathTransform}" fill="${colors[i]}" stroke="#faf3da" stroke-width="3"/><path d="M 0 -18 L 0 -44 M 0 -44 L -6 -34 M 0 -44 L 6 -34" stroke="#fff6d8" stroke-width="3" fill="none"/><text x="0" y="9" text-anchor="middle" fill="#344f51" font-size="19">${i+1}</text></g>`).join('');
    }
    for(const [i,p]of r.pieces.entries()){
      const g=pieces.children[i];g.setAttribute('transform',`translate(${p.x} ${p.y}) rotate(${p.angle})`);g.classList.toggle('selected',r.selected===i&&!p.locked);g.classList.toggle('locked',p.locked);g.classList.toggle('can-snap',!!roofPieceFit(r,i)?.canSnap);g.setAttribute('aria-pressed',String(p.locked));
    }
    const p=r.pieces[r.selected];status.textContent=`${r.patternName} · ${r.difficulty.label} · ${r.pieces.filter(p=>p.locked).length}/${r.pieces.length} 고정 · 패널 ${r.selected+1} · ${Math.round(p.angle)}° · ${r.message}`;
  }
  return {update};
}
