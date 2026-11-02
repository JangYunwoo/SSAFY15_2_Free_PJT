/** Browser capture is acknowledged by pointerlockchange, never by a fulfilled request alone. */
export class BattlePointerLock {
  constructor(canvas,{document:doc=canvas.ownerDocument,allowed=()=>true,onChange=()=>{},onFailure=()=>{}}={}) {
    this.canvas=canvas;this.document=doc;this.allowed=allowed;this.onChange=onChange;this.onFailure=onFailure;
    this.pending=null;this.sequence=0;this.disposed=false;this.mode='standard';this.timer=null;
    this.changed=()=>{
      if(this.locked&&!this.allowed()){this.release();return;}
      this.clearPending();if(!this.locked)++this.sequence;
      this.onChange(this.locked);
    };
    this.errored=()=>{
      // Promise APIs deliver their precise error through rejection (including unsupported raw input).
      if(this.pending&&!this.pending.promise)this.fail(this.pending.id,new Error('Pointer lock rejected'));
    };
    doc.addEventListener('pointerlockchange',this.changed);doc.addEventListener('pointerlockerror',this.errored);
  }
  get locked(){return this.document.pointerLockElement===this.canvas;}
  clearPending(){clearTimeout(this.timer);this.timer=null;this.pending=null;}
  request(raw=true) {
    if(this.disposed||!this.allowed()||this.locked||this.pending)return;
    const id=++this.sequence;
    if(!this.canvas.requestPointerLock){this.onFailure(new Error('이 브라우저는 마우스 잠금을 지원하지 않아요.'));return;}
    this.attempt(id,raw);
  }
  attempt(id,raw) {
    if(this.disposed||id!==this.sequence||!this.allowed())return;
    this.clearPending();const pending={id,promise:true};this.pending=pending;this.mode=raw?'raw':'standard';
    // A fulfilled request is not capture. Missing browser events must still permit a fresh click.
    this.timer=setTimeout(()=>{if(this.pending===pending&&!this.locked)this.fail(id,Object.assign(new Error('마우스 잠금 응답을 받지 못했어요. 다시 눌러 주세요.'),{name:'TimeoutError'}));},2000);
    try {
      // Called synchronously inside the real click so Chrome retains transient user activation.
      const result=raw?this.canvas.requestPointerLock({unadjustedMovement:true}):this.canvas.requestPointerLock();
      pending.promise=!!result?.then;
      result?.catch(error=>{
        if(id!==this.sequence||this.disposed)return;
        if(raw&&['NotSupportedError','TypeError'].includes(error.name)){this.clearPending();this.attempt(id,false);}
        else this.fail(id,error);
      });
    } catch(error) {
      if(raw&&['NotSupportedError','TypeError'].includes(error.name)){this.clearPending();this.attempt(id,false);}
      else this.fail(id,error);
    }
  }
  fail(id,error){if(id!==this.sequence||this.disposed)return;this.clearPending();++this.sequence;if(this.allowed()&&!this.locked)this.onFailure(error);}
  release(){++this.sequence;this.clearPending();if(this.locked)this.document.exitPointerLock();}
  dispose(){this.disposed=true;this.release();this.document.removeEventListener('pointerlockchange',this.changed);this.document.removeEventListener('pointerlockerror',this.errored);}
}

// Pointer Lock's document mousemove is the single source of camera deltas. Button state is irrelevant.
export function lockedBattleMotion(event,locked) {
  if(!locked||event.type!=='mousemove')return null;
  return {dx:Number.isFinite(event.movementX)?event.movementX:0,dy:Number.isFinite(event.movementY)?event.movementY:0};
}

// 버튼을 겹쳐 누르면 (예: 우클릭 조준을 누른 채 좌클릭) 브라우저는 pointerdown/pointerup 대신 button 이 0·2 인 pointermove 를 보낸다.
// 그 바뀐 버튼과 눌림/뗌을 돌려준다 (아니면 null). 조준을 누른 채 쏘기 · 쏘면서 조준하기 (1102)
export function chordedBattleButton(event) {
  if(event?.type!=='pointermove'||(event.button!==0&&event.button!==2))return null;
  const mask=event.button===0?1:2;
  return {button:event.button,down:((event.buttons|0)&mask)!==0};
}
