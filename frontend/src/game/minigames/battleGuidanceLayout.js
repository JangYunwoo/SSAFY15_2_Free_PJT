const box=el=>{const r=el.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height};};
const visible=el=>el?.isConnected&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden';
const intersects=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
const hudObstacles='.battle-top,.battle-health,.battle-loadout,.battle-tools,.battle-minimap,.battle-zone-label,.battle-connection,.battle-compass,.battle-pickup,.battle-first-guide,.battle-controls-hint';

// Keep maximal free rectangles so a wide tray and a tall card can use the same HUD gaps.
function freeAreas(bounds,obstacles){
  let areas=[bounds];
  for(const b of obstacles){
    const next=[];
    for(const a of areas){
      if(!intersects(a,b)){next.push(a);continue;}
      if(b.x>a.x)next.push({...a,w:b.x-a.x});
      if(b.x+b.w<a.x+a.w)next.push({...a,x:b.x+b.w,w:a.x+a.w-b.x-b.w});
      if(b.y>a.y)next.push({...a,h:b.y-a.y});
      if(b.y+b.h<a.y+a.h)next.push({...a,y:b.y+b.h,h:a.y+a.h-b.y-b.h});
    }
    areas=next.filter(a=>a.w>=90&&a.h>=64).filter((a,i,all)=>!all.some((b,j)=>j!==i&&b.x<=a.x&&b.y<=a.y&&b.x+b.w>=a.x+a.w&&b.y+b.h>=a.y+a.h&&(b.w*b.h>a.w*a.h||j<i)));
  }
  return areas;
}

/** Layout responds to size/visibility changes; camera and countdown frames do not poll geometry. */
export class BattleGuidanceLayout {
  constructor(game){
    this.game=game;this.hud=game.hud;this.observed=new Set();this.frame=0;
    this.safe=document.createElement('span');this.safe.className='battle-guidance-safe';this.safe.setAttribute('aria-hidden','true');this.hud.append(this.safe);
    this.schedule=()=>{if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.layout();});};
    this.resize=new ResizeObserver(this.schedule);
    this.changes=new MutationObserver(this.schedule);this.changes.observe(this.hud,{attributes:true,attributeFilter:['data-hud-layout']});
    window.addEventListener('resize',this.schedule);this.watch();
  }
  watch(){
    const current=new Set([this.safe,...this.hud.querySelectorAll(hudObstacles+',.battle-tutorial-card'),this.game.upgradePanel].filter(Boolean));
    for(const el of this.observed)if(!current.has(el))this.resize.unobserve(el);
    for(const el of current)if(!this.observed.has(el))this.resize.observe(el);
    this.observed=current;this.schedule();
  }
  layout(){
    if(!this.hud.isConnected)return;
    const bounds=box(this.safe),origin=box(document.getElementById('miniOverlay'));
    const blockers=[...this.hud.querySelectorAll(hudObstacles)].filter(visible).map(el=>{const r=box(el);return {x:r.x-8,y:r.y-8,w:r.w+16,h:r.h+16};});
    const aim=this.hud.querySelector('.survival-crosshair');if(visible(aim)){const r=box(aim);blockers.push({x:r.x-18,y:r.y-18,w:r.w+36,h:r.h+36});}
    const place=(el,kind)=>{
      if(!visible(el))return;
      const desired=kind==='upgrade'?680:320,areas=freeAreas(bounds,blockers);
      const ranked=areas.map(a=>{
        const w=Math.min(desired,a.w),estimate=kind==='upgrade'?(w>=460?230:350):260;
        const anchor=kind==='upgrade'?Math.abs(a.x+a.w/2-(bounds.x+bounds.w/2))*.15+Math.abs(bounds.y+bounds.h-a.y-a.h)*.35:Math.abs(bounds.x+bounds.w-a.x-a.w)*.25+Math.abs(a.y-(bounds.y+180))*.12;
        return {a,w,score:Math.max(0,estimate-a.h)*2+(desired-w)*.5+anchor};
      }).sort((a,b)=>a.score-b.score);
      if(!ranked.length)return;
      const {a,w}=ranked[0];el.dataset.guidanceFlow=kind==='upgrade'&&w>=460?'row':'stack';
      el.style.width=w+'px';el.style.maxHeight=a.h+'px';
      const h=Math.min(box(el).h,a.h),x=kind==='upgrade'?a.x+(a.w-w)/2:a.x+a.w-w,y=kind==='upgrade'?a.y+a.h-h:a.y;
      // Training cards live in the HUD; the upgrade tray is its sibling in the overlay.
      const parent=kind==='upgrade'?origin:box(this.hud);el.style.left=(x-parent.x)+'px';el.style.top=(y-parent.y)+'px';
      blockers.push({x:x-8,y:y-8,w:w+16,h:h+16});
    };
    place(this.hud.querySelector('.battle-tutorial-card'),'tutorial');place(this.game.upgradePanel,'upgrade');
  }
  dispose(){cancelAnimationFrame(this.frame);this.resize.disconnect();this.changes.disconnect();window.removeEventListener('resize',this.schedule);this.safe.remove();this.observed.clear();}
}
