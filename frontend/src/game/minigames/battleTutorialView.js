import {battleUiIcon} from './battleUiIcons.js';
import * as THREE from 'three';
import {battleHeight} from './battleTerrain.js';
import {TUTORIAL_STEPS,TutorialMenuPad,tutorialDirection} from './battleTutorial.js';

const element=(tag,text,className)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(className)el.className=className;return el;};
/** Native dialog supplies focus isolation; one owner cleans callbacks and gamepad polling. */
export function tutorialDialog({title,body,items=[],actions=[],onBack=()=>{},variant=''}){
 const previous=document.activeElement,dialog=element('dialog',null,'battle-ui battle-ui-panel battle-tutorial-menu');
 dialog.setAttribute('aria-label',title);let header=dialog,content=dialog;
 if(variant==='u2'){dialog.classList.add('battle-intro-u2');header=element('header');content=element('div',null,'battle-intro-content');content.tabIndex=0;content.setAttribute('aria-label','튜토리얼 안내 내용');dialog.append(header,content);}
 header.append(element('span',variant==='u2'?'동글스울 · 안전한 첫 연습':'작전 준비','battle-tutorial-eyebrow battle-ui-note'),element('h2',title,'battle-ui-title'));content.append(element('p',body,'battle-ui-body'));
 if(items.length){const list=element('ol');for(const text of items)list.append(element('li',text));content.append(list);}
 if(variant==='u2')content.insertBefore(element('p','시간 제한 없음 · 공격하는 적 없음 · Esc로 멈추기','battle-intro-reassurance'),content.querySelector('ol'));
 const footer=element('footer'),padInput=new TutorialMenuPad();let disposed=false,frame=0;
 const close=()=>{if(disposed)return;disposed=true;cancelAnimationFrame(frame);if(dialog.open)dialog.close();dialog.remove();if(previous?.isConnected)previous.focus();};
 for(const {label,run,primary=false}of actions){const b=element('button',label,'btn'+(primary?' battle-primary':''));b.type='button';b.classList.add('battle-ui-button');b.dataset.uiAction=primary?'primary':'secondary';b.prepend(battleUiIcon(primary?'play':'back'));b.onclick=()=>{close();run();};footer.append(b);}
 dialog.append(footer);
 const move=delta=>{const controls=[...footer.querySelectorAll('button')],at=controls.indexOf(document.activeElement);controls[at<0?(delta>0?0:controls.length-1):(at+delta+controls.length)%controls.length]?.focus();};
 dialog.onkeydown=event=>{event.stopPropagation();if(event.key==='Tab'){const controls=[...dialog.querySelectorAll('button,[tabindex="0"]')],index=controls.indexOf(document.activeElement);if(event.shiftKey&&index<=0){event.preventDefault();controls.at(-1)?.focus();}else if(!event.shiftKey&&index===controls.length-1){event.preventDefault();controls[0]?.focus();}}else if(event.target!==content&&['ArrowDown','ArrowRight','ArrowUp','ArrowLeft'].includes(event.code)){event.preventDefault();move(['ArrowDown','ArrowRight'].includes(event.code)?1:-1);}};
 dialog.oncancel=event=>{event.preventDefault();close();onBack();};
 const poll=now=>{
  if(disposed)return;let pad;try{pad=[...(navigator.getGamepads?.()||[])].find(Boolean);}catch{pad=null;}
  const input=padInput.sample(pad,now);if(input.move)move(input.move);
  if(input.confirm)document.activeElement?.click();if(input.back&&!disposed){close();onBack();}
  if(!disposed)frame=requestAnimationFrame(poll);
 };
 document.body.append(dialog);dialog.showModal();footer.querySelector('button')?.focus();frame=requestAnimationFrame(poll);
 return {element:dialog,dispose:close};
}

export class BattleTutorialView {
 constructor(game,training){
  this.game=game;this.training=training;this.root=element('aside',null,'battle-ui battle-ui-panel battle-tutorial-card battle-training-u1');this.root.setAttribute('aria-label','현재 훈련 목표');this.root.tabIndex=0;
  this.count=element('span',null,'battle-tutorial-eyebrow battle-ui-note');this.title=element('h2',null,'battle-ui-title');this.description=element('p',null,'battle-ui-body');this.detail=element('p',null,'battle-tutorial-detail battle-ui-note');this.direction=element('p',null,'battle-tutorial-direction');
  this.progress=element('div',null,'battle-tutorial-track');this.progress.setAttribute('role','progressbar');this.progress.setAttribute('aria-label','훈련 완료 단계');this.progress.setAttribute('aria-valuemin','0');this.progress.setAttribute('aria-valuemax',String(TUTORIAL_STEPS.length));
  this.announce=element('span',null,'battle-tutorial-live');this.announce.setAttribute('role','status');this.announce.setAttribute('aria-live','polite');
  this.help=element('p','Esc 도움말 / 다시 시도','battle-training-help battle-ui-note');
  this.root.append(this.count,this.progress,this.title,this.description,this.detail,this.direction,this.help,this.announce);game.hud.append(this.root);game.hud.classList.add('is-tutorial');game.guidanceLayout?.watch();
  this.marker=new THREE.Mesh(new THREE.TorusGeometry(1,.045,6,48),new THREE.MeshBasicMaterial({color:'#f4cc76',depthWrite:false}));this.marker.rotation.x=-Math.PI/2;this.marker.name='tutorial-objective-ring';game.scene.add(this.marker);
  this.unsubscribe=training.subscribe(()=>this.update());
 }
 update(){
  const t=this.training,step=t.step,objective=t.objective(),p=t.room.players[0];
  this.game.hud.dataset.tutorialStep=step?.id||'done';this.game.hud.dataset.tutorialArmed=String(p.guns.filter(Boolean).length);
  this.count.textContent=`훈련 ${Math.min(t.index+1,TUTORIAL_STEPS.length)} / ${TUTORIAL_STEPS.length}`;this.title.textContent=step?.title||'훈련 완료';this.description.textContent=t.description(this.game.controls.bindings,this.game.controls);
  const navigation=tutorialDirection(p,objective,t.view.yaw);
  this.detail.textContent=t.status(this.game.controls.bindings);this.detail.hidden=!this.detail.textContent;
  this.direction.textContent=navigation?`${navigation.label} · ${objective.label} ${navigation.distance.toFixed(1)}m`:'';this.direction.hidden=!navigation;
  this.progress.setAttribute('aria-valuenow',String(t.index));
  if(this.previous!==t.index)this.progress.replaceChildren(...TUTORIAL_STEPS.map((_,i)=>element('span',i<t.index?'✓':'',i<t.index?'is-done':i===t.index?'is-current':'')));
  if(this.previous!==t.index){this.announce.textContent=t.index?`이전 목표 완료. ${step?.title||'모든 훈련 완료'}`:step.title;this.previous=t.index;}
  this.marker.visible=!!objective&&!t.complete;
  if(objective){this.marker.position.set(objective.x,battleHeight(objective.x,objective.z)+.07,objective.z);this.marker.scale.setScalar(objective.radius);}
 }
 dispose(){this.unsubscribe?.();this.root.remove();if(this.game.hud){this.game.hud.classList.remove('is-tutorial');delete this.game.hud.dataset.tutorialStep;delete this.game.hud.dataset.tutorialArmed;}this.marker.removeFromParent();this.marker.geometry.dispose();this.marker.material.dispose();}
}
