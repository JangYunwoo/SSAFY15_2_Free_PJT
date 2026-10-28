/** Opt-in local support trace. Records only game controls, never typed text or account data. */
export class BattleInputTrace {
  constructor(canvas,enabled=false) {
    this.document=canvas.ownerDocument;this.canvas=canvas;this.enabled=enabled;
    this.reset();this.listeners=[];
    if(!enabled)return;
    const doc=canvas.ownerDocument;
    for(const type of ['keydown','keyup','pointerdown','pointerup','pointercancel','pointerlockchange','visibilitychange','blur','focus','mousemove']) {
      const target=['blur','focus'].includes(type)?doc.defaultView:doc;
      const listener=event=>{
        if(!this.enabled)return;
        if(type==='mousemove'){
          if(doc.pointerLockElement!==canvas)return;
          this.mouse.events++;if(event.buttons===0)this.mouse.freeEvents++;
          this.mouse.dx+=Number.isFinite(event.movementX)?event.movementX:0;
          this.mouse.dy+=Number.isFinite(event.movementY)?event.movementY:0;
          this.mouse.lastObservedAt=Date.now();return;
        }
        if(type.startsWith('key')){
          if(event.target?.isContentEditable||event.target?.closest?.('input,textarea,select,[role="textbox"]'))return;
          if(!/^(Key[A-Z]|Digit[12345]|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Control(Left|Right)|Space|Escape|Tab)$/.test(event.code))return;
          const key=this.keyCounts[event.code]??={down:0,up:0,repeats:0};
          if(type==='keyup')key.up++;else if(event.repeat)key.repeats++;else key.down++;
        }
        this.counts[type]=(this.counts[type]||0)+1;
        // Count typematic repeats without evicting the initial down/up edges.
        if(event.repeat)return;
        const row={t:Math.round(performance.now()-this.started),observedAt:Date.now(),type,
          code:event.code||'',button:event.button,buttons:event.buttons,trusted:event.isTrusted,repeat:false,
          target:event.target?.id==='view'?'view':event.target?.tagName||'window',
          locked:doc.pointerLockElement===canvas,focused:doc.hasFocus(),
          pointerType:event.pointerType||null,touchCompatibility:event.sourceCapabilities?.firesTouchEvents??null};
        if(this.firstEdges.length<16)this.firstEdges.push(row);
        this.rows.push(row);if(this.rows.length>128)this.rows.shift();
      };
      target.addEventListener(type,listener,true);this.listeners.push(()=>target.removeEventListener(type,listener,true));
    }
  }
  reset() {
    this.rows=[];this.firstEdges=[];this.counts={};this.keyCounts={};
    this.mouse={events:0,freeEvents:0,dx:0,dy:0,lastObservedAt:null};
    this.started=performance.now();this.startedAt=Date.now();
  }
  snapshot() {
    return {format:'seoul-battle-input-origin-v1',enabled:this.enabled,
      startedAt:new Date(this.startedAt).toISOString(),observedAt:new Date().toISOString(),
      counts:{...this.counts},keyCounts:Object.fromEntries(Object.entries(this.keyCounts).map(([key,value])=>[key,{...value}])),
      mouse:{...this.mouse},firstEdges:this.firstEdges.map(row=>({...row})),recentEdges:this.rows.map(row=>({...row})),
      limitation:'Trusted browser events do not identify the originating OS process. Correlate observedAt with an OS trace.'};
  }
  show() {
    if(!this.enabled)return;
    this.dialog?.close();
    const doc=this.document,previous=doc.activeElement,dialog=doc.createElement('dialog');
    dialog.className='battle-settings battle-audit-report';dialog.setAttribute('aria-label','입력 출처 진단 기록');
    const heading=doc.createElement('h2');heading.textContent='입력 출처 진단 기록';
    const help=doc.createElement('p');help.textContent='이 브라우저의 게임 입력 메타데이터입니다. 아래 시각을 Windows 추적과 맞춰 보세요. trusted만으로 입력 프로그램을 단정할 수는 없어요.';
    const pre=doc.createElement('pre');pre.style.whiteSpace='pre-wrap';pre.style.overflowWrap='anywhere';pre.textContent=JSON.stringify(this.snapshot(),null,2);
    const close=doc.createElement('button');close.type='button';close.className='btn';close.textContent='기록 닫기';close.onclick=()=>dialog.close();
    dialog.onkeydown=event=>event.stopPropagation();
    dialog.onclose=()=>{dialog.remove();if(this.dialog===dialog)this.dialog=null;if(previous?.isConnected)previous.focus();};
    dialog.append(heading,help,pre,close);doc.body.append(dialog);this.dialog=dialog;dialog.showModal();close.focus();
  }
  text(game) {
    const p=game.me||{},gun=p.weapon;
    return `진단 · ${document.hasFocus()?'포커스 ON':'포커스 OFF'} · 발사 ${game.firing?'ON':'OFF'} · ${document.visibilityState}\n위치 ${(p.x||0).toFixed(2)}, ${(p.z||0).toFixed(2)} · yaw ${(game.yaw||0).toFixed(4)} · pitch ${(game.pitch||0).toFixed(4)}\n${gun?.category||'빈손'} · 탄창 ${gun?.magazine??0} · 장전 ${Math.round(p.reloadMs||0)}ms\n마지막 잠금 오류 ${game.lookError||'없음'} ${game.lookErrorMessage||''}\n입력 횟수 ${JSON.stringify(this.counts)}\n`+this.rows.slice(-12).map(r=>`${r.t}ms ${r.type} ${r.code||(r.button??'')} ${r.trusted?'trusted':'synthetic'} ${r.target} ${r.repeat?'반복':''}`).join('\n');
  }
  dispose(){this.enabled=false;this.dialog?.close();for(const remove of this.listeners)remove();this.listeners=[];}
}
