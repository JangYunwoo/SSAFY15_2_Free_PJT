import * as THREE from 'three';
import {battleHeight} from './battleTerrain.js';
import {battleEyeHeight} from './battleLocomotion.js';

export class BattleAimCoachView {
 constructor(game,training){
  this.game=game;this.training=training;this.root=document.createElement('section');this.root.className='battle-ui battle-ui-panel battle-aim-coach';this.root.setAttribute('aria-label','감도 에임 테스트');
  this.title=document.createElement('h2');this.detail=document.createElement('p');this.status=document.createElement('p');this.status.setAttribute('role','status');this.direction=document.createElement('p');this.count=document.createElement('small');
  this.title.classList.add('battle-ui-title');this.detail.classList.add('battle-ui-body');this.count.classList.add('battle-ui-note');this.title.textContent='빛나는 원을 조준하고 클릭';this.detail.textContent='움직임 없이 마우스로만 조준하세요. 매 표적마다 버튼을 놓고 다시 클릭해요. 탄약은 자동 보충됩니다.';
  this.root.append(this.title,this.detail,this.status,this.direction,this.count);game.hud.append(this.root);game.hud.classList.add('is-aim-coach');
  this.marker=new THREE.Group();this.ring=new THREE.Mesh(new THREE.TorusGeometry(.52,.035,8,48),new THREE.MeshBasicMaterial({color:'#ffe07e'}));this.dot=new THREE.Mesh(new THREE.CircleGeometry(.05,16),new THREE.MeshBasicMaterial({color:'#ffffff'}));this.marker.add(this.ring,this.dot);game.scene.add(this.marker);this.previous=-1;
 }
 update(){
  const coach=this.training.coach,target=coach.target;this.marker.visible=!!target;
  if(!target)return;
  const p=this.training.room.players[0],r=12;
  this.marker.position.set(p.x+Math.sin(target.yaw)*Math.cos(target.pitch)*r,battleHeight(p.x,p.z)+battleEyeHeight(p)+Math.sin(target.pitch)*r,p.z-Math.cos(target.yaw)*Math.cos(target.pitch)*r);
  this.marker.quaternion.copy(this.game.camera.quaternion);if(this.lastReady!==coach.ready){this.ring.material.color.set(coach.ready?'#ffe07e':'#889a91');this.lastReady=coach.ready;}
  if(this.previous!==coach.index)this.count.textContent=`표적 ${coach.index+1} / ${coach.schedule.length} · Esc 일시정지 · 현재 설정은 아직 바뀌지 않아요`;
  const yawError=Math.atan2(Math.sin(target.yaw-this.game.yaw),Math.cos(target.yaw-this.game.yaw)),pitchError=target.pitch-this.game.pitch;
  const direction=!coach.ready?'다음 원을 준비 중…':Math.abs(yawError)>.06?(yawError>0?'→ 오른쪽 원을 찾아보세요.':'← 왼쪽 원을 찾아보세요.'):Math.abs(pitchError)>.06?(pitchError>0?'↑ 조금 위를 보세요.':'↓ 조금 아래를 보세요.'):'조준선을 원 안에 놓고 클릭하세요.';
  if(this.direction.textContent!==direction)this.direction.textContent=direction;
  if(this.previous!==coach.index||this.lastMisses!==coach.misses){this.status.textContent=coach.misses?'원을 지나쳤다면 조금 돌아와 다시 클릭하세요.':coach.index?'다음 표적을 찾아보세요.':'준비 후 빛나는 원을 클릭하세요.';this.previous=coach.index;this.lastMisses=coach.misses;}
 }
 dispose(){this.root.remove();this.game.hud?.classList.remove('is-aim-coach');this.marker.removeFromParent();for(const mesh of [this.ring,this.dot]){mesh.geometry.dispose();mesh.material.dispose();}}
}
