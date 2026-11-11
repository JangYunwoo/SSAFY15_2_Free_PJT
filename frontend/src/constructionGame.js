import {TEAM_CONSTRUCTION_STAGES} from './game/constructionTeamClient.js';
import {LAB_TEAM_STEEL_TARGETS} from './game/constructionLabGeometry.js';
import {moveRoofPiece,rotateRoofPiece} from './game/constructionRoofAssembly.js';
import {createConstructionResident} from './game/constructionResident.js';
import {buildLabRoof,LAB_ROOF} from './game/constructionLabRoof.js';
import {mountRoofAssemblyUI} from './game/constructionRoofUI.js';
import * as THREE from 'three';
import {buildLabArena} from './game/constructionLabArena.js';
import { toonMat,gradientMap } from './game/toon.js';
import {craneCameraPose} from './game/constructionCraneCamera.js';
import {drawCraneMonitor} from './game/constructionCraneMonitor.js';
import {buildLabScenery,buildLabCrane,buildLabWorker,buildLabSupply,buildLabLoad,buildLabInstalled,buildLabGlassPlatform,setLabSceneryComplete,buildLabHeldMaterial} from './game/constructionLabVisuals.js';
import { createLab, labStage, labCapacity, labInteract, labDrop, labStep, labHook, labPad, labTarget, labWaypoint, labGroundHeight, labWorkProgress, LAB_STAGES, LAB_SUPPLIES, labTotalJobs, labJobIndices, labLockRoof } from './game/constructionLabRules.js';
import {labTaskView, labReport, labTourPose} from './game/constructionLabPresentation.js';
import {labMastery,loadLabMastery,recordLabClear,resetLabMasteryXP} from './game/constructionLabMastery.js';
import {labCargoSize} from './game/constructionCargoCollision.js';
import {labGlassStation,LAB_GLASS_DECK} from './game/constructionGlassSite.js';
import {labBuildingProgress} from './game/constructionLabBuildView.js';
import {buildLabWorkMarker,updateLabWorkMarker,labWorkMarkerText,labWorkMarkerScreenPosition} from './game/constructionLabWorkMarker.js';
import {labSupplyView,highlightLabSupply,labSupplyLabelBottom} from './game/constructionLabSupplyView.js';
import './constructionLab.css';

