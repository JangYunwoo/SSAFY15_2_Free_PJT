import './styles/style.css';
import './styles/battle-play.css';
import * as THREE from 'three';
import {BattleRoyaleGame} from './game/minigames/battleRoyale.js';
import {handleBattleKeyDown} from './game/minigames/battleKeyboard.js';
import {defaultLook} from './game/character.js';
import {ui} from './game/ui.js';
import {call} from './api/v1.js';
import {battleRoundStatus} from './game/minigames/battleSessionConnection.js';

const canvas=document.getElementById('view'),host=document.getElementById('miniOverlay'),keys=new Set();
const renderer=new THREE.WebGLRenderer({canvas,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
let game,previous=performance.now();
function paintRoundStatus(room,me){const el=document.getElementById('round-status'),value=battleRoundStatus(room,me);if(el.textContent!==value)el.textContent=value;}
function resize(){renderer.setSize(innerWidth,innerHeight);game?.resize(innerWidth/innerHeight);}addEventListener('resize',resize);resize();
ui.subscribe(()=>{const state=ui.get();document.getElementById('round-countdown').textContent=state.countdown??'';document.getElementById('round-toast').textContent=state.toast?.msg||'';});
function loginForm(message='동글스울 계정으로 로그인하고 친구들과 멀티플레이를 시작해 보세요.'){
 const panel=document.createElement('form');panel.className='panel battle-login';panel.setAttribute('aria-label','동글스울 로그인');
 panel.innerHTML='<h2>새 경기장에 입장하기</h2><p></p><label>아이디<input name="loginId" autocomplete="username" required maxlength="20"></label><label>비밀번호<input name="password" type="password" autocomplete="current-password" required></label><button class="btn" type="submit">로그인하고 경기 준비</button><small>동글스울 계정과 같은 로그인입니다. 연습 경기는 대전 기록과 보상을 남기지 않습니다.</small>';
 panel.querySelector('p').textContent=message;
 panel.onsubmit=async event=>{event.preventDefault();const button=panel.querySelector('button');button.disabled=true;try{await call('POST','/auth/login',{loginId:panel.elements.loginId.value,password:panel.elements.password.value});await boot();}catch(e){panel.querySelector('p').textContent=e.message;button.disabled=false;}};
 host.replaceChildren(panel);document.getElementById('round-status').textContent='로그인 필요';
}
async function boot(){
 try{const me=await call('GET','/me');ui.set({player:me.player,mode:'mini'});host.replaceChildren();
  game?.dispose();const look=defaultLook();game=new BattleRoyaleGame({ctx:{save:{look},renderer,onBattleRoom:paintRoundStatus},onEnd:()=>{},onFloat:()=>{}});game.setPlayer(look);game.resize(innerWidth/innerHeight);game.start();
  if(import.meta.env.DEV&&new URLSearchParams(location.search).has('ux-audit')){const {installBattleAudit}=await import('./game/minigames/battleAudit.js');installBattleAudit(()=>game);}
 }catch(e){loginForm(e.status===401?undefined:e.message);}
}
addEventListener('keydown',event=>{if(game)handleBattleKeyDown(game,event,keys);});
addEventListener('keyup',event=>keys.delete(event.code));canvas.addEventListener('pointermove',event=>game?.pointer(event,innerWidth,innerHeight));canvas.addEventListener('pointerdown',event=>{if(event.button===2)game?.secondaryDown(event);else game?.pointerDown(event,innerWidth,innerHeight);});addEventListener('pointerup',event=>game?.pointerUp(event));canvas.addEventListener('contextmenu',event=>event.preventDefault());
addEventListener('blur',()=>{keys.clear();game?.cancelInput();});addEventListener('pagehide',()=>{game?.leave();});
renderer.setAnimationLoop(now=>{const dt=Math.max(0,Math.min(.05,(now-previous)/1000));previous=now;if(game){game.update(dt,now/1000,keys);game.renderScene(renderer);}});
void boot();
