export class BattlePickupPrompt{
  constructor(host,onChoose){
    this.node=document.createElement('section');this.node.className='fps-battle-pickup-confirm';this.node.hidden=true;
    this.node.setAttribute('role','group');this.node.setAttribute('aria-label','무기 교체 확인');
    const title=document.createElement('p');title.textContent='현재 무기를 상자 속 무기로 바꿀까요?';title.setAttribute('role','status');
    const row=document.createElement('div');
    this.buttons=[true,false].map(confirm=>{const button=document.createElement('button');button.type='button';button.textContent=confirm?'좌클릭 · 변경':'우클릭 · 취소';button.onpointerdown=event=>{if(event.pointerType==='touch')this.show(this.offer,'touch');};button.onclick=event=>{event.preventDefault();event.stopPropagation();onChoose(confirm);};row.append(button);return button;});
    this.node.append(title,row);host.append(this.node);
  }
  show(offer,mode='mouse'){
    this.offer=offer||null;this.node.hidden=!offer;
    const labels=mode==='gamepad'?['A · 변경','B · 취소']:mode==='touch'?['변경','취소']:['좌클릭 · 변경','우클릭 · 취소'];
    this.buttons.forEach((b,i)=>{if(b.textContent!==labels[i])b.textContent=labels[i];});
  }
  dispose(){this.buttons.forEach(b=>{b.onclick=b.onpointerdown=null;});this.node.remove();this.offer=null;}
}