export function mountConstructionGame(root,options={}) {
if (!root) throw new Error('Construction root is required');
const lifetime = new AbortController();
root.classList.add('construction-game');root.tabIndex=0;
let screen='briefing',restartDuo=false,disposed=false,tourTime=0,tourAngle=0,tourZoom=1;

root.innerHTML = `<main><section class="lab-view" aria-label="건설 현장"><canvas id="site" tabindex="0" aria-label="건설 현장. WASD 이동, E 상호작용, Space 설치, Escape 일시정지"></canvas><div class="lab-scene-header"><span>🏗 서울아레나 건설 현장</span><div><b id="lab-clock">00:00</b><button id="pause" aria-label="일시정지">Ⅱ</button></div></div><div id="message" role="status" aria-live="polite"></div><div id="lab-work-location" class="lab-work-location" role="status" aria-live="polite" hidden></div><div id="lab-feedback" aria-live="polite" hidden></div><section id="manual" class="lab-work-gauge" hidden aria-label="직접 시공 타이밍"><b id="manual-label"></b><div class="lab-meter" role="progressbar" aria-label="시공 게이지" aria-valuemin="0" aria-valuemax="100"><i id="manual-progress"></i></div><div id="lab-bolts" aria-label="볼트 판정 내역"></div><div class="lab-gauge-bottom"><span id="manual-hint"></span><button id="lab-strike" type="button">볼트 고정 · Space</button></div></section><section id="crane-hud" hidden><b>크레인 조종석</b><p id="crane-readout"></p><canvas id="crane-monitor" width="576" height="360" aria-label="착지면을 위에서 본 자재 정렬 화면"></canvas><p>←→ 붐 회전 · ↑↓ 트롤리<br>R 올리기 / F 내리기 · Space 연결·분리</p><button id="crane-view">운전석 / 전체 시점 · V</button></section><div class="lab-legend">노란 화살표를 따라 현재 작업 구역으로 이동 · 기초 다지기 / 철골 크레인 / 외벽 볼트 / 지붕 크레인</div></section>
<aside><header class="lab-heading"><span class="lab-badge">SEOUL ISLAND · 건설</span><h1>서울아레나 짓기</h1></header>
<ol id="stages" aria-label="전체 공정 순서"></ol>
<section class="lab-mission" aria-labelledby="lab-mission-title"><span id="lab-mission-title" class="lab-eyebrow">지금 할 일</span><p id="objective" aria-live="polite"></p><ol id="lab-checklist" aria-label="현재 작업 순서"></ol></section>
<section id="lab-material-card" class="lab-material-card" aria-live="polite"><span class="lab-eyebrow">필요한 자재</span><b id="lab-material-name"></b><p id="lab-material-detail"></p></section>
<section class="lab-task-card"><div class="lab-section-title"><span class="lab-eyebrow">현재 공정</span><h2 id="stage"></h2></div><div id="stats"></div><div class="lab-progress-caption"><span>건물 전체 진행도</span><output id="lab-progress-value">0%</output></div><div class="lab-meter" role="progressbar" aria-label="건물 전체 진행도" aria-valuemin="0" aria-valuemax="100"><i id="progress"></i></div></section>

<div id="actions"><button id="interact">자재 줍기 / 납품 · E</button><button id="drop">부품 설치 · Space</button></div>
<section class="lab-mastery" aria-label="누적 완공 숙련도"><b id="lab-mastery-title"></b><p id="lab-mastery-detail"></p></section><p class="lab-reward-note">완공 300냥 + 품질 보너스 최대 150냥</p>
<section id="result" hidden><span id="lab-medal" aria-label="완공 평가"></span><h2 id="lab-result-title">완공!</h2><p id="summary"></p><p id="lab-mastery-result"></p><p>6초 동안 완공 모습을 감상한 뒤 화면을 드래그해 둘러보세요.</p><button id="lab-replay">한 번 더 짓기</button></section>
<details class="lab-panel-tools"><summary>도움말 · 조작 · 연습</summary><div class="lab-tools-content"><section class="lab-mastery-extra"><h2>내 숙련도</h2><p id="lab-mastery-extra"></p></section><div class="lab-modes"><button id="solo">혼자 새로 시작</button><button id="duo">키보드 2인 새로 시작</button></div><details class="lab-practice"><summary>공정별 빠른 테스트</summary><div class="lab-modes"><button id="practice">크레인 연습</button><button id="glass-practice">유리 설치 연습</button><button id="roof-practice">지붕 조립 연습</button><button id="assembled-roof-preview">조립된 지붕 보기</button><button id="reset-mastery">경험치 초기화 · 시간 테스트</button><button id="finish-preview">완공 연출 미리보기</button></div></details>
<details><summary>처음이라면? 작업 방법 보기</summary><ol><li>WASD로 왼쪽 적치장에 가서 E로 현재 공정의 자재를 줍습니다.</li><li>이동하는 노란 화살표를 따라 현재 작업 구역에서 E로 납품합니다. 설치할 때마다 위치가 바뀝니다.</li><li>기초: 정면 경사로로 기초판에 올라가 E로 납품하고 E를 계속 눌러 직접 다집니다. 외벽: E로 작업 시작 후 볼트마다 위치가 바뀌는 좁은 초록 PERFECT 구간에서 Space로 총 4번 판정합니다. 1회 실패에는 균열이 생기고 2회 실패하면 깨져 새 유리 2개가 필요합니다. 4회 성공은 PERFECT, 3회 성공은 GOOD입니다.</li><li>지붕: 패널을 드래그·회전해 조립하고 잠금을 고정한 뒤 크레인으로 한 번만 올립니다. 철골·조립한 지붕: 빈손으로 E를 눌러 크레인 탑승, 좌우 키로 붐 회전, 위아래 키로 트롤리 이동, R/F로 승강합니다. 낮춘 뒤 멈추고 Space로 후크를 분리합니다. E로 내립니다.</li><li>공정이 끝나면 바로 다음 작업으로 이어집니다. 건물 앞·양옆 통로를 따라 이동하세요.</li></ol><p><b>2인 모드:</b> 1P는 WASD·E로 운반·직접 시공, 2P는 방향키·Space로 크레인과 볼트 고정을 돕습니다.</p><p>크레인 초록 중심 PERFECT / 초록 원 안 GOOD / 밖 MISS. 미스하면 자재가 반환됩니다. 직접 설치 중 멀어지면 취소·자재 반환.</p></details>
<details class="lab-touch"><summary>화면 조작 버튼</summary><div class="lab-control"><span>이동</span><button data-key="KeyW">↑</button><button data-key="KeyA">←</button><button data-key="KeyS">↓</button><button data-key="KeyD">→</button></div><div class="lab-control"><span>크레인</span><button data-key="ArrowLeft">회전 ←</button><button data-key="ArrowRight">회전 →</button></div><div class="lab-control"><span>트롤리</span><button data-key="ArrowUp">바깥 ↑</button><button data-key="ArrowDown">안쪽 ↓</button></div><div class="lab-control"><span>와이어</span><button data-key="KeyR">올리기 R</button><button data-key="KeyF">내리기 F</button></div></details>
<p class="lab-foot">별도 건설 체험 · 실제 게임 진행과 냥 잔액에 영향을 주지 않아요.<br>Tower Building · OpenClonk · Mindustry의 플레이 아이디어 참고</p></div></details></aside></main><div id="lab-dialog" class="lab-dialog-backdrop" hidden><section role="dialog" aria-modal="true" aria-labelledby="lab-dialog-title" tabindex="-1"><span class="lab-badge">SEOUL ARENA · CONSTRUCTION</span><h2 id="lab-dialog-title"></h2><div id="lab-dialog-content"></div><div id="lab-dialog-actions"></div></section></div>`;
const $ = id => root.querySelector(`#${id}`);
const integrated=!!options.integrated,network=options.network||null;
if(network)root.classList.add('construction-team-game');
let returnToIsland=null;
let settlementBusy=false,settlementError='';
const retrySettlement=document.createElement('button');retrySettlement.textContent='보상 저장 다시 시도';retrySettlement.hidden=true;$('result').append(retrySettlement);
retrySettlement.onclick=()=>settleProduction();
if(integrated){
  root.querySelector('.lab-practice').hidden=true;root.querySelector('.lab-modes').hidden=true;
  root.querySelector('.lab-foot').textContent='완공하면 냥과 숙련도를 받아요. 중도 종료한 공사는 보상 없이 끝나요.';
  root.querySelector('.lab-reward-note').innerHTML='완공 300냥 + 품질 성과급 · 일일 한도 적용';
  root.querySelectorAll('p').forEach(p=>{if(p.textContent.startsWith('2인 모드:'))p.hidden=true;});
  const exit=returnToIsland=document.createElement('button');exit.textContent='서울섬으로 돌아가기';exit.className='lab-return';exit.onclick=()=>state.done&&clearResult?options.onExit?.():openScreen('exit');root.querySelector('aside').prepend(exit);
}
let masteryStorage=null;try{if(!integrated)masteryStorage=window.localStorage;}catch{/* 저장이 제한된 브라우저도 체험은 가능하다. */}
let profile=options.initialProfile||loadLabMastery(masteryStorage),clearResult=null;
let state = createLab(false,profile.clears,profile.xp), previousUi = '', overview=false;
const cameraFocus=new THREE.Vector3(),cameraGoal=new THREE.Vector3();let cameraReady=false,drag=null;
const keys = new Set();
const interact=()=>network?network.interact():labInteract(state);
const strike=()=>network?network.strike():labDrop(state);
const panelTools=root.querySelector('.lab-panel-tools');
panelTools.addEventListener('toggle',()=>keys.clear(),{signal:lifetime.signal});
panelTools.addEventListener('keydown',e=>{
  if(e.code==='Escape'){e.preventDefault();e.stopPropagation();panelTools.open=false;panelTools.querySelector('summary').focus();}
  else if(e.target.closest('summary')&&(e.code==='Space'||e.code==='Enter'))e.stopPropagation();
},{signal:lifetime.signal});
const roofUI=mountRoofAssemblyUI(root.querySelector('.lab-view'),()=>state,index=>{if(network){network.lockRoof(state,index);return;}if(labLockRoof(state,index)&&state.roofAssembly.ready){keys.clear();$('site').focus({preventScroll:true});}},()=>screen==='playing',lifetime.signal);
let returnFocus=null,lastTotal=0,feedbackUntil=0;
function openScreen(next) {
  screen=next;keys.clear();
  const dialog=$('lab-dialog'),main=root.querySelector('main');
  dialog.hidden=next==='playing';main.inert=next!=='playing';
  if(next==='playing'){(returnFocus?.isConnected?returnFocus:$('site')).focus({preventScroll:true});return;}
  returnFocus=root.contains(document.activeElement)?document.activeElement:$('site');
  $('lab-dialog-title').textContent=next==='briefing'?'한 조각씩, 우리 손으로 완성':next==='restart'?'새 공사를 시작할까요?':'잠깐 쉬어가세요';
  $('lab-dialog-content').innerHTML=next==='briefing'?`<p>서울아레나 한 동을 완공하는 짧은 건설 체험입니다.<br>시간 제한 없이 네 공정을 차례로 배워 보세요.</p><div class="lab-brief-steps"><article><span>01</span><b>자재 운반</b><p>화살표를 따라 이동하고<br><kbd>E</kbd>로 줍고 내려놓기</p></article><article><span>02</span><b>직접 시공</b><p>기초는 <kbd>E</kbd> 유지<br>유리는 <kbd>Space</kbd> 타이밍</p></article><article><span>03</span><b>크레인 조종</b><p>방향키로 위치 조정<br><kbd>R</kbd> / <kbd>F</kbd> 승강</p></article></div><p class="lab-dialog-note">혼자서 모든 공정을 진행할 수 있어요. 키보드 2인은 같은 화면에서 역할을 나눠요. 실제 게임 보상과 연결되지 않은 테스트입니다.</p>`:next==='restart'?'<p>현재 공사 진행과 점수가 초기화됩니다.<br>취소하면 작업하던 상태에서 계속할 수 있어요.</p>':'<p>진행 시간과 자재, 크레인 움직임이 멈췄어요.<br>준비되면 작업을 이어가세요.</p>';
  if(network&&next==='briefing'){$('lab-dialog-content').textContent='2~4명이 자재 운반을 나눠 맡고 기초 → 하부 철골 → 상부 철골 → 유리 → 지붕 조립 → 지붕 설치를 함께 완료해요. 크레인·유리·조립은 한 번에 한 명이 작업합니다. 내 도움말을 열어도 다른 주민의 공사는 계속됩니다.';}
  if(network&&next==='paused')$('lab-dialog-content').textContent='내 조작만 쉬어갑니다. 다른 주민의 공사와 서버 시간은 계속 진행돼요.';
  $('lab-dialog-actions').replaceChildren();
  const add=(text,run,primary=false)=>{const button=document.createElement('button');button.type='button';button.textContent=text;if(primary)button.className='lab-primary';button.onclick=run;$('lab-dialog-actions').append(button);};
  if(next==='briefing'&&integrated&&!network){
    root.querySelector('.lab-dialog-note').textContent='완공한 공사의 냥과 숙련도는 계정에 저장돼요. 보상은 입장 후 30분 안에 완공한 공사에 지급돼요.';
    $('lab-dialog-content').firstElementChild.innerHTML='서울아레나 한 동을 완공하는 건설 게임입니다.<br>기초·철골·유리·지붕의 네 공정을 차례로 진행해 보세요.';
  }
  if(next==='exit'){ $('lab-dialog-title').textContent='공사를 그만둘까요?';$('lab-dialog-content').textContent=state.done?'완공 기록 저장을 아직 확인하지 못했어요. 돌아가서 저장 결과를 확인하거나 다시 시도해 주세요.':'이번 공사는 보상 없이 끝나고 서울섬 공사장 입구로 돌아가요.';add('계속하기',()=>openScreen('playing'));add('서울섬으로 돌아가기',()=>options.onExit?.(),true);}
  else if(next==='briefing'){add(network?'협동 현장 입장':'혼자 시작하기',()=>{if(!network)start(false);openScreen('playing');},true);if(!integrated)add('키보드 2인으로 시작',()=>{start(true);openScreen('playing');});else add('서울섬으로 돌아가기',()=>options.onExit?.());}
  else if(next==='restart'){add('계속하기',()=>openScreen('playing'));add('새로 시작',()=>{start(restartDuo);openScreen('playing');},true);}
  else {add('이어서 하기',()=>openScreen('playing'),true);if(integrated)add('서울섬으로 돌아가기',()=>state.done&&clearResult?options.onExit?.():openScreen('exit'));else add('처음부터',()=>requestRestart(state.duo));}
  dialog.querySelector('button')?.focus();
}
function togglePause(){if(screen==='briefing')return;openScreen(screen==='playing'?'paused':'playing');}
function requestRestart(duo){restartDuo=duo;if(!state.elapsed||state.done){start(duo);openScreen('playing');}else openScreen('restart');}
$('pause').onclick=togglePause;$('lab-replay').onclick=()=>integrated?options.onReplay?.():requestRestart(state.duo);
$('lab-dialog').addEventListener('keydown',e=>{
  e.stopPropagation();if(e.code==='Escape'){e.preventDefault();if(screen!=='briefing')openScreen('playing');return;}
  if(e.key==='Tab'){const buttons=[...$('lab-dialog').querySelectorAll('button')];const i=buttons.indexOf(document.activeElement);e.preventDefault();buttons[(i+(e.shiftKey?-1:1)+buttons.length)%buttons.length]?.focus();}
},{signal:lifetime.signal});
const scene = new THREE.Scene(); scene.background = new THREE.Color('#c9dcd9');scene.fog=new THREE.Fog('#c9dcd9',32,72);
scene.add(new THREE.HemisphereLight(0xfff4da, 0x607b70, 1.55));
const sun = new THREE.DirectionalLight(0xffefd2, 2.2); sun.position.set(-8, 18, 10);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);sun.shadow.camera.left=sun.shadow.camera.bottom=-16;sun.shadow.camera.right=sun.shadow.camera.top=16;sun.shadow.camera.far=50;sun.shadow.bias=-.0005;sun.shadow.normalBias=.035;scene.add(sun);
const renderer = new THREE.WebGLRenderer({ canvas: $('site'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
const camera = new THREE.PerspectiveCamera(43, 1, .1, 100);
function box(w,h,d,color,x,y,z,parent=scene) { const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),toonMat(color)); m.position.set(x,y,z); parent.add(m); return m; }
box(21,.2,20,'#a1b78b',0,-.15,0); box(19,.04,4,'#c5bdaa',0,0,6.5); box(3,.04,14,'#c5bdaa',-7,0,0);
const scenery=buildLabScenery();scene.add(scenery);
const glassPlatform=buildLabGlassPlatform();scene.add(glassPlatform);
const dome=buildLabArena();scene.add(dome.root);
dome.root.getObjectByName('construction-crane')?.traverse(o=>o.layers.set(3));
const foundation=new THREE.Mesh(new THREE.CylinderGeometry(3.6,3.6,.14,48),toonMat('#d7cdb7'));foundation.scale.z=2.6/3.6;foundation.position.set(0,.28,-2.8);scene.add(foundation);
const ramp=box(2.4,.08,3.1,'#bfac83',0,.13,1.5);ramp.rotation.x=Math.atan2(.35,3);
const foundationBridge=box(2.4,.08,.8,'#bfac83',0,.31,-.35);
function sign(text,color='#fff4d5') {
  const c=document.createElement('canvas');c.width=512;c.height=96;const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.strokeStyle='#d4c7a8';ctx.lineWidth=3;ctx.beginPath();ctx.roundRect(4,8,504,80,20);ctx.fill();ctx.stroke();ctx.fillStyle='#3d483b';ctx.font='bold 27px sans-serif';ctx.textAlign='center';ctx.fillText(text,256,61,480);
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(c),depthTest:true,depthWrite:false}));sprite.scale.set(3,.56,1);scene.add(sprite);return sprite;
}
const supplyGroups=[];
for(const s of LAB_SUPPLIES) { const g=buildLabSupply(s.kind);g.position.set(s.x,0,s.z);scene.add(g);const tag=sign(s.name);tag.position.set(s.x,1.8,s.z);supplyGroups.push({g,tag,kind:s.kind}); }
const workMarker=buildLabWorkMarker();scene.add(workMarker.root);
const supplyMarker=buildLabWorkMarker();supplyMarker.root.name='required-material-location';scene.add(supplyMarker.root);
supplyMarker.ring.material.color.set('#69d2df');supplyMarker.glow.material.color.set('#95e4ed');supplyMarker.pin.material.color.set('#58c3d4');
const supplyLabel=document.createElement('div');supplyLabel.className='lab-supply-label';supplyLabel.setAttribute('role','status');root.querySelector('.lab-view').append(supplyLabel);
let previousSupplyKind=null;
let workLabel='';
const guide=new THREE.Group();scene.add(guide);const arrow=new THREE.Mesh(new THREE.ConeGeometry(.18,.6,3),toonMat('#ffe297'));arrow.rotation.x=Math.PI/2;arrow.position.set(0,.15,.9);guide.add(arrow);
const craneVisual=buildLabCrane(),rig=craneVisual.root,boom=craneVisual.boom;rig.position.set(4,0,1);scene.add(rig);
const trolley=box(.6,.32,.6,'#42595c',0,7,0);
const hook=new THREE.Mesh(new THREE.TorusGeometry(.18,.055,6,18,Math.PI*1.6),toonMat('#495d5a'));scene.add(hook);
const targetZ=2;
const target=new THREE.Mesh(new THREE.RingGeometry(.28,.8,48),new THREE.MeshBasicMaterial({color:'#7fbf59',transparent:true,opacity:.65,side:THREE.DoubleSide}));target.rotation.x=-Math.PI/2;target.position.set(0,.08,targetZ);scene.add(target);
const center=new THREE.Mesh(new THREE.CircleGeometry(.27,32),new THREE.MeshBasicMaterial({color:'#e2ff98',side:THREE.DoubleSide}));center.rotation.x=-Math.PI/2;center.position.set(0,.09,targetZ);scene.add(center);
const cross=new THREE.Group();scene.add(cross);for(const axis of [0,1])box(axis? .035:2.1,.02,axis?2.1:.035,'#375e44',0,.1,0,cross);
const landingDeck=box(1.7,.12,1.7,'#829b9c',0,0,0);
const landingLegs=[[-.7,-.7],[-.7,.7],[.7,-.7],[.7,.7]].map(([x,z])=>({x,z,mesh:box(.065,1,.065,'#657d88',0,0,0)}));
for(const object of [target,center,...cross.children]){object.material.depthTest=false;object.material.depthWrite=false;object.renderOrder=12;}
const block=box(1,.5,.8,LAB_STAGES[0].color,0,6,targetZ);
block.material.visible=false;const steelLoad=buildLabLoad(),roofLoad=buildLabLoad(true);block.add(steelLoad,roofLoad);
const assembledRoof=new THREE.Group();assembledRoof.add(buildLabRoof());scene.add(assembledRoof);
for(const x of [-2.2,2.2])for(const z of [-1,1])box(.22,.18,.5,'#8c795a',x,-.34,z,assembledRoof);
const outline=new THREE.LineSegments(new THREE.EdgesGeometry(block.geometry),new THREE.LineBasicMaterial({color:'#ff9c42',depthTest:false,depthWrite:false}));outline.renderOrder=14;block.add(outline);
const cargoLabel=sign('현재 자재 ▼','#ffdfa0');cargoLabel.scale.set(2.3,.44,1);cargoLabel.material.depthWrite=false;
cargoLabel.material.depthTest=false;
const verticalGeometry=new THREE.BufferGeometry();verticalGeometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(6),3));
const verticalGuide=new THREE.Line(verticalGeometry,new THREE.LineDashedMaterial({color:'#ffb14b',dashSize:.18,gapSize:.12,depthTest:false,depthWrite:false}));verticalGuide.renderOrder=13;verticalGuide.frustumCulled=false;scene.add(verticalGuide);
const cargoProjection=new THREE.Mesh(new THREE.RingGeometry(.36,.43,32),new THREE.MeshBasicMaterial({color:'#ff9c42',side:THREE.DoubleSide,depthTest:false,depthWrite:false}));cargoProjection.rotation.x=-Math.PI/2;cargoProjection.renderOrder=13;scene.add(cargoProjection);
const rope=box(.025,1,.025,'#57635b',0,7,targetZ);
const shadow=new THREE.Mesh(new THREE.PlaneGeometry(1,.8),new THREE.MeshBasicMaterial({color:'#354a3b',transparent:true,opacity:.25,side:THREE.DoubleSide}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.12;scene.add(shadow);
const resident=options.look?createConstructionResident(options.look):null;let craneResident=options.look?createConstructionResident(options.look):null;
const player=resident?.root||buildLabWorker('#ce8957');let operator=craneResident?.root||buildLabWorker('#6c9aa1');scene.add(player,operator);operator.scale.setScalar(.45);operator.position.set(4.45,5.4,1.52);
const carry=new THREE.Group();carry.position.fromArray(resident?.carryPosition||[0,.9,.38]);player.add(carry);
const carryModels=new Map(LAB_SUPPLIES.map(s=>{const g=buildLabHeldMaterial(s.kind);carry.add(g);return [s.kind,g];}));
const tool=new THREE.Group();
if(resident){resident.avatar.joints.handR.add(tool);box(.05,.36,.05,'#8b6942',0,0,.04,tool);box(.28,.1,.14,'#758a93',0,.15,.04,tool);}
else{player.add(tool);box(.08,.6,.08,'#8b6942',.35,.9,.4,tool);box(.45,.12,.22,'#758a93',.35,1.2,.4,tool);}
const glassPanel=new THREE.Group();scene.add(glassPanel);
const pane=new THREE.Mesh(new THREE.BoxGeometry(1.3,1.5,.08),new THREE.MeshStandardMaterial({color:'#a8edf4',transparent:true,opacity:.65,roughness:.2,metalness:.2}));glassPanel.add(pane);
const crack=new THREE.Line(new THREE.BufferGeometry().setFromPoints([[-.5,.65],[-.12,.22],[.13,.05],[-.1,-.2],[.4,-.65]].map(([x,y])=>new THREE.Vector3(x,y,.06))),new THREE.LineBasicMaterial({color:'#ffffff',depthTest:false}));crack.renderOrder=10;glassPanel.add(crack);
const glassBolts=[[-.5,-.6],[.5,-.6],[.5,.6],[-.5,.6]].map(([x,y])=>{const b=new THREE.Mesh(new THREE.SphereGeometry(.07,8,6),toonMat('#fff8d2'));b.position.set(x,y,.08);glassPanel.add(b);return b;});
const shards=Array.from({length:14},(_,i)=>{const mesh=new THREE.Mesh(new THREE.CircleGeometry(.12+(i%3)*.03,3),new THREE.MeshBasicMaterial({color:i%2?'#d8fcff':'#66bfcf',transparent:true,side:THREE.DoubleSide,depthWrite:false}));scene.add(mesh);return mesh;});
const installed=[];
for(let i=0;i<LAB_STAGES.length;i++)for(let j=0;j<(network&&i===1?6:LAB_STAGES[i].jobs);j++){const [x,z,y]=(network&&i===1?LAB_TEAM_STEEL_TARGETS:LAB_STAGES[i].targets)[j],p={x,z,y},piece=buildLabInstalled(i,p.y);piece.position.set(p.x,p.y-(i===2?.9:0),p.z);if(i===2)piece.rotation.y=labGlassStation(j).target.yaw;if(i===3)piece.scale.x=.4;piece.visible=false;scene.add(piece);installed.push({piece,stage:i,index:j});}
scene.traverse(o=>{if(o.isMesh&&o.material?.depthWrite!==false){o.castShadow=true;o.receiveShadow=true;}});
function settleProduction(){
  if(settlementBusy||clearResult||!state.done)return;
  settlementBusy=true;settlementError='';previousUi='';
  Promise.resolve().then(()=>options.onComplete?.(structuredClone(state))).then(result=>{
    if(disposed)return;if(!result?.saved)throw Error('보상 저장을 확인하지 못했어요.');
    clearResult=result;profile=result;
  }).catch(error=>{if(!disposed)settlementError=error.message||'보상을 저장하지 못했어요.';})
    .finally(()=>{settlementBusy=false;previousUi='';});
}
function start(duo) { root.querySelector('.lab-panel-tools').open=false; const stored=loadLabMastery(masteryStorage);profile={...labMastery(Math.max(profile.clears,stored.clears),Math.max(profile.xp,stored.xp)),coins:Math.max(profile.coins||0,stored.coins||0)};state=createLab(duo,profile.clears,profile.xp);state.masteryCoins=profile.coins;clearResult=null;keys.clear();lastTotal=0;feedbackUntil=0; tourTime=0;tourAngle=0;tourZoom=1;overview=duo;previousUi='';cameraReady=false;screen='playing';$('interact').focus(); }
$('solo').onclick=()=>requestRestart(false);$('duo').onclick=()=>requestRestart(true);
$('practice').onclick=()=>{start(false);state.practice=true;state.stage=1;state.total=lastTotal=labStage(state).jobs;state.stock=2;state.operating=true;state.player={...labPad(state)};strike();};
$('glass-practice').onclick=()=>{start(false);state.practice=true;state.stage=2;state.total=lastTotal=labStage(state).jobs*2;state.stock=2;state.player={...labPad(state)};interact();};
$('finish-preview').onclick=()=>{start(false);state.stage=3;state.built=labStage(state).jobs;state.total=lastTotal=labTotalJobs(state);state.done=true;state.preview=true;state.message='완공 연출 미리보기 · 6초 감상 후 드래그로 둘러보세요.';};
$('roof-practice').onclick=()=>{start(false);state.practice=true;state.stage=3;state.total=lastTotal=labTotalJobs(state)-1;state.stock=3;state.player={...labPad(state)};interact();keys.clear();};
$('assembled-roof-preview').onclick=()=>{ $('roof-practice').onclick();for(const [i,p]of state.roofAssembly.pieces.entries()){moveRoofPiece(state.roofAssembly,i,p.targetX,p.targetY);rotateRoofPiece(state.roofAssembly,i,p.targetAngle-p.angle);labLockRoof(state,i);}state.message='조립 완료 지붕 미리보기 · E로 크레인에 연결해 올려 보세요.';};
$('reset-mastery').onclick=()=>{const reset=resetLabMasteryXP(masteryStorage);if(!reset){state.message='경험치 저장소에 접근할 수 없어 초기화하지 못했어요.';return;}profile=reset;start(state.duo);state.message='경험치 0 XP로 초기화했어요. 기본 능력으로 시간 테스트를 시작하세요.';};
$('crane-view').onclick=()=>overview=!overview;
$('lab-strike').onclick=()=>{if(screen==='playing')strike();};
$('interact').onpointerdown=e=>{e.preventDefault();if(screen!=='playing')return;e.currentTarget.setPointerCapture(e.pointerId);interact();keys.add('KeyE');};
$('interact').onpointerup=$('interact').onpointercancel=$('interact').onlostpointercapture=()=>keys.delete('KeyE');
$('interact').onclick=e=>{if(e.detail===0)interact();};$('drop').onclick=()=>{if(screen==='playing')strike();};
const controlled=new Set(['KeyW','KeyA','KeyS','KeyD','KeyR','KeyF','KeyV','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyE','Space']);
root.addEventListener('keydown',e=>{if(e.code==='Escape'){e.preventDefault();e.stopPropagation();togglePause();return;}if(screen!=='playing')return;if(!controlled.has(e.code)||e.ctrlKey||e.altKey||e.metaKey)return;e.preventDefault();e.stopPropagation();if(!keys.has(e.code)){if(e.code==='KeyE')interact();if(e.code==='Space')strike();if(e.code==='KeyV')overview=!overview;}keys.add(e.code);},{signal:lifetime.signal});
root.addEventListener('keyup',e=>{keys.delete(e.code);if(controlled.has(e.code))e.stopPropagation();},{signal:lifetime.signal});
window.addEventListener('blur',()=>{keys.clear();if(screen==='playing'&&!state.done)openScreen('paused');},{signal:lifetime.signal});
document.addEventListener('visibilitychange',()=>{keys.clear();if(document.hidden&&screen==='playing'&&!state.done)openScreen('paused');},{signal:lifetime.signal});
for(const button of root.querySelectorAll('[data-key]')) {
  button.onpointerdown=e=>{e.preventDefault();if(screen!=='playing')return;button.setPointerCapture(e.pointerId);keys.add(button.dataset.key);};
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=()=>keys.delete(button.dataset.key);
}
function ui() {
  root.classList.toggle('is-complete',state.done);
  returnToIsland?.classList.toggle('lab-exit-complete',state.done);
  roofUI.update();root.classList.toggle('roof-assembling',!!state.roofAssembly?.active);
  const stage=labStage(state),task=labTaskView(state);
  if(state.total>lastTotal){$('lab-feedback').innerHTML=`<small>작업 완료</small><b>${network?'팀 작업 완료':state.message.startsWith('PERFECT')?'PERFECT':'GOOD'}</b><span>${state.combo>1?`연속 퍼펙트 ×${state.combo}`:`${state.total} / ${labTotalJobs(state)} 설치`}</span>`;feedbackUntil=performance.now()+1900;lastTotal=state.total;}
  $('lab-feedback').hidden=performance.now()>feedbackUntil;
  $('crane-hud').hidden=!state.operating||stage.method!=='crane';
  if(state.operating){const p=labHook(state),goal=labTarget(state);$('crane-readout').textContent=`하중 높이 ${p.height.toFixed(1)}m · 건물 착지면 ${goal.y.toFixed(1)}m · 목표 거리 ${Math.hypot(p.x,p.z).toFixed(1)}m · 흔들림 ${p.sway.toFixed(2)}m · ${state.crane?.loaded?'부품 연결됨':'빈 후크 · Space로 자재 연결'}`;drawCraneMonitor($('crane-monitor').getContext('2d'),{x:goal.x+p.x,z:goal.z+p.z,height:p.height},goal);}
  $('manual').hidden=!state.manual;root.classList.toggle('manual-working',!!state.manual);
  if(state.manual){const bolt=state.manual.kind==='bolt',start=bolt?state.manual.zone.start*100:0,end=bolt?state.manual.zone.end*100:0;$('manual-label').textContent=bolt?`판정 ${state.manual.attempts}/4 · 성공 ${state.manual.bolts} · 실패 ${state.manual.failures}/2 · 2회 실패 시 파손`:'E를 유지해 기초 다지기';$('manual-progress').parentElement.style.background=bolt?`linear-gradient(90deg,#d88a75 ${start}%,#93bf6c ${start}%,#93bf6c ${end}%,#d88a75 ${end}%)`:'#e0e5d1';$('manual-progress').style.width=bolt?'3px':`${labWorkProgress(state)*100}%`;$('manual-progress').style.marginLeft=bolt?`${labWorkProgress(state)*100}%`:'0';$('manual-progress').style.transform=bolt?'translateX(-50%)':'none';$('manual-progress').style.background=bolt?'#354530':'#89af66';}
  if(state.manual){const bolt=state.manual.kind==='bolt';$('manual-hint').textContent=bolt?'초록에서 고정 · 2번 실패하면 파손':'E를 계속 눌러 기초를 다지세요';$('lab-strike').hidden=!bolt;$('lab-bolts').hidden=!bolt;$('lab-bolts').innerHTML=bolt?Array.from({length:4},(_,i)=>`<span class="${state.manual.results[i]===true?'hit':state.manual.results[i]===false?'miss':''}">${state.manual.results[i]===true?'✓':state.manual.results[i]===false?'×':i+1}</span>`).join(''):'';$('manual-progress').parentElement.setAttribute('aria-valuenow',String(Math.round(labWorkProgress(state)*100)));}
  const snapshot=JSON.stringify([state.stage,state.total,state.stock,state.carry,state.done,state.operating,state.score,state.message,Math.floor(state.elapsed),!!state.manual,state.brokenGlass,task.enabled,task.step]);
  if(snapshot===previousUi)return;previousUi=snapshot;
  $('lab-clock').textContent=`${String(Math.floor(state.elapsed/60)).padStart(2,'0')}:${String(Math.floor(state.elapsed%60)).padStart(2,'0')}`;
  const requiredMaterial=labSupplyView(state);$('lab-material-card').hidden=state.done;$('lab-material-name').textContent=requiredMaterial.label;$('lab-material-detail').textContent=requiredMaterial.detail;
  const mastery=labMastery(state.masteryClears,state.masteryXP);
  $('lab-mastery-title').textContent=`숙련 Lv.${mastery.level} · ${mastery.xp} XP${state.practice?' · 연습':''}`;
  $('lab-mastery-detail').textContent=mastery.next!=null?`다음 레벨까지 ${Math.max(0,mastery.next*100-mastery.xp)} XP`:'최고 숙련도 달성';
  $('lab-mastery-extra').textContent=`완공 ${mastery.clears}회 · 기초·철골·유리 ${mastery.jobs}회 · 지붕 조립 ${mastery.jobs}조각 + 설치 1회 · 한 번에 자재 ${mastery.pickup}개 · 유리 판정 ${Math.round(mastery.glassWidth*100)}% · ${integrated?'보유 냥':'테스트 잔액'} ${profile.coins||0}냥`;
  $('solo').setAttribute('aria-pressed',String(!state.duo));$('duo').setAttribute('aria-pressed',String(state.duo));
  $('message').textContent=state.message;$('stage').textContent=`${stage.name} · ${state.built}/${stage.jobs}`;
  $('stats').innerHTML=`<span><small>운반 중</small><b>${state.carry.length}<em> / ${labCapacity(state)}</em></b></span><span><small>납품 자재</small><b>${state.stock}<em>개</em></b></span><span><small>현장 점수</small><b>${state.score}<em>점</em></b></span>`;
  $('objective').replaceChildren();const taskTitle=document.createElement('b'),taskDetail=document.createElement('span');taskTitle.textContent=task.title;taskDetail.textContent=task.detail;$('objective').append(taskTitle,taskDetail);
  const progressPercent=Math.round(task.progress*100);
  $('progress').style.width=`${task.progress*100}%`;$('progress').parentElement.setAttribute('aria-valuenow',String(progressPercent));$('lab-progress-value').textContent=`${progressPercent}%`;
  const steps=[['collect','자재 모으기'],['deliver','작업 구역에 납품'],['install','직접 시공 / 설치']],current=steps.findIndex(([id])=>id===task.step);
  $('lab-checklist').innerHTML=steps.map(([id,name],i)=>`<li class="${state.done||i<current?'done':id===task.step?'current':''}"><span>${state.done||i<current?'✓':i+1}</span>${name}</li>`).join('');
  $('stages').innerHTML=LAB_STAGES.map((s,i)=>`<li class="${i<state.stage||state.done?'done':i===state.stage?'active':''}"${!state.done&&i===state.stage?' aria-current="step"':''}><span class="lab-stage-number">${i<state.stage||state.done?'✓':String(i+1).padStart(2,'0')}</span><b>${s.name}</b><small>${i===3?'조립 후 1':mastery.jobs}회</small></li>`).join('');
  if(network){const index=state.teamStage||0;$('stages').innerHTML=TEAM_CONSTRUCTION_STAGES.map((name,i)=>`<li class="${i<index||state.done?'done':i===index?'active':''}"${!state.done&&i===index?' aria-current="step"':''}><span class="lab-stage-number">${i<index||state.done?'✓':String(i+1).padStart(2,'0')}</span><b>${name}</b></li>`).join('');$('lab-mastery-title').textContent='협동 공사 · 6단계';$('lab-mastery-detail').textContent='기초 3회 · 철골 6회 · 유리 3회 · 지붕 3조각 + 설치 1회';$('lab-mastery-extra').textContent='함께 완성하는 공정입니다. 싱글 숙련도에 따라 공정 수가 줄어들지 않아요.';$('lab-replay').hidden=true;}
  $('result').hidden=!state.done;$('actions').hidden=state.done||!!state.roofAssembly?.active;
  const report=labReport(state);$('lab-medal').textContent=state.preview?'':('★'.repeat(report.stars)+'☆'.repeat(3-report.stars));$('lab-result-title').textContent=state.preview?'완공 연출 미리보기':report.title;
  $('summary').textContent=state.preview?'외관과 카메라만 확인하는 미리보기입니다. 플레이 기록과 점수는 계산하지 않아요.':`${state.score}점 · ${report.time} · 시공 성공률 ${report.accuracy}% · PERFECT ${state.perfect} / GOOD ${state.good} · 유리 파손 ${state.brokenGlass}회`;
  $('lab-mastery-result').textContent=clearResult?`숙련도 +${clearResult.gain.total} XP (완공 ${clearResult.gain.base} + PERFECT ${clearResult.gain.bonus})! 누적 ${profile.clears}회 · 다음 판 Lv.${profile.level} · 보상 +${clearResult.reward.total}냥 (기본 ${clearResult.reward.base} + 품질 ${clearResult.reward.bonus})${clearResult.saved?' · 이 브라우저에 저장했어요':' · 저장이 제한되어 현재 탭에서만 유지해요'}`:state.practice||state.preview?'연습과 미리보기에서는 숙련도가 쌓이지 않아요.':'';
  if(integrated){
    $('lab-mastery-result').textContent=clearResult?`숙련도 +${clearResult.gain.total} XP · 이번 보상 ${clearResult.reward.total}냥 · ${clearResult.message||'계정에 저장했어요.'}`:settlementBusy?'완공 기록과 보상을 저장하고 있어요.':settlementError||'';
    $('lab-replay').disabled=!clearResult;retrySettlement.hidden=!settlementError||settlementBusy;
  }
  if(network)$('lab-mastery-result').textContent=clearResult?`협동 보상 ${clearResult.reward.total}냥 · 서버 정산 완료`:settlementBusy?'서버의 협동 공사 정산을 기다리고 있어요.':settlementError||'';
  $('interact').disabled=!task.enabled;$('interact').textContent=task.action;
  $('drop').textContent=state.manual?.kind==='bolt'?'볼트 고정 · Space':state.crane?.loaded?'후크 분리 · Space':'자재 연결 · Space';
  $('drop').disabled=state.done||!(state.manual?.kind==='bolt'||state.operating&&!state.drop&&(state.stock>=stage.cost||state.crane?.loaded));
}
const crew=new Map();let displayedOperator=null;
function disposeCrew(remote){
  remote.tag.material.map?.dispose();remote.tag.material.dispose();
  remote.carried.traverse(o=>{o.geometry?.dispose();o.material?.dispose?.();});
  remote.avatar.dispose();remote.avatar.root.removeFromParent();
}
let last=performance.now();
// 완공 감상 이후에만 드래그와 확대를 허용해 시공 중 시점을 실수로 바꾸지 않게 한다.
$('site').addEventListener('pointerdown',e=>{if(!state.done||tourTime<6||screen!=='playing')return;drag={x:e.clientX,id:e.pointerId};$('site').setPointerCapture(e.pointerId);},{signal:lifetime.signal});
$('site').addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;tourAngle-=(e.clientX-drag.x)*.008;drag.x=e.clientX;},{signal:lifetime.signal});
for(const name of ['pointerup','pointercancel','lostpointercapture'])$('site').addEventListener(name,()=>drag=null,{signal:lifetime.signal});
$('site').addEventListener('wheel',e=>{if(!state.done||tourTime<6||screen!=='playing')return;e.preventDefault();tourZoom=Math.max(.8,Math.min(1.7,tourZoom+e.deltaY*.001));},{passive:false,signal:lifetime.signal});
openScreen('briefing');
renderer.setAnimationLoop(time=>{
  if(disposed)return;const dt=Math.min(.05,(time-last)/1000);last=time;
const active=screen==='playing'&&!document.hidden;
if(state.done&&active)tourTime+=dt;
  const wasRoofActive=state.roofAssembly?.active;
  if(network){const snapshot=network.update(keys,screen==='playing'&&!document.hidden,dt);if(snapshot)state=snapshot;if(wasRoofActive&&!state.roofAssembly?.active&&screen==='playing')$('site').focus({preventScroll:true});}
  if(!network&&!document.hidden&&screen==='playing')labStep(state,dt,{walkX:Number(keys.has('KeyD'))-Number(keys.has('KeyA')),walkZ:Number(keys.has('KeyS'))-Number(keys.has('KeyW')),hookX:Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft')),hookZ:Number(keys.has('ArrowDown'))-Number(keys.has('ArrowUp')),hoist:Number(keys.has('KeyR'))-Number(keys.has('KeyF')),work:keys.has('KeyE')});
  if(state.done&&!state.masteryAwarded&&!state.practice&&!state.preview){if(integrated){state.masteryAwarded=true;settleProduction();}else{clearResult=recordLabClear(state,masteryStorage);if(clearResult)profile=clearResult;}}
  const rect=$('site').getBoundingClientRect();if(renderer.domElement.width!==Math.round(rect.width*renderer.getPixelRatio())||renderer.domElement.height!==Math.round(rect.height*renderer.getPixelRatio())){renderer.setSize(rect.width,rect.height,false);camera.aspect=rect.width/rect.height;camera.updateProjectionMatrix();}
  const dx=state.player.x-player.position.x,dz=state.player.z-player.position.z,moving=Math.hypot(dx,dz)>.002;
  player.position.set(state.player.x,labGroundHeight(state),state.player.z);player.visible=!state.done&&(!state.operating||state.duo);operator.visible=state.operating&&!state.done;
  rig.visible=foundation.visible=ramp.visible=foundationBridge.visible=!state.done;
  if(moving)player.rotation.y=Math.atan2(dx,dz);else if(state.manual){const work=labTarget(state);player.rotation.y=Math.atan2(work.x-state.player.x,work.z-state.player.z);}
  if(resident)resident.animate(active?dt:0,state.elapsed,{moving:active&&moving,working:!!state.manual,carrying:state.carry.length>0});else player.userData.animate(state.elapsed,moving,!!state.manual,state.carry.length>0);
  if(craneResident)craneResident.animate(active?dt:0,state.elapsed,{working:state.operating});else operator.userData.animate(state.elapsed,false,state.operating);
  const delivery=labPad(state),goal=labTarget(state),crane=labStage(state).method==='crane',glassSite=labGlassStation(labJobIndices(labStage(state).jobs)[Math.min(state.built,labStage(state).jobs-1)]);
  glassPlatform.visible=!state.done&&(state.stage===2||state.onFacade);setLabSceneryComplete(scenery,state.done);
  const padY=state.stage===0?.42:state.stage===2?LAB_GLASS_DECK+.06:.07;
  updateLabWorkMarker(workMarker,{x:delivery.x,y:padY,z:delivery.z,time:state.elapsed,key:`${state.stage}:${state.built}`,visible:!state.done&&!state.manual});
  guide.visible=!state.done;
  const nextLabel=labWorkMarkerText(state,labStage(state));
  if(nextLabel!==workLabel){workLabel=nextLabel;$('lab-work-location').textContent=nextLabel;}
  guide.position.copy(player.position);const task=labTaskView(state),guideTarget=task.target||delivery;const waypoint=labWaypoint(state.player,guideTarget,state.stage===2||state.onFacade?'facade':state.stage===0||state.onFoundation);
  guide.rotation.y=Math.atan2(waypoint.x-state.player.x,waypoint.z-state.player.z);
  tool.visible=!!state.manual;tool.rotation.x=state.manual?.kind==='tamp'?Math.sin(state.elapsed*15)*.5:0;tool.rotation.z=state.manual?.kind==='bolt'?state.elapsed*12:0;
  glassPanel.visible=state.manual?.kind==='bolt';glassPanel.position.set(goal.x,goal.y,goal.z);glassPanel.rotation.y=glassSite.target.yaw;
  crack.visible=(state.manual?.failures||0)>0;
  glassBolts.forEach((b,i)=>b.material.color.set(state.manual?.results[i]===true?'#6fb75b':state.manual?.results[i]===false?'#db6d5e':'#fff8d2'));
  const breakAge=state.glassBreak?state.elapsed-state.glassBreak.at:Infinity;
  shards.forEach((m,i)=>{m.visible=breakAge<1.3;if(!m.visible)return;const a=i*Math.PI*2/14,speed=.7+(i%4)*.3;m.position.set(state.glassBreak.x+Math.cos(a)*speed*breakAge,Math.max(.12,(state.glassBreak.y||1.3)+Math.sin(a)*breakAge-2.8*breakAge*breakAge),state.glassBreak.z+Math.sin(a)*speed*breakAge);m.rotation.set(breakAge*(i+1),breakAge*4,breakAge*3);m.material.opacity=1-breakAge/1.3;});
  const masteryForFrame=labMastery(state.masteryClears,state.masteryXP);
  installed.forEach(({piece,stage,index})=>{
    const slots=stage===3?[0]:labJobIndices(network?(stage===1?6:3):masteryForFrame.jobs);
    const count=stage<state.stage?slots.length:stage===state.stage?state.built:0;
    piece.visible=!state.done&&slots.slice(0,count).includes(index);
  });
  target.position.set(goal.x,goal.y+.05,goal.z);center.position.set(goal.x,goal.y+.06,goal.z);cross.position.set(goal.x,goal.y,goal.z);target.visible=center.visible=cross.visible=crane&&!state.done;
  landingDeck.position.set(goal.x,goal.y-.08,goal.z);landingDeck.scale.set(state.stage===3?2:1,1,state.stage===3?1.4:1);landingDeck.visible=target.visible&&state.stage!==3;
  for(const leg of landingLegs){leg.mesh.visible=target.visible&&state.stage===1;leg.mesh.position.set(goal.x+leg.x,goal.y/2,goal.z+leg.z);leg.mesh.scale.y=goal.y;}
  carry.visible=state.carry.length>0;for(const[kind,model]of carryModels)model.visible=state.carry[0]===kind;
  const needed=labSupplyView(state);
  if(previousSupplyKind!==needed.kind){previousSupplyKind=needed.kind;for(const supply of supplyGroups)highlightLabSupply(supply.g,supply.kind===needed.kind);}
  for(const supply of supplyGroups){supply.g.visible=supply.tag.visible=!state.done;supply.tag.material.opacity=supply.kind===needed.kind?1:.35;}
  updateLabWorkMarker(supplyMarker,{x:needed.supply.x,y:.06,z:needed.supply.z,time:state.elapsed,key:String(state.stage),visible:needed.showMarker});
  const point=state.drop||labHook(state),height=state.drop?THREE.MathUtils.lerp(point.height,point.landingY,Math.min(1,state.drop.age/.75)):point.height;
  block.position.set(goal.x+point.x,Math.max(.2,height),goal.z+point.z);block.material.color.set(labStage(state).color);block.visible=shadow.visible=crane&&!state.done&&!!(state.crane?.loaded||state.drop);
  const cargoSize=labCargoSize(state.stage);block.scale.set(cargoSize.scaleX,1,cargoSize.scaleZ);steelLoad.visible=state.stage!==3;roofLoad.visible=state.stage===3;outline.visible=state.stage!==3;
  assembledRoof.visible=state.stage===3&&!!state.roofAssembly?.ready&&!state.done&&!state.crane?.loaded&&!state.drop;
  assembledRoof.position.set(delivery.x+LAB_ROOF.stagingX,LAB_ROOF.halfHeight+.18,delivery.z);
  cargoLabel.visible=verticalGuide.visible=cargoProjection.visible=block.visible;
  cargoLabel.position.set(block.position.x,block.position.y+1.1,block.position.z);
  const points=verticalGeometry.attributes.position;points.setXYZ(0,block.position.x,block.position.y-.25,block.position.z);points.setXYZ(1,block.position.x,goal.y+.08,block.position.z);points.needsUpdate=true;verticalGuide.computeLineDistances();
  cargoProjection.position.set(block.position.x,goal.y+.09,block.position.z);cargoProjection.material.color.set(Math.hypot(point.x,point.z)<=.28?'#fff5ac':'#ff9c42');
  trolley.position.set(point.trolleyX,7,point.trolleyZ);hook.position.set(goal.x+point.x,point.height+.3,goal.z+point.z);hook.visible=rope.visible=trolley.visible=crane&&!state.done;
  const wire=new THREE.Vector3().subVectors(trolley.position,hook.position);rope.position.copy(trolley.position).add(hook.position).multiplyScalar(.5);rope.scale.y=wire.length();rope.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),wire.normalize());
  shadow.position.set(goal.x+point.x,goal.y+.07,goal.z+point.z);
  const angle=state.crane?.angle||Math.atan2(point.trolleyZ-rig.position.z,point.trolleyX-rig.position.x);boom.position.set(Math.cos(angle)*6,7,Math.sin(angle)*6);boom.scale.x=12;boom.rotation.y=-angle;craneVisual.counter.rotation.y=-angle;
  const aligned=Math.hypot(point.x,point.z)<=.28;shadow.material.color.set(aligned?'#56a24a':'#354a3b');
  dome.update(labBuildingProgress(state),[],state.elapsed,state.done);
  const driving=state.operating&&!state.roofAssembly?.active&&crane&&!state.done&&!overview;root.classList.toggle('crane-driving',driving);
  root.querySelector('.lab-legend').textContent=state.done?(tourTime<6?'완공한 서울아레나를 한 바퀴 둘러보는 중이에요':'화면 드래그: 건물 둘러보기 · 마우스 휠: 확대 / 축소'):state.operating&&crane?(state.stage===3?'완성된 지붕을 올려 주세요 · 점선 아래 원: 지붕 수직 위치 · 초록 원: 목표':'주황 테두리: 현재 자재 · 점선 아래 원: 자재 수직 위치 · 초록 원: 목표'):'노란 고리: 납품·직접 시공 · 기초 공사는 정면 경사로로 올라가세요';
  const desiredFocus=new THREE.Vector3();camera.fov=47;
  if(state.roofAssembly?.active){cameraGoal.set(0,18,-2.79);desiredFocus.set(0,0,-2.8);}else if(state.done){const pose=labTourPose(tourTime,camera.aspect,tourAngle,tourZoom);cameraGoal.set(pose.x,pose.y,pose.z);desiredFocus.set(pose.target.x,pose.target.y,pose.target.z);}else if(state.manual?.kind==='bolt'||breakAge<1.3){const n=glassSite.normal,d=camera.aspect<1?6.5:5;cameraGoal.set(goal.x+n.x*d+n.z*2,3.8,goal.z+n.z*d-n.x*2);desiredFocus.set(goal.x,goal.y-.35,goal.z);}else if(driving){const pose=craneCameraPose({x:goal.x+point.x,z:goal.z+point.z,height:point.height,radius:state.stage===3?Math.hypot(cargoSize.x,cargoSize.z):0},goal,angle,camera.aspect);cameraGoal.copy(pose.position);camera.fov=pose.fov;desiredFocus.copy(pose.focus);}else{const roofReady=state.stage===3&&state.roofAssembly?.ready,zoom=(camera.aspect<1.25?1.2:1)*(roofReady?1.22:1);cameraGoal.set(12*zoom,15*zoom,18*zoom);desiredFocus.set(roofReady?1.3:-.8,1,roofReady?.6:0);}
  const blend=cameraReady?1-Math.exp(-dt*5):1;
  camera.position.lerp(cameraGoal,blend);cameraFocus.lerp(desiredFocus,blend);camera.lookAt(cameraFocus);cameraReady=true;
  camera.updateProjectionMatrix();
  const workLabelNode=$('lab-work-location');workLabelNode.hidden=state.done||!!state.manual||!!state.roofAssembly?.active;
  if(!workLabelNode.hidden){const projected=new THREE.Vector3(delivery.x,padY+1.65,delivery.z).project(camera),position=labWorkMarkerScreenPosition(projected,rect.width,rect.height,workLabelNode.offsetWidth);workLabelNode.style.left=`${position.left}px`;workLabelNode.style.top=`${position.top}px`;workLabelNode.classList.toggle('fresh',state.elapsed-workMarker.changedAt<2.5);}
  supplyLabel.hidden=!needed.showMarker;
  if(!supplyLabel.hidden){if(supplyLabel.textContent!==needed.label)supplyLabel.textContent=needed.label;const projected=new THREE.Vector3(needed.supply.x,2,needed.supply.z).project(camera),position=labWorkMarkerScreenPosition(projected,rect.width,rect.height,supplyLabel.offsetWidth);supplyLabel.style.left=`${position.left}px`;supplyLabel.style.top=`${position.top}px`;
    if(!workLabelNode.hidden){const local=element=>{const b=element.getBoundingClientRect();return {left:b.left-rect.left,right:b.right-rect.left,top:b.top-rect.top,bottom:b.bottom-rect.top};};supplyLabel.style.top=`${labSupplyLabelBottom(local(supplyLabel),local(workLabelNode),rect.height)}px`;}
  }
  if(network){
    const members=network.session?.lab?.workers||[],keep=new Set();
    for(const member of members){
      if(member.id===network.myId||!member.online)continue;keep.add(member.id);
      let remote=crew.get(member.id);
      if(!remote){const avatar=createConstructionResident(options.peerLook?.(member.id)||options.look);const tag=sign(member.nickname);tag.scale.set(2.3,.42,1);scene.remove(tag);tag.position.set(0,2.05,0);avatar.root.add(tag);const carried=buildLabHeldMaterial('steel');carried.position.fromArray(avatar.carryPosition);avatar.root.add(carried);remote={avatar,tag,carried,kind:'steel'};crew.set(member.id,remote);scene.add(avatar.root);}
      const pos=remote.avatar.root.position,moving=Math.hypot(pos.x-member.x,pos.z-member.z)>.03;
      const peerState={...state,player:member,onFoundation:member.foundation,onFacade:member.facade};
      pos.lerp(new THREE.Vector3(member.x,labGroundHeight(peerState),member.z),1-Math.exp(-dt*14));remote.avatar.root.rotation.y=member.yaw;remote.avatar.root.visible=!state.done&&state.operator!==member.id;
      if(member.carry[0]&&remote.kind!==member.carry[0]){remote.carried.traverse(o=>{o.geometry?.dispose();o.material?.dispose?.();});remote.carried.removeFromParent();remote.carried=buildLabHeldMaterial(member.carry[0]);remote.carried.position.fromArray(remote.avatar.carryPosition);remote.avatar.root.add(remote.carried);remote.kind=member.carry[0];}
      remote.carried.visible=member.carry.length>0;remote.avatar.animate(dt,state.elapsed,{moving,working:state.manualBy===member.id,carrying:member.carry.length>0});
    }
    for(const[id,remote]of crew)if(!keep.has(id)){disposeCrew(remote);crew.delete(id);}
    if(state.operator&&state.operator!==displayedOperator){
      displayedOperator=state.operator;const look=state.operator===network.myId?options.look:options.peerLook?.(state.operator)||options.look;
      if(look){operator.removeFromParent();craneResident?.dispose();craneResident=createConstructionResident(look);operator=craneResident.root;operator.scale.setScalar(.45);operator.position.set(4.45,5.4,1.52);scene.add(operator);}
    }
    operator.visible=!!state.operator&&!state.done;
root.querySelector('.lab-reward-note').textContent='협동 완공 보상 · 서버가 기여도에 따라 정산';
  }
  ui();renderer.render(scene,camera);
});

return {dispose(){if(disposed)return;disposed=true;keys.clear();network?.dispose();for(const remote of crew.values())disposeCrew(remote);crew.clear();lifetime.abort();renderer.setAnimationLoop(null);if(resident){scene.add(carry,tool);resident.dispose();craneResident.dispose();}dome.dispose();const geometries=new Set(),materials=new Set(),textures=new Set();scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of [o.material].flat().filter(Boolean)){materials.add(m);for(const value of Object.values(m))if(value?.isTexture&&value!==gradientMap())textures.add(value);}});geometries.forEach(g=>g.dispose());textures.forEach(t=>t.dispose());materials.forEach(m=>m.dispose());sun.shadow.dispose();renderer.dispose();root.replaceChildren();root.classList.remove('construction-game','construction-team-game','crane-driving','roof-assembling');root.removeAttribute('tabindex');}};
}
