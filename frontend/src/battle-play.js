import './styles/style.css';
import './styles/battle-ui.css';
import './styles/battle-play.css';
import * as THREE from 'three';
import {BattleRoyaleGame} from './game/minigames/battleRoyale.js';
import {handleBattleKeyDown} from './game/minigames/battleKeyboard.js';
import {defaultLook} from './game/character.js';
import {ui} from './game/ui.js';
import {call} from './api/v1.js';
import {battleRoundStatus} from './game/minigames/battleSessionConnection.js';
import {battleUiIcon} from './game/minigames/battleUiIcons.js';
import {createBattleGuestClient} from './game/minigames/battleGuestClient.js';

const canvas=document.getElementById('view'),host=document.getElementById('miniOverlay'),keys=new Set();
const renderer=new THREE.WebGLRenderer({canvas,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
let game,guest=false,previous=performance.now();
function paintRoundStatus(room,me){const el=document.getElementById('round-status'),value=guest?'게스트 · 대전과 기록은 로그인 필요':battleRoundStatus(room,me);if(el.textContent!==value)el.textContent=value;}
function resize(){renderer.setSize(innerWidth,innerHeight);game?.resize(innerWidth/innerHeight);}addEventListener('resize',resize);resize();
ui.subscribe(()=>{const state=ui.get();document.getElementById('round-countdown').textContent=state.countdown??'';document.getElementById('round-toast').textContent=state.toast?.msg||'';});
function loginForm(message='동글스울 계정으로 로그인하고 친구들과 멀티플레이를 시작해 보세요.'){
 const panel=document.createElement('form');panel.className='panel battle-login battle-ui battle-ui-panel';panel.setAttribute('aria-label','동글스울 로그인');
 panel.innerHTML='<h2>새 경기장에 입장하기</h2><p></p><label>아이디<input name="loginId" autocomplete="username" required maxlength="20"></label><label>비밀번호<input name="password" type="password" autocomplete="current-password" required></label><button class="btn" type="submit">로그인하고 경기 준비</button><small>동글스울 계정과 같은 로그인입니다. 연습 경기는 대전 기록과 보상을 남기지 않습니다.</small>';
 panel.querySelector('p').textContent=message;
 panel.querySelector('h2').classList.add('battle-ui-title');panel.querySelector('p').classList.add('battle-ui-body');panel.querySelector('p').setAttribute('aria-live','polite');panel.querySelector('small').classList.add('battle-ui-note');const submit=panel.querySelector('button');submit.classList.add('battle-ui-button');submit.dataset.uiAction='primary';submit.prepend(battleUiIcon('play'));
 panel.onsubmit=async event=>{event.preventDefault();const button=panel.querySelector('button');button.disabled=true;try{await call('POST','/auth/login',{loginId:panel.elements.loginId.value,password:panel.elements.password.value});await boot();}catch(e){panel.querySelector('p').textContent=e.message;button.disabled=false;}};
 const back=document.createElement('button');back.type='button';back.className='btn battle-ui-button';back.textContent='게스트로 돌아가기';back.onclick=()=>startGame(null);panel.append(back);
 host.replaceChildren(panel);document.getElementById('round-status').textContent='로그인 필요';
}
function startGame(player){
 guest=!player;ui.set({player,mode:'mini'});host.replaceChildren();
 game?.dispose();const look=defaultLook();game=new BattleRoyaleGame({ctx:{save:{look},renderer,guest,onBattleRoom:paintRoundStatus},onEnd:()=>{},onFloat:()=>{}});
 if(guest)game.makeClient=()=>createBattleGuestClient(globalThis.localStorage);
 game.setPlayer(look);game.resize(innerWidth/innerHeight);game.start();paintRoundStatus(null,null);
 loginButton.hidden=!guest;
 if(import.meta.env.DEV&&new URLSearchParams(location.search).has('ux-audit'))void import('./game/minigames/battleAudit.js').then(({installBattleAudit})=>installBattleAudit(()=>game));
}
const loginButton=document.createElement('button');loginButton.type='button';loginButton.textContent='로그인';loginButton.className='btn battle-ui-button';loginButton.onclick=()=>{game?.dispose();game=null;loginForm();};document.querySelector('.battle-launcher nav').prepend(loginButton);
async function boot(){
 try{const me=await call('GET','/me');startGame(me.player);}
 catch{startGame(null);}
}
addEventListener('keydown',event=>{if(game)handleBattleKeyDown(game,event,keys);});
addEventListener('keyup',event=>keys.delete(event.code));canvas.addEventListener('pointermove',event=>game?.pointer(event,innerWidth,innerHeight));canvas.addEventListener('pointerdown',event=>{if(event.button===2)game?.secondaryDown(event);else game?.pointerDown(event,innerWidth,innerHeight);});addEventListener('pointerup',event=>game?.pointerUp(event));canvas.addEventListener('contextmenu',event=>event.preventDefault());
addEventListener('blur',()=>{keys.clear();game?.cancelInput();});
addEventListener('pagehide',()=>{if(game?.snapshot?.combatEngine==='fps')game.client?.close();else game?.leave();});
renderer.setAnimationLoop(now=>{const dt=Math.max(0,Math.min(.05,(now-previous)/1000));previous=now;if(game){game.update(dt,now/1000,keys);game.renderScene(renderer);}});
void boot();
addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
