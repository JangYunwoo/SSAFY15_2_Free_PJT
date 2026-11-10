import './styles/style.css';
import './styles/battle-ui.css';
import './styles/battle-play.css';
import * as THREE from 'three';
import {BattleRoyaleGame} from './game/minigames/battleRoyale.js';
import {handleBattleKeyDown} from './game/minigames/battleKeyboard.js';
import {defaultLook} from './game/character.js';
import {ui} from './game/ui.js';
import {call} from './api/v1.js';
import {createBattleGuestClient} from './game/minigames/battleGuestClient.js';

const canvas=document.getElementById('view'),host=document.getElementById('miniOverlay'),keys=new Set();
const renderer=new THREE.WebGLRenderer({canvas,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
let game,guest=false,previous=performance.now();
function resize(){renderer.setSize(innerWidth,innerHeight);game?.resize(innerWidth/innerHeight);}addEventListener('resize',resize);resize();
ui.subscribe(()=>{const state=ui.get();document.getElementById('round-countdown').textContent=state.countdown??'';document.getElementById('round-toast').textContent=state.toast?.msg||'';});
function startGame(player){
 guest=!player;ui.set({player,mode:'mini'});host.replaceChildren();
 game?.dispose();const look=player?.look||defaultLook();game=new BattleRoyaleGame({ctx:{save:{look},renderer,guest},onEnd:()=>{},onFloat:()=>{}});
 if(guest)game.makeClient=()=>createBattleGuestClient(globalThis.localStorage);
 game.setPlayer(look);game.resize(innerWidth/innerHeight);game.start();
 if(import.meta.env.DEV&&new URLSearchParams(location.search).has('ux-audit'))void import('./game/minigames/battleAudit.js').then(({installBattleAudit})=>installBattleAudit(()=>game));
}
async function boot(){
 try{const [me,appearance]=await Promise.all([call('GET','/me'),call('GET','/me/customization').catch(()=>null)]);startGame({...me.player,look:appearance?.look||me.player?.look});}
 catch{startGame(null);}
}
addEventListener('keydown',event=>{if(game)handleBattleKeyDown(game,event,keys);});
addEventListener('keyup',event=>keys.delete(event.code));canvas.addEventListener('pointermove',event=>game?.pointer(event,innerWidth,innerHeight));canvas.addEventListener('pointerdown',event=>{if(event.button===2)game?.secondaryDown(event);else game?.pointerDown(event,innerWidth,innerHeight);});addEventListener('pointerup',event=>game?.pointerUp(event));canvas.addEventListener('contextmenu',event=>event.preventDefault());
addEventListener('blur',()=>{keys.clear();game?.cancelInput();});
addEventListener('pagehide',()=>{if(game?.snapshot?.combatEngine==='fps')game.client?.close();else game?.leave();});
renderer.setAnimationLoop(now=>{const dt=Math.max(0,Math.min(.05,(now-previous)/1000));previous=now;if(game){game.update(dt,now/1000,keys);game.renderScene(renderer);}});
void boot();
addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
