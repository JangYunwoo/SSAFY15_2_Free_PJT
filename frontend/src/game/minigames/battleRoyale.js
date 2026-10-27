import * as THREE from 'three';
import { SurvivalGame } from './survival.js';
import { BattleClient } from './battleClient.js';
import { BattleTraining } from './battleTraining.js';
import { battleCameraFrame,easeBattleCamera,cameraBodyOpacity } from './battleCamera.js';
import {localBodyFade,upgradeKeyChoice,damageRecapText} from './battleExperience.js';
import { BATTLE_RULES as RULES, battleCategory, moveBattle, reconcileBattle, nearbyBattleLoot, battleUpgradeLabel } from './battleModel.js';
import {BattlePlayerFeedback,lootCapacityReason,selectBattleLoot,battleMovementPermission,nearbyAimBlock,weaponPickupComparison} from './battlePlayerFeedback.js';
import {PLAYER_RULES,battleVaultPlan,battleEyeHeight,battlePostureBlocked} from './battleLocomotion.js';
import {battleLocalPresentation,BattleLocalCorrection,BattleRemoteTimeline} from './battleRealtime.js';
import {loadBattleTrainingOptions,battleTrainingInfiniteAmmo} from './battleTrainingOptions.js';
import {loadBattleTrainingTarget,BattleTrainingTarget,disposeBattleTrainingTargetSource} from './battleTrainingTargets.js';
import { Avatar, npcLook } from '../character.js';
import { ui, miniHud, countdown, toast } from '../ui.js';
import { buildDrawnBlaster } from './drawnBlaster.js';
import { attachDrawnScope,scopeZoomCanvas } from './drawnScope.js';
import { openBlasterEditor } from './blasterEditor.js';
import { survivalClock, threatDirection } from './survivalView.js';
import {BattlePresentation} from './battlePresentation.js';
import {battleHeight} from './battleTerrain.js';
import {BATTLE_OBSTACLES} from './battleObstacles.js';
import {createBattleDaylight} from './battleLighting.js';
import {loadBattleControls,saveBattleControls,battleLook,battleRadiansPerCount,battleAction,battleMoveInput,battleKeyLabel} from './battleControls.js';
import {openBattleSettings} from './battleSettings.js';
import {BattlePointerLock,lockedBattleMotion} from './battlePointerLock.js';
import {audioCaption} from './battleSpatialAudio.js';
import {BattleViewmodel} from './battleViewmodel.js';
import {dampViewmodel} from './battleViewmodelMotion.js';
import {BattleDamageOverlay} from './battleDamageOverlay.js';
import {battlePlayLogKey,loadBattlePlayLog,recordBattlePlay,linkBattleRematch,summarizeBattlePlays,battleMetricLines} from './battlePlayLog.js';
import {battleCrosshairBloom,weaponHandlingHint,nextBattleZoneAdvice} from './battleTuning.js';
import {BattleOnboarding} from './battleOnboarding.js';
import {BattleFrameStats,battlePerformanceText,applyBattleQuality,restoreBattleQuality} from './battlePerformance.js';
import {appendBattleResultArt,nextBattleTip,battleRoundPresentation} from './battleResults.js';
import {exportBattleStudy,downloadBattleJson} from './battleStudy.js';
import {finishBattleWorkshopLoad} from './battleWorkshop.js';
import {BattleTutorialTraining,BattleTutorialProgress,TUTORIAL_STEPS} from './battleTutorial.js';
import {BattleTutorialView,tutorialDialog} from './battleTutorialView.js';
import '../../styles/battle-tutorial.css';
import '../../styles/battle-royale.css';
import '../../styles/battle-seoul.css';
import '../../styles/battle-combat.css';
import {BattleInputTrace} from './battleInputTrace.js';
import {BattleFireIntent} from './battleFireInput.js';
import {BattleAimTraining,aimSensitivityFields,saveAimProfile} from './battleAimCoach.js';
import {BattleAimCoachView} from './battleAimCoachView.js';
import {BattleMultiplayerView} from './battleMultiplayerView.js';
import {battleConnectionModel} from './battleSessionConnection.js';
import '../../styles/battle-multiplayer.css';
import '../../styles/battle-hud-layout.css';

const node = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const button = (label, action) => { const e = node('button', label, 'btn'); e.type = 'button'; e.onclick = action; return e; };
export function demoBattleArt() {
  const pixels = new Array(64 * 40 * 4).fill(0);
  for (let y = 10; y < 28; y++) for (let x = 10; x < (y < 19 ? 55 : 23); x++) { const i = (y * 64 + x) * 4; pixels.splice(i, 4, 74, 130, 180, 255); }
  return { pixels, grip: { x: .25, y: .6 }, muzzle: { x: .85, y: .35 } };
}
export class BattleRoyaleGame extends SurvivalGame {
  static meta = { ...SurvivalGame.meta, id: 'battleroyale', title: '그림 총 배틀로얄 · 데모', hint: 'WASD 이동 · 클릭 발사 · V 1/3인칭 · Q 조준 · E 줍기 · R 장전 · 1/2 교체 · 3 회복 · F 강화 · G 버리기 · M 지도 · B 소리 · Esc 메뉴' };
  build() {
    super.build();
    this.battleSupportHand=this.viewRig.getObjectByName('support-hand');this.battleSupportRest=this.battleSupportHand.position.clone();
    this.controls=loadBattleControls(globalThis.localStorage);this.fireIntent=new BattleFireIntent();this.blockedKeys=new Set();this.shoulder=1;this.shoulderOffset=1;this.cameraDistance=undefined;
    this.playerFeedback=new BattlePlayerFeedback();this.pickupSelectionId=null;this.stuckFor=0;
    this.playLogKey=battlePlayLogKey(ui.get().player?.id);
    this.tutorialProgress=new BattleTutorialProgress(globalThis.localStorage,ui.get().player?.id||'guest');
    this.onboarding=new BattleOnboarding(globalThis.localStorage,this.playLogKey+':guide');this.frameStats=new BattleFrameStats();
    try{this.practiceDifficulty=localStorage.getItem('seoul-island-battle-difficulty-v1')||'normal';}catch{this.practiceDifficulty='normal';}if(!PLAYER_RULES.difficulty[this.practiceDifficulty])this.practiceDifficulty='normal';
    document.removeEventListener('pointerlockchange',this.lockChanged);
    this.dragLook=false;
    this.debugLook=new URLSearchParams(location.search).has('input-check');
    this.inputTrace=new BattleInputTrace(document.getElementById('view'),this.debugLook);
    this.lookControl=new BattlePointerLock(document.getElementById('view'),{
      allowed:()=>this.firstPerson&&this.me?.alive&&!this.localMenu&&!this.settingsDialog?.open,
      onChange:locked=>{this.firing=false;this.fireIntent.clear();this.lastPointer=null;this.hudPaintAt=0;if(locked){this.feedbackText='';this.feedbackUntil=0;}else if(this.firstPerson&&['play','countdown'].includes(this.state))this.pauseFirstPerson();this.paintHud();},
      onFailure:error=>{this.lookError=error.name||'Error';this.lookErrorMessage=error.message||'';this.firing=false;this.sendStop();this.feedback('마우스 잠금이 연결되지 않았어요. ‘마우스 잠금 시작’을 다시 눌러 주세요.',6000);},
    });
    this.mouseLook=event=>this.pointer(event);document.addEventListener('mousemove',this.mouseLook);
    for(const child of [...this.scene.children]){if(child.isMesh)child.visible=false;if(child.isLight)this.scene.remove(child);}
    this.camera.far=2000;this.camera.updateProjectionMatrix();
    this.daylight=createBattleDaylight(this.scene);this.sun=this.daylight.sun;this.fixedDaylight=true;
    this.viewmodel=new BattleViewmodel(this);
    this.zoneMesh=new THREE.Group();this.scene.add(this.zoneMesh);
    this.presentation=new BattlePresentation(this);this.assetProgress='새 지형 불러오는 중…';
    this.assetsReady=this.presentation.load(text=>{this.assetProgress=text;const el=document.querySelector('[data-battle-loading]');if(el)el.textContent=text;}).catch(error=>{this.assetError=error;return false;});
    this.lootMeshes = new Map(); this.opponents = new Map(); this.pending = []; this.sampleArt = demoBattleArt();
    this.predicted = { x: 0, z: 0 }; this.epoch = 0; this.inputClock = 0;
    this.localCorrection=new BattleLocalCorrection();this.remoteTimeline=new BattleRemoteTimeline();this.bulletPool=[];
    this.bulletScratch=Array.from({length:5},()=>new THREE.Vector3());
    this.targetSourceReady=loadBattleTrainingTarget('/battle-assets/exports/training_scarecrow.glb').then(source=>{if(this.targetsDisposed)disposeBattleTrainingTargetSource(source);else this.targetSource=source;}).catch(()=>{});
    // The inherited firstPerson flag activates shooter input; cameraMode selects the actual view.
    this.cameraMode = 'third';
  }
  start() { void this.openMain(); }
  openMain() { return this.openWorkshop({main:true}); }
  onAvatar(){ super.onAvatar();this.viewmodel?.setLook(this.ctx.save.look); }
  applyArt(art) {
    this.viewmodel?.bind(null);this.scopeModel?.dispose();this.weapon?.dispose();this.art=art;
    this.weapon=this.presentation?this.presentation.createWeapon(art,this.firstPerson?this.mountedCategory:null):buildDrawnBlaster(art);
    this.scene.add(this.weapon.mesh);this.scopeModel=attachDrawnScope(this.weapon,art.scope);
    if(this.firstPerson)this.mountViewWeapon();
    this.updateBattleOptic();this.pose(.016,0,false);
  }
  makeClient(epoch) {
    return new BattleClient({ onRoom: (room) => { if (epoch === this.epoch) this.receiveBattle(room); },
      onStatus: (status) => { if (epoch !== this.epoch) return;this.presentation?.connectionChanged(status);this.connection = this.snapshot?.phase==='finished'&&status!=='online'?'finished':status;if(status==='online')this.connectionLostAt=0;else{this.connectionLostAt||=Date.now();this.firing=false;this.fireIntent.clear();this.pending=[];if(this.firstPerson&&!this.localMenu&&this.snapshot?.phase==='playing')this.pauseFirstPerson();}if(this.state==='lobby')this.paintLobby();this.paintConnection(); },
      onError: (message) => { if (epoch !== this.epoch||this.snapshot?.phase==='finished') return; toast(message); this.error = message; if (this.state === 'lobby') this.paintLobby(true);this.paintConnection(); } });
  }
  async openWorkshop({main=false}={}) {
    this.closeMultiplayerView();this.stopConnectionTimer();
    this.clearTutorial();this.tutorialIntent=null;this.aimCoachReturn=null;
    if(this.snapshot&&!this.training)recordBattlePlay(globalThis.localStorage,this.playLogKey,this.snapshot,this.me,{left:true,performance:this.frameStats.view(),graphics:this.controls.graphics});
    this.playerFeedback.reset();this.pickupSelectionId=null;this.stuckFor=0;
    this.settingsDialog?.close();this.menuPanel?.remove();this.menuPanel=null;
    this.training = null;
    const epoch = ++this.epoch; this.state = 'choose'; this.firstPerson = false; this.localMenu = false; this.upgradeVisible = false;
    this.firing = false; this.releaseLook(); this.viewRig.visible = false; countdown(null); this.clearBattleMeshes();
    const previous = this.client; this.client = this.makeClient(epoch); const leaving=previous?.leave().catch(() => {});
    this.snapshot = null; this.bank = {}; this.error = ''; this.resultKey = null; this.editor?.dispose(); this.editor = null;
    this.ctx.onBattleRoom?.(null,null);
    this.player.visible = true; this.player.position.set(0,battleHeight(0,0),0); this.camera.fov = 46; this.camera.position.set(2.8, 2.5, 4.8); this.camera.lookAt(-1.1, .9, 0); this.camera.updateProjectionMatrix();
    miniHud({ title: this.meta.title, maxHearts: 0, score: 0, combo: '', showTimer: false, hint: '그림은 외형만 변경 · 카테고리가 성능 결정 · 경기 시작은 빈손' });
    this.workshopLoading = true;
    if(main){this.workshopView='multiplayer';this.state='multiplayer';this.multiplayerScreen='entry';this.ensureMultiplayerView().showEntry({rooms:[],loading:true,busy:true});}
    else this.paintWorkshop();
    await Promise.all([finishBattleWorkshopLoad(this,epoch),leaving]);
    if(main&&epoch===this.epoch&&this.workshopView==='multiplayer'){
      if(this.presentation.ready)this.openMultiplayer();
      else this.ensureMultiplayerView().showEntry({rooms:[],error:this.error||'에셋을 준비하지 못했어요. 새로고침해 주세요.',busy:true});
    }
  }
  paintWorkshop() {
    this.closeMultiplayerView();
    this.workshopView='workshop';
    const panel = node('section', '', 'panel battle-workshop'); panel.setAttribute('aria-label', '배틀로얄 작업실');
    const header=node('header','','battle-workshop-header');header.append(node('span','서울섬 · 그림 총 배틀로얄','battle-eyebrow'),node('h2','내 그림으로 마지막까지'),node('p','빈손으로 출발해, 내 총으로 살아남기. 총을 주우면 저장한 그림이 입혀져요.'));panel.append(header);
    const tutorial=node('section','','battle-tutorial-launch');tutorial.append(node('h3',this.tutorialProgress.status==='done'?'기본 훈련 완료 · 언제든 다시 연습':'경기 전에, 내 손으로 한 번'),node('p','시간 제한 없는 10단계 · 총 줍기부터 조준·회복·원 이동까지 · 기록과 보상 없음'));
    const learn=button(this.tutorialProgress.status==='done'?'튜토리얼 다시 보기':'처음이라면 · 튜토리얼',()=>this.showTutorialIntro());learn.disabled=this.workshopLoading||!this.presentation.ready;tutorial.append(learn);
    const solo=node('section','','battle-solo');solo.setAttribute('aria-label','혼자 한 판 테스트');
    solo.append(node('span','BOT 연습 경기','battle-mode-stamp'),node('h3','혼자, 끝까지 한 판'),node('p','나 1명 + 봇 7명 · 빈손 출발 · 최대 8분 · 대전 기록과 보상 없음'));
    const lineup=node('div','','battle-lineup');lineup.setAttribute('aria-label','나 1명과 봇 7명');for(let i=0;i<8;i++)lineup.append(node('span',i?'BOT '+i:'나',i?'':'is-human'));solo.append(lineup);
    const difficultyLabel=node('label','봇 난이도 ','battle-difficulty'),difficulty=node('select');difficulty.setAttribute('aria-label','봇 난이도');for(const [id,p]of Object.entries(PLAYER_RULES.difficulty)){const option=node('option',p.name);option.value=id;difficulty.append(option);}difficulty.value=this.practiceDifficulty;difficulty.onchange=()=>{this.practiceDifficulty=difficulty.value;try{localStorage.setItem('seoul-island-battle-difficulty-v1',difficulty.value);}catch{}};difficultyLabel.append(difficulty);solo.append(difficultyLabel,node('p','쉬움은 느린 반응·짧은 사격, 어려움은 빠른 반응·정교한 조준입니다. 체력·총 성능·시야 규칙은 같아요.','battle-difficulty-help'));
    const practice=button(this.workshopLoading?'작품 불러오는 중…':'봇 7명과 한 판 시작',()=>this.enterQueue(true));practice.disabled=this.workshopLoading||!this.presentation.ready;solo.append(practice,button('이동·파밍 연습',()=>this.startTraining('pistol',{defaultArt:true,mobility:true})));tutorial.append(button('내 감도 찾기 · 에임 테스트',()=>this.showAimCoachIntro()));const launch=node('div','','battle-workshop-launch');launch.append(solo,tutorial);panel.append(launch);
    const classes = node('div', '', 'battle-class-grid');
    for (const [id, c] of Object.entries(RULES.categories)) {
      const card = node('div', '', 'battle-class-card');const icon=node('img');icon.src='/battle-assets/ui/category_'+id+'_48.png';icon.alt='';icon.width=icon.height=32;card.append(icon);
      card.append(node('h3', c.name), node('p', '헤드 ' + c.damage + ' / 바디 ' + c.damage*.5 + (c.pellets > 1 ? ' · 펠릿당 × ' + c.pellets : '') + ' · 탄창 ' + c.magazine + ' · 장전 ' + c.reload + '초'), node('p', this.bank[id] ? '내 그림 저장됨 · v' + this.bank[id].revision : '예시 외형으로 참가 가능'), button('그림 편집', () => this.editCategory(id)), button('사격 연습 · 기록 없음', () => this.startTraining(id)));
      card.append(button('기본 '+c.name+' 체험',()=>this.startTraining(id,{defaultArt:true})));
      if (this.bank[id]) card.append(button('이 그림을 기존 생존 모드에 사용', () => { try { localStorage.setItem('seoul-island-blaster-v1:' + (ui.get().player?.id || 'guest'), JSON.stringify(this.bank[id].art)); toast('이 브라우저의 싱글·협동 생존에 같은 외형을 준비했어요.'); } catch { toast('이 브라우저에 그림을 저장할 공간이 부족해요.'); } }));
      classes.append(card);
    }
    panel.append(classes, node('p', '데모: 4~8인 · 6~8분 · 굴곡 지형·제작 에셋 적용 · 벨 보상 없음'));
    const queue = button(this.workshopLoading ? '작품 불러오는 중…' : '멀티플레이 · 방 찾기', () => this.openMultiplayer()); queue.disabled = this.workshopLoading||!this.presentation.ready; panel.append(queue);
    panel.append(button('조작 · 감도 설정',()=>openBattleSettings(this)),button('최근 경기 기록', () => this.showHistory()),button('플레이 리포트 · 이 브라우저',()=>this.showPlayReport()));
    panel.append(button('첫 경기 안내 다시 보기',()=>{this.onboarding.setEnabled(true);toast('다음 경기에서 첫 총·조준·장전·원 이동을 안내해요.');}),button('기록 모아보기 · 8인 테스트',()=>{location.href='/battle-study.html';}));
    if(!this.presentation.ready){const loading=node('p',this.assetProgress,'battle-asset-loading');loading.dataset.battleLoading='';panel.append(loading);}
    if (this.error) panel.append(node('p', this.error, 'battle-error'));
    for(const b of panel.querySelectorAll('button'))if(['그림 편집','사격 연습 · 기록 없음','기본 권총 체험','기본 라이플 체험','기본 샷건 체험','이동·파밍 연습'].includes(b.textContent))b.disabled=this.workshopLoading||!this.presentation.ready;
    document.getElementById('miniOverlay').replaceChildren(panel);
  }
  editCategory(category) {
    this.workshopView='editor';
    this.editor?.dispose(); const epoch = this.epoch, entry = this.bank[category]; this.previewCategory = category;
    this.editor = openBlasterEditor(document.getElementById('miniOverlay'), {
      saved: entry?.art || this.sampleArt,
      onPreview: (art) => { if (epoch === this.epoch) this.applyArt(art); },
      onStart: async (art) => {
        if (this.saving) return; this.saving = true; const panel = document.querySelector('.blaster-editor'), save = panel?.querySelector('[data-action="start"]'); if (save) save.disabled = true;
        try {
          const value = await this.client.saveArtwork(category, art, entry?.revision || 0); if (epoch !== this.epoch) return;
          this.bank = value.items; this.editor?.dispose(); this.editor = null; this.paintWorkshop(); toast('계정에 그림을 저장했어요.');
        } catch (e) { if (epoch === this.epoch) { toast(e.message); panel?.querySelector('.blaster-editor-message')?.replaceChildren(node('span', e.message)); } }
        finally { this.saving = false; if (save?.isConnected) save.disabled = false; }
      }
    });
    const panel = document.querySelector('.blaster-editor'); panel.querySelector('h2').textContent = battleCategory(category).name + ' 외형 만들기';
    panel.querySelector('.blaster-start-rule').textContent = '외형만 저장합니다. 피해·탄창·확대율은 카테고리 규칙이며, 경기에서는 빈손으로 출발해요.';
    panel.querySelector('[data-action="start"]').textContent = '계정에 그림 저장';
    panel.querySelector('small').textContent = '그림의 크기·총구·스코프는 전투 판정을 바꾸지 않아요. 저장은 로그인 계정에 보관돼요.';
    panel.append(button('저장하지 않고 작업실로', () => { this.editor?.dispose(); this.editor = null; this.paintWorkshop(); }));
    const legacy = button('기존 서바이벌 그림 불러오기', () => {
      try { const saved = JSON.parse(localStorage.getItem('seoul-island-blaster-v1:' + (ui.get().player?.id || 'guest'))); if (!saved) return toast('이 브라우저에 이전 그림이 없어요.'); this.editor?.dispose(); this.bank[category] = { revision: entry?.revision || 0, art: saved }; this.editCategory(category); }
      catch { toast('이전 그림을 불러오지 못했어요. 원본은 그대로 보관돼요.'); }
    }); panel.append(legacy);
  }
  async showHistory() {
    this.workshopView='history';
    const epoch = this.epoch;
    try {
      const { items } = await this.client.history(); if (epoch !== this.epoch||this.workshopView!=='history') return;
      const panel = node('section', '', 'panel battle-workshop'); panel.append(node('h2', '최근 경기 기록'));
      for (const r of items) panel.append(node('p', r.placement + '위 · 처치 ' + r.kills + ' · 피해 ' + r.damage + ' · ' + survivalClock(r.survived)));
      if (!items.length) panel.append(node('p', '확정된 경기 기록이 없어요.'));
      panel.append(button('작업실로', () => this.paintWorkshop())); document.getElementById('miniOverlay').replaceChildren(panel);
    } catch (e) { toast(e.message); }
  }
  showPlayReport(){
    this.workshopView='report';
    const rows=loadBattlePlayLog(globalThis.localStorage,this.playLogKey),summary=summarizeBattlePlays(rows,RULES.version),panel=node('section','','panel battle-workshop battle-play-report');panel.setAttribute('aria-label','이 브라우저 플레이 리포트');
    const seconds=v=>v===null?'없음':v.toFixed(1)+'초';panel.append(node('h2','플레이 리포트'),node('p','서버가 계산한 내 플레이 지표 · 이 브라우저의 현재 계정에 최대30판 저장 · 외부 분석 서비스 전송 없음'),node('p',`현재 버전 ${summary.count}판 · 중도 퇴장 ${summary.left}판 · 다시 한 판 시작 ${summary.rematches}회`),node('p',`평균 첫 총 ${seconds(summary.firstWeapon)} · 평균 첫 피해 교환 ${seconds(summary.firstCombat)} · 평균 탄약 고갈 ${seconds(summary.drySeconds)}`),node('p',`교전 탈락 ${summary.combatDeaths}판 · 자기장 탈락 ${summary.zoneDeaths}판`));
    panel.append(node('small','첫 피해 교환은 실제 피해를 주거나 받은 시점입니다. 관전 시간은 제외하며, 재매칭은 다음 경기가 실제로 시작됐을 때만 셉니다. 아래 기록에는 연습/난이도/규칙 버전을 함께 표시합니다.'));
    for(const r of rows.slice(0,10)){const entry=node('article','','battle-play-entry');entry.append(node('h3',`${r.practice?'BOT '+(PLAYER_RULES.difficulty[r.difficulty]?.name||r.difficulty):'대전'} · ${r.status==='left'?'중도 퇴장':r.placement+'위'} · ${r.ruleVersion}`));for(const line of battleMetricLines(r))entry.append(node('p',line));entry.append(node('small',`탈락 원인 ${{combat:'교전',zone:'자기장',leave:'퇴장',survived:'생존'}[r.cause]||'알 수 없음'} · 다시 한 판 ${r.rematchedTo?'시작함':'기록 없음'}`));panel.append(entry);}
    if(!rows.length)panel.append(node('p','아직 기록이 없어요. 실제 서버 경기를 플레이하면 저장됩니다. 사격·이동 연습은 포함하지 않아요.'));
    const label=node('label','플레이 테스트 참가 코드 '),code=node('select');code.setAttribute('aria-label','플레이 테스트 참가 코드');for(const value of ['',...Array.from({length:8},(_,i)=>'P0'+(i+1))]){const option=node('option',value||'개인 기록 · 코드 없음');option.value=value;code.append(option);}try{code.value=localStorage.getItem(this.playLogKey+':participant')||'';}catch{}code.onchange=()=>{try{localStorage.setItem(this.playLogKey+':participant',code.value);}catch{}};label.append(code);panel.append(label,node('p','현재 버전 최근30판을 내려받습니다. 계정·상대 정보·총 그림·좌표는 포함하지 않아요.','battle-report-help'),button('내 플레이 기록 JSON 내려받기',()=>downloadBattleJson(exportBattleStudy(rows,{participant:code.value,ruleVersion:RULES.version}),'drawn-gun-'+(code.value||'personal')+'.json')),node('p',battlePerformanceText(this.frameStats),'battle-perf-note'));
    panel.append(button('작업실로',()=>this.paintWorkshop()));document.getElementById('miniOverlay').replaceChildren(panel);
  }
  closeMultiplayerView() {
    clearTimeout(this.multiplayerRefreshTimer);this.multiplayerRefreshTimer=null;
    this.multiplayerEntrySerial=(this.multiplayerEntrySerial||0)+1;
    this.multiplayerView?.dispose();this.multiplayerView=null;this.multiplayerScreen=null;
  }
  ensureMultiplayerView() {
    if(this.multiplayerView)return this.multiplayerView;
    return this.multiplayerView=new BattleMultiplayerView({host:document.getElementById('miniOverlay'),
      onQuickMatch:()=>this.enterQueue(),onPractice:()=>this.enterQueue(true),onSettings:()=>openBattleSettings(this),onCreateRoom:payload=>this.enterMultiplayer('create',payload),
      onJoinCode:code=>this.enterMultiplayer('code',{code}),onJoinRoom:id=>this.enterMultiplayer('join',{id}),
      onRefresh:()=>this.refreshMultiplayer(),onResume:()=>this.enterMultiplayer('resume'),
      onReady:ready=>{if(this.connection==='online')this.client?.setReady(ready);},
      onStart:()=>{if(this.connection==='online')this.client?.startRound();},
      onLeave:()=>this.leaveMultiplayer(),onReconnect:()=>this.reconnectBattle(),onBack:()=>this.openWorkshop(),onEntryEscape:()=>this.multiplayerView?.root?.focus({preventScroll:true})});
  }
  openMultiplayer() {
    if(!this.presentation.ready||this.busy)return;
    this.clearTutorial();this.firing=false;this.fireIntent.clear();this.releaseLook();this.localMenu=false;
    this.workshopView='multiplayer';this.state='multiplayer';this.multiplayerScreen='entry';this.firstPerson=false;this.error='';
    this.ensureMultiplayerView().showEntry({rooms:[],loading:true,error:'',canResume:false});
    void this.refreshMultiplayer();
  }
  async refreshMultiplayer() {
    if(this.multiplayerScreen!=='entry')return;
    clearTimeout(this.multiplayerRefreshTimer);const serial=++this.multiplayerEntrySerial,client=this.client;
    try{
      const [rooms,current]=await Promise.all([client.list(),client.mine()]);
      if(serial!==this.multiplayerEntrySerial||this.multiplayerScreen!=='entry')return;
      this.resumeMultiplayerRoom=current&&!current.practice&&current.phase!=='finished'?current:null;
      this.lastMultiplayerRooms=rooms;
      this.ensureMultiplayerView().showEntry({rooms,loading:false,error:'',canResume:!!this.resumeMultiplayerRoom,resumeRoom:this.resumeMultiplayerRoom,busy:this.busy});
    }catch(error){if(serial===this.multiplayerEntrySerial&&this.multiplayerScreen==='entry')this.ensureMultiplayerView().showEntry({rooms:[],loading:false,error:error.message,canResume:!!this.resumeMultiplayerRoom,resumeRoom:this.resumeMultiplayerRoom});}
    finally{if(serial===this.multiplayerEntrySerial&&this.multiplayerScreen==='entry')this.multiplayerRefreshTimer=setTimeout(()=>{if(document.hidden){this.multiplayerRefreshTimer=setTimeout(()=>this.refreshMultiplayer(),3000);}else void this.refreshMultiplayer();},3000);}
  }
  async enterMultiplayer(kind,payload={}) {
    if(this.busy||!this.presentation.ready)return;
    this.busy=true;clearTimeout(this.multiplayerRefreshTimer);this.multiplayerEntrySerial++;
    this.clearTutorial();this.editor?.dispose();this.editor=null;this.training=null;this.practiceRequested=false;
    const epoch=++this.epoch,previous=this.client;this.client=this.makeClient(epoch);
    this.state='lobby';this.firstPerson=false;this.localMenu=false;this.firing=false;this.fireIntent.clear();this.releaseLook();this.viewRig.visible=false;this.clearBattleMeshes();this.snapshot=null;this.error='';this.resultKey=null;this.connectionLostAt=0;
    if(this.multiplayerView){this.multiplayerView.externalBusy=true;this.multiplayerView.syncBusy();}
    void this.presentation.enableSound();
    try{
      previous?.close();
      if(kind==='resume'){
        const current=await this.client.mine();if(epoch!==this.epoch)return;
        if(!current||current.practice||current.phase==='finished')throw new Error('다시 접속할 경기가 없어요. 방 목록에서 참가해 주세요.');
        this.client.connect(current);
      }else if(kind==='create')await this.client.createRoom({...payload,look:this.ctx.save.look});
      else if(kind==='code')await this.client.joinCode(payload.code,{look:this.ctx.save.look});
      else await this.client.joinRoom(payload.id,{look:this.ctx.save.look});
    }catch(error){if(epoch===this.epoch){this.error=error.message;this.state='multiplayer';this.multiplayerScreen='entry';this.ensureMultiplayerView().showEntry({rooms:this.lastMultiplayerRooms||[],loading:false,error:this.error,canResume:!!this.resumeMultiplayerRoom,resumeRoom:this.resumeMultiplayerRoom});throw error;}}
    finally{if(epoch===this.epoch){this.busy=false;if(this.state==='lobby')this.paintLobby(true);else if(this.multiplayerView){this.multiplayerView.externalBusy=false;this.multiplayerView.syncBusy();}}}
  }
  async leaveMultiplayer() {
    if(this.busy)return;this.busy=true;this.sendStop();
    try{await this.client?.leave();}catch(error){toast(error.message);}finally{this.busy=false;}
    await this.openMain();
  }
  async reconnectBattle() {
    if(this.reconnectBusy)return;this.reconnectBusy=true;
    const epoch=this.epoch;
    try{
      const room=await this.client.mine();if(epoch!==this.epoch)return;
      if(!room||room.phase==='finished')throw new Error('접속 중인 경기가 없어요. 멀티플레이에서 다시 참가해 주세요.');
      this.client.close();this.client=this.makeClient(epoch);this.connectionLostAt=0;this.error='';this.client.connect(room);
    }catch(error){if(epoch===this.epoch){this.error=error.message;toast(error.message);this.paintConnection();if(this.state==='lobby')this.paintLobby(true);}}
    finally{this.reconnectBusy=false;}
  }
  stopConnectionTimer(){clearTimeout(this.connectionTimer);this.connectionTimer=null;}
  paintConnection() {
    this.stopConnectionTimer();if(!this.sessionPanel||!this.firstPerson||this.training)return;
    const model=battleConnectionModel({connection:this.connection,lostAt:this.connectionLostAt,graceSeconds:this.snapshot?.reconnectGraceSeconds||30,wantsConnection:this.client?.want!==false,finished:this.snapshot?.phase==='finished'});
    this.sessionPanel.hidden=!model.visible;this.sessionPanel.dataset.state=model.state;
    if(this.sessionCopy.textContent!==model.message)this.sessionCopy.textContent=model.message;
    this.sessionCount.textContent=model.state==='reconnecting'?`남은 시간 ${model.remaining}초`:'';
    this.sessionRetry.disabled=!model.canRetry||this.reconnectBusy;
    if(this.menuPanel){
      this.menuResume.disabled=this.connection!=='online';
      this.menuPanel.querySelector('.battle-menu-notice').textContent=this.connection!=='online'?'연결을 복구한 뒤 계속할 수 있어요. 다시 연결하거나 멀티플레이 메인으로 돌아가 주세요.':this.me?.alive?'경기는 계속됩니다. 메뉴 중에도 피해를 받습니다.':'관전 중입니다. 계속하기를 누르면 경기를 지켜볼 수 있어요.';
    }
    if(this.menuPanel&&(model.visible||this.menuConnection)){
      if(!this.menuConnection?.isConnected){this.menuConnection=node('div','','battle-menu-connection');this.menuConnectionText=node('p');this.menuConnectionText.setAttribute('role','status');this.menuReconnect=button('다시 연결',()=>this.reconnectBattle());this.menuConnection.append(this.menuConnectionText,this.menuReconnect);this.menuPanel.insertBefore(this.menuConnection,this.menuPanel.children[1]||null);}
      this.menuConnectionText.textContent=model.visible?model.message:'연결이 돌아왔어요. 계속하기를 누르면 경기를 이어갑니다.';this.menuReconnect.hidden=!model.canRetry;this.menuReconnect.disabled=this.reconnectBusy;
    }
    if(model.visible)this.connectionTimer=setTimeout(()=>this.paintConnection(),1000);
  }
  async enterQueue(practice = false) {
    if(!this.presentation.ready)return;
    if(this.tutorialProgress.shouldOffer&&!this.training?.isTutorial){this.showTutorialIntro(practice?'practice':'match');return;}
    this.clearTutorial();
    this.tutorialIntent=null;
    if(this.snapshot&&!this.training)recordBattlePlay(globalThis.localStorage,this.playLogKey,this.snapshot,this.me,{left:true,performance:this.frameStats.view(),graphics:this.controls.graphics});
    this.training = null;
    this.closeMultiplayerView();
    if(!this.presentation.ready)return;void this.presentation.enableSound();
    if (this.busy) return; this.busy = true; this.editor?.dispose(); this.editor = null;
    this.practiceRequested=practice;
    const epoch = ++this.epoch, previous = this.client; this.client = this.makeClient(epoch); this.state = 'lobby'; this.firstPerson = false; this.firing = false; this.localMenu = false; this.resultKey = null; this.releaseLook(); this.viewRig.visible = false; this.clearBattleMeshes(); this.snapshot = null; this.error = ''; this.paintLobby(true);
    try {
      await previous?.leave().catch(() => {}); if (epoch !== this.epoch) return;
      const current = await this.client.mine(); if (epoch !== this.epoch) return;
      if (current && current.phase !== 'finished' && !!current.practice === practice) this.client.connect(current);
      else if(practice) await this.client.practice({look:this.ctx.save.look,difficulty:this.practiceDifficulty});
      else await this.client.create({ look: this.ctx.save.look });
    } catch (e) { if (epoch === this.epoch) { this.error = e.message; this.paintLobby(true); } }
    finally { if (epoch === this.epoch) this.busy = false; }
  }
  paintLobby(force = false) {
    if(!(this.snapshot?.practice||this.practiceRequested)){
      this.multiplayerScreen='lobby';this.ensureMultiplayerView().showLobby(this.snapshot||{},{connection:this.connection||'connecting',error:this.error||'',busy:!!this.busy});return;
    }
    const r = this.snapshot, signature = [r?.players.length, Math.ceil(r?.queueIn || 0), this.error, this.connection].join(':'); if (!force && signature === this.lobbySignature) return; this.lobbySignature = signature;
    const isPractice=r?.practice || this.practiceRequested;
    const panel = node('section', '', 'panel battle-workshop'); panel.append(node('h2', isPractice?'봇 연습 준비':'빈손 출발 준비'), node('p', isPractice?'나 1명 + 봇 7명 · 연결되면 3초 후 시작 · 기록/보상 없음':'실제 참가자 ' + (r?.players.length || 0) + '/8명 · 최소 4명'));
    if (r) {
      for (const p of r.players) panel.append(node('p', p.name + (p.id === r.you ? ' (나)' : '') + ' · ' + (p.connected ? '연결됨' : '접속 확인 중')));
      if(!isPractice) panel.append(node('p', r.players.length < 4 ? '참가자를 기다리고 있어요. 봇은 자동으로 채우지 않아요.' : Math.ceil(r.queueIn) + '초 후 자동 시작 · 모두 연결되어야 해요.'));
      if (!isPractice && r.host === r.you) { const start = button('4명 이상 연결 · 지금 시작', () => this.client.send({ t: 'start' })); start.disabled = r.players.length < 4 || r.players.some((p) => !p.connected); panel.append(start); }
    }
    if (this.error) { panel.append(node('p', this.error, 'battle-error'), button('다시 연결', () => this.enterQueue(!!isPractice))); }
    panel.append(button('매칭 취소 · 작업실', () => this.openWorkshop())); document.getElementById('miniOverlay').replaceChildren(panel);
  }
  receiveBattle(room) {
    if(!this.training&&(room.mapVersion!==RULES.map.terrain.version||room.ruleVersion!==RULES.version)){this.error='서버의 전투 규칙 또는 지형 버전이 달라요. 업데이트 후 다시 참가해 주세요.';this.state='lobby';this.sendStop();this.paintLobby(true);return;}
    this.snapshot = room; this.me = room.players.find((p) => p.id === room.you); if (!this.me) return;
    this.ctx.onBattleRoom?.(room,this.me);
    if(this.frameRoom!==room.id){this.frameRoom=room.id;this.frameStats.reset();}
    if(!this.training){if(room.telemetry&&room.id!=='training'&&(!this.me.alive||room.phase==='finished'))recordBattlePlay(globalThis.localStorage,this.playLogKey,room,this.me,{performance:this.frameStats.view(),graphics:this.controls.graphics});if(room.phase==='playing'&&this.pendingRematch&&room.id!==this.pendingRematch){linkBattleRematch(globalThis.localStorage,this.playLogKey,this.pendingRematch,room);this.pendingRematch=null;}}
    if (room.phase === 'waiting') {
      if(this.firstPerson){this.firing=false;this.fireIntent.clear();this.firstPerson=false;this.localMenu=false;this.menuPanel?.remove();this.menuPanel=null;this.releaseLook();this.viewRig.visible=false;countdown(null);this.clearBattleMeshes();this.hud=null;this.sessionPanel=null;this.stopConnectionTimer();this.player.visible=true;this.camera.fov=46;this.camera.position.set(2.8,2.5,4.8);this.camera.lookAt(-1.1,.9,0);this.camera.updateProjectionMatrix();}
      this.state = 'lobby'; this.paintLobby(); return;
    }
    if (!this.firstPerson) {
      this.closeMultiplayerView();
      this.lookMeasurement=null;
      this.crouchWanted=false;this.proneWanted=false;this.sprintLatched=false;this.localCorrection.reset();this.remoteTimeline.reset();this.inputClock=0;
      this.playerFeedback.reset();this.pickupSelectionId=null;this.stuckFor=0;
      this.firstPerson = true; this.localMenu = false; this.state = 'play'; this.pending = []; this.predicted = { x: this.me.x, z: this.me.z }; this.yaw = this.me.yaw || 0; this.pitch = 0; this.drawHud(); this.setScoped(false);
    }
    this.state = room.phase === 'finished' ? 'done' : 'play';
    this.presentation.consume(room,this.me);
    this.playerFeedback.consume(room,this.me,performance.now());
    this.pending = this.pending.filter((p) => p.seq > this.me.ack);
    if (this.me.alive) {const previous=this.predicted;this.predicted=reconcileBattle(this.me,this.pending);if(!this.training)this.localCorrection.reconcile(previous,this.predicted);}
    this.remoteTimeline.push(room,performance.now());
    if (room.phase === 'countdown') countdown(Math.max(1, Math.ceil(room.countdown))); else countdown(null);
    for (const event of room.events || []) { if (event.type === 'shot') this.battleShot(); if (event.type === 'hurt') this.hitUntil = performance.now() + 350; }
    if (room.phase === 'finished' || !this.me.alive) { this.firing = false; this.pending = []; const key = room.id + ':' + room.phase + ':' + this.me.alive; if (this.resultKey !== key) { this.resultKey = key; this.showBattleResult(); } }
    this.paintHud();
  }
  drawHud() {
    this.damageOverlay?.dispose();
    const host = document.getElementById('miniOverlay'); host.innerHTML = '<div class="battle-hud"><div class="battle-top"></div><canvas class="battle-minimap" width="220" height="220" aria-label="안전지대와 내 위치"></canvas><div class="battle-compass" role="group" aria-label="바라보는 방향"></div><div class="survival-crosshair" role="img" aria-label="중앙 조준점"><i></i><i></i><i></i><i></i></div><div class="battle-health"><div><span>체력</span> <strong data-hp></strong></div><div class="battle-health-track"><div></div></div><small data-supplies></small></div><div class="battle-inventory"><div class="battle-weapon-name"></div><div class="battle-ammo"><strong></strong><span></span></div><div class="battle-action-state" role="status"></div><div class="battle-slots"></div></div><div class="battle-pickup" role="status"></div><div class="battle-connection" role="status"></div><div class="battle-feedback" role="status"></div><div class="battle-controls-hint"></div><div class="battle-tools"></div></div>';
    this.hud = host.firstElementChild; this.hud.dataset.hudLayout=this.controls.hudLayout; this.resultPanel = null; this.upgradePanel = null; this.upgradeVisible = false;
    this.sessionPanel=node('section','','battle-session-status');this.sessionPanel.hidden=true;this.sessionPanel.setAttribute('aria-label','경기 연결 상태');
    this.sessionCopy=node('p','','battle-session-copy');this.sessionCopy.setAttribute('role','status');this.sessionCount=node('span','','battle-session-count');this.sessionCount.setAttribute('role','timer');this.sessionCount.setAttribute('aria-live','off');
    this.sessionRetry=button('다시 연결',()=>this.reconnectBattle());const sessionActions=node('div','','battle-session-actions');sessionActions.append(this.sessionRetry,button('경기 나가기',()=>this.leaveMultiplayer()));this.sessionPanel.append(this.sessionCopy,this.sessionCount,sessionActions);this.hud.append(this.sessionPanel);this.paintConnection();
    const loadout=node('div','','battle-loadout'),weaponTools=node('div','','battle-weapon-tools');loadout.append(weaponTools,this.hud.querySelector('.battle-inventory'));this.hud.append(loadout);
    this.damageOverlay=new BattleDamageOverlay(this.hud);
    this.damageIndicator=node('div','','battle-damage-direction');this.damageIndicator.setAttribute('role','img');this.damageIndicator.setAttribute('aria-label','공격받은 방향');this.damageIndicator.hidden=true;this.hud.append(this.damageIndicator);
    this.damageStatus=node('div','','battle-damage-status');this.damageStatus.setAttribute('role','status');this.coverHint=node('div','','battle-cover-hint');this.audioCaption=node('div','','battle-audio-caption');this.audioCaption.setAttribute('role','status');this.hud.append(this.damageStatus,this.coverHint,this.audioCaption);
    this.motionStatus=node('div','','battle-motion-status');this.motionStatus.setAttribute('role','status');this.hud.append(this.motionStatus);
    this.confirmation=node('div','','battle-hit-label');this.confirmation.setAttribute('role','status');this.hud.append(this.confirmation);
    this.handlingHint=node('div','','battle-handling-hint');this.hud.querySelector('.battle-inventory').append(this.handlingHint);
    this.guide=node('div','','battle-first-guide');this.guide.setAttribute('role','status');this.hud.append(this.guide);
    this.actionProgress=node('div','','battle-action-progress');this.actionProgress.setAttribute('role','progressbar');this.actionProgress.setAttribute('aria-label','행동 진행');this.actionProgress.setAttribute('aria-valuemin','0');this.actionProgress.setAttribute('aria-valuemax','100');this.actionProgress.append(node('div'));this.hud.querySelector('.battle-action-state').after(this.actionProgress);
    const tools = this.hud.querySelector('.battle-tools');this.lookButton=button('마우스 잠금 시작',()=>this.requestLook());tools.append(this.lookButton); this.viewButton = button('', () => this.toggleBattleView()); tools.append(this.viewButton); if (!this.training) {this.upgradeButton=button('', () => this.openUpgrade());weaponTools.append(this.upgradeButton);}this.helpButton=button('조작 · H',()=>this.toggleBattleHelp());this.helpButton.setAttribute('aria-expanded','false');tools.append(this.helpButton,button('설정 · Esc', () => this.pauseFirstPerson()));
    this.hudNodes=Object.fromEntries([...this.hud.querySelectorAll('[class],[data-hp],[data-supplies]')].map(el=>[el.dataset.hp!==undefined?'hp':el.dataset.supplies!==undefined?'supplies':el.className,el]));this.hudPaintAt=0;
    if(this.debugLook){this.inputCheck=node('div','','battle-input-check');this.inputCheck.setAttribute('role','group');this.inputCheck.setAttribute('aria-label','마우스 입력 실측');this.hud.append(this.inputCheck);}
    miniHud({ title: this.meta.title, maxHearts: 0, score: 0, showTimer: false, combo: '', hint: this.meta.hint }); this.crosshair = this.hud.querySelector('.survival-crosshair'); this.scopeOverlay = null;
    this.updateBattleOptic();
  }
  paintHud() {
    if (!this.hud?.isConnected || !this.me || !this.snapshot) return;
    const now=performance.now();if(now<(this.hudPaintAt||0))return;this.hudPaintAt=now+80;
    const cue=this.presentation.heardCue;this.audioCaption.textContent=this.controls.audioCaptions&&cue&&now<cue.until?audioCaption(cue,this.yaw):'';
    const r = this.snapshot, me = this.me, eye = r.players.find((p) => p.id === r.observer) || me, gun = eye.weapon, c = battleCategory(gun?.category);
    this.onboarding.observe(r,me,{scoped:this.scoped,mapOpen:this.hud.classList.contains('battle-map-large'),interactive:this.lookControl.locked&&!this.localMenu});this.guide.textContent=this.localMenu?'':this.onboarding.hint(this.controls.bindings,r,me);
    const n=this.hudNodes,text=(id,value)=>{if(n[id]&&n[id].textContent!==String(value))n[id].textContent=value;},key=id=>battleKeyLabel(this.controls.bindings[id]);
    if(this.helpButton)this.helpButton.textContent='조작 · '+key('help');
    if(this.inputCheck){const d=this.lookMeasurement;this.inputCheck.textContent='입력 실측 · 잠금 '+(this.lookControl.locked?'ON':'OFF')+'\n'+(d?`${d.scoped?'확대':'일반'} · 회전 계수 ${d.radiansPerCount.toFixed(7)} rad/이동\n마우스 ΔX ${d.dx.toFixed(1)} · ΔY ${d.dy.toFixed(1)}\n버튼 없이 이동 ${d.freeEvents}회 / 전체 ${d.events}회\n회전 ${d.degrees.toFixed(3)}° / 기대 ${(d.dx*d.radiansPerCount*180/Math.PI).toFixed(3)}°`:'측정 대기 · 버튼을 누르지 말고 마우스를 움직이세요.');}
    if(this.inputCheck)this.inputCheck.textContent+='\n\n'+this.inputTrace.text(this);
    this.hud.style.setProperty('--battle-crosshair-scale',this.controls.crosshair);
    const alive = r.players.filter((p) => p.alive).length, remaining = r.duration - r.elapsed,roundView=battleRoundPresentation(r,me);
    this.hud.classList.toggle('battle-finished',roundView.finished);
    this.hud.querySelector('.battle-inventory').style.setProperty('--battle-gun-icon',`url('/battle-assets/ui/category_${gun?.category||'pistol'}_32.png')`);
    this.hud.querySelector('.battle-inventory').classList.toggle('has-gun',!!gun);
    this.viewButton?.style.setProperty('--battle-view-icon',`url('/battle-assets/ui/camera_${this.cameraMode}_32.png')`);
    text('battle-top',this.training ? '사격 연습 · 적중 '+this.training.hits+' · 피해 '+Math.round(me.damage) : (r.practice?'BOT '+(PLAYER_RULES.difficulty[r.difficulty]?.name||'보통')+'  /  ':'')+(roundView.finished?'경기 종료 · '+roundView.standing:'생존 '+alive+'  ·  '+survivalClock(remaining)+(me.alive?'':'  ·  관전 중')));
    text('hp',Math.ceil(eye.hp||0)+' / 100');n['battle-health'].querySelector('span').textContent=me.alive?'체력':'관전 체력';n['battle-health-track'].firstElementChild.style.width=Math.max(0,Math.min(100,eye.hp||0))+'%';n['battle-health'].classList.toggle('is-low',eye.hp<=30);
    text('supplies',me.alive?`[${key('heal')}] 회복 ${me.heals||0}   ·   [${key('upgrade')}] 칩 ${me.chips||0}`:(eye.botIntent?'봇 '+eye.botIntent+' · ':'관전 중 · ')+'[Esc] 결과 보기');
    text('battle-weapon-name',gun?c.name:'빈손 · 총부터 찾아보세요');
    const infiniteAmmo=battleTrainingInfiniteAmmo(this.training),ammo=n['battle-ammo'];const mag=gun?String(gun.magazine).padStart(2,'0'):'—',reserve=gun?'/ '+(infiniteAmmo?'∞':eye.ammo?.[gun.category]||0):'';
    if(ammo.firstElementChild.textContent!==mag)ammo.firstElementChild.textContent=mag;if(ammo.lastElementChild.textContent!==reserve)ammo.lastElementChild.textContent=reserve;
    ammo.classList.toggle('is-low',!!gun&&gun.magazine<=Math.ceil(c.magazine*.25));
    text('battle-action-state',eye.reloadMs>0?'장전 중 · '+(eye.reloadMs/1000).toFixed(1)+'초':eye.healMs>0?'회복 중 · '+(eye.healMs/1000).toFixed(1)+'초':gun?.magazine===0?(infiniteAmmo||eye.ammo?.[gun.category]>0?'탄창 비었음 · ['+key('reload')+'] 장전':'탄약 없음 · 다른 총이나 탄약을 찾아보세요'):gun&&!infiniteAmmo&&eye.ammo?.[gun.category]===0?'예비 탄약 없음 · 탄약을 찾아보세요':'');
    const remainingMs=eye.reloadMs||eye.healMs||0,duration=eye.reloadMs?(c?.reload||1)*(1-.1*(gun?.mods?.reload||0))*1000:3000,progress=Math.max(0,Math.min(100,100-remainingMs/duration*100));
    this.actionProgress.hidden=remainingMs<=0;this.actionProgress.firstElementChild.style.width=progress+'%';this.actionProgress.setAttribute('aria-valuenow',String(Math.round(progress)));this.actionProgress.setAttribute('aria-label',eye.reloadMs?'장전 진행':'회복 진행');
    text('battle-slots',(eye.guns||[]).map((g,i)=>(i===eye.slot?'● ':'')+'['+(i+1)+'] '+(g?battleCategory(g.category).name:'빈 슬롯')).join('   '));
    const degrees=((this.yaw*180/Math.PI)%360+360)%360; text('battle-compass',['N','NE','E','SE','S','SW','W','NW'][Math.round(degrees/45)%8]+'  '+Math.round(degrees)+'°');
    text('battle-controls-hint',!me.alive?'관전 중 · [Esc] 결과 보기':(this.lookControl.locked?'마우스 잠금 ON   ':'클릭해서 잠금 시작   ')+`[${key('pickup')}] 줍기   [${key('reload')}] 장전   우클릭 / ${key('scope')} 조준   [${key('shoulder')}] ${this.shoulder<0?'왼':'오른'}어깨   [${key('map')}] 지도`);
    const notice=this.playerFeedback.notice;
    const confirm=this.playerFeedback.confirmation;this.confirmation.textContent=confirm&&now<confirm.until?confirm.text:'';this.confirmation.classList.toggle('is-headshot',!!confirm?.headshot&&now<confirm.until);
    this.handlingHint.textContent=weaponHandlingHint(gun?.category);
    const fireState=this.presentation.state(eye),fireAge=(now-(fireState.shotAt??-Infinity))/1000;this.crosshair.style.setProperty('--battle-bloom',battleCrosshairBloom(gun?.category,fireState.burst,fireAge,gun?.mods)+'px');
    const body=me.alive?this.predicted:eye;this.motionStatus.textContent=body.vault?'장애물 넘는 중 · 사격 잠시 중단':body.prone?'엎드림':body.crouched?'웅크림':body.sprinting?'달리기':'';
    if(this.hud.classList.contains('battle-help-open'))text('battle-controls-hint',`WASD 이동 · [${key('sprint')}] 달리기 · [${key('crouch')}] 웅크리기 · [${key('prone')}] 엎드리기 · [${key('vault')}] 넘기\n클릭 발사 · 우클릭 / ${key('scope')} 조준 · [${key('reload')}] 장전 · [${key('pickup')}] 줍기\n[${key('view')}] 시점 · [${key('map')}] 지도 · [${key('help')}] 도움말 닫기 · Esc 메뉴`);
    text('battle-feedback',now<(this.feedbackUntil||0)?this.feedbackText||'':notice&&now<notice.until?notice.text:'');
    this.lookButton.hidden=document.pointerLockElement===document.getElementById('view')||!me.alive||this.localMenu;
    this.lookButton.disabled=!!this.lookControl.pending;this.lookButton.textContent=this.lookControl.pending?'마우스 연결 중…':'마우스 잠금 시작';
    if(this.upgradeButton){this.upgradeButton.textContent='강화 ['+key('upgrade')+']';this.upgradeButton.disabled=!me.alive||!gun||me.chips<1;}
    const nearby=nearbyBattleLoot(r,me),item=selectBattleLoot(nearby,this.pickupSelectionId,me);this.nearbyItems=nearby;this.pickup=item;this.pickupSelectionId=item?.id??null;
    const selectedIcon=item?.type==='gun'?'category_'+item.category:item?.type==='ammo'?'item_ammo_'+item.category:item?.type==='heal'?'item_heal':'item_upgrade';n['battle-pickup'].style.setProperty('--battle-loot-icon',`url('/battle-assets/ui/${selectedIcon}_32.png')`);
    this.aimMarker.visible=!!item&&me.alive&&!this.localMenu;if(item){this.aimMarker.position.set(item.x,battleHeight(item.x,item.z)+.045,item.z);this.aimMarker.scale.setScalar(2.2);this.aimMarker.material.color.set('#f1c87c');}
    const firstGun = !gun && r.loot.filter(i => i.type === 'gun').sort((a,b)=>Math.hypot(a.x-me.x,a.z-me.z)-Math.hypot(b.x-me.x,b.z-me.z))[0];
    const replacement = me.guns?.every(Boolean) ? me.guns[me.slot] : null;
    const replaceText = replacement ? ' · ' + (me.slot + 1) + '번 ' + battleCategory(replacement.category).name + ' (' + replacement.magazine + '발 · 강화 ' + Object.values(replacement.mods || {}).reduce((a,b)=>a+b,0) + ')와 교체' : ' · 줍고 장착';
    text('battle-pickup',item ? '['+key('pickup')+'] ' + (item.type === 'gun' ? battleCategory(item.category).name + replaceText : { ammo: (battleCategory(item.category)?.name || '') + ' 탄약 ' + item.amount, heal: '회복 아이템', chip: '강화 칩' }[item.type])+(lootCapacityReason(item,me)?' · 소지 한도 도달':'')+(nearby.length>1?'\n선택 '+(nearby.findIndex(i=>i.id===item.id)+1)+'/'+nearby.length+' · ['+key('cycleLoot')+'] 다른 아이템':'') : firstGun && me.alive ? '첫 총 찾기 · ' + threatDirection(firstGun,me,this.yaw).label + ' ' + Math.ceil(Math.hypot(firstGun.x-me.x,firstGun.z-me.z)) + 'm' : '');
    const zoneCenter = r.zoneCenter || [0,0];
    text('battle-connection',r.phase==='finished'?'경기 종료':this.connection !== 'online' ? '연결 복구 중 · 캐릭터는 공격받을 수 있어요' : Math.hypot(eye.x-zoneCenter[0], eye.z-zoneCenter[1]) > r.zone[0] ? '⚠ 안전지대 밖 · 지도 원 안으로 '+Math.ceil(Math.hypot(eye.x-zoneCenter[0],eye.z-zoneCenter[1])-r.zone[0])+'m 이동' : '');
    n['battle-minimap'].setAttribute('aria-label',roundView.finished?'경기 종료 · 최종 생존 '+alive+'명':'안전지대 · 다음 단계 '+Math.ceil(r.zone[2])+'초');
    let zone=n['battle-zone-label'];if(!zone){zone=node('div','','battle-zone-label');this.hud.append(zone);n['battle-zone-label']=zone;}
    text('battle-zone-label',this.training?'로컬 연습 · 기록 없음':roundView.finished?'경기 종료 · 최종 생존 '+alive+'명':'안전지대 '+Math.round(r.zone[0])+'m · '+Math.ceil(r.zone[2])+'초');
    const zoneAdvice=!this.training&&!roundView.finished&&nextBattleZoneAdvice(r,eye,this.yaw);if(zoneAdvice)n['battle-zone-label'].textContent+='\n'+zoneAdvice;
    this.hud.classList.toggle('battle-hurt', performance.now() < (this.hitUntil || 0));
    const hit=this.playerFeedback.hit,showHit=hit&&now<hit.until&&me.alive;
    this.damageOverlay?.update(showHit?hit:null,this.yaw,now,this.controls.damageMask,this.presentation.reduced);
    this.damageStatus.textContent=showHit?(hit.kind==='zone'?'자기장 피해 · 안전지대로 이동하세요.':'피격 -'+Math.max(1,Math.round(hit.damage))+' HP'+(hit.bearing!==null?' · '+threatDirection({x:me.x+Math.sin(hit.bearing),z:me.z-Math.cos(hit.bearing)},me,this.yaw).label:' · 공격 방향 확인 중')):'';
    this.damageStatus.classList.toggle('is-zone',showHit&&hit.kind==='zone');
    if(this.damageIndicator){this.damageIndicator.hidden=!showHit||hit.kind!=='combat'||hit.bearing===null;if(!this.damageIndicator.hidden){this.damageIndicator.style.setProperty('--damage-angle',(hit.bearing-this.yaw)+'rad');this.damageIndicator.setAttribute('aria-label',this.damageStatus.textContent);}}
    const obstruction=me.alive&&gun&&this.lookControl.locked&&!this.localMenu?nearbyAimBlock({...me,...this.predicted},this.yaw,this.pitch,2.5):null;
    this.vaultPlan=me.alive&&!this.localMenu&&!me.vault?battleVaultPlan({...this.predicted,yaw:this.yaw}):null;
    this.crosshair.classList.toggle('battle-aim-blocked',obstruction!==null);this.coverHint.textContent=obstruction!==null?'× 사격 경로 막힘 · '+obstruction.toFixed(1)+'m\n옆으로 이동하거나 ['+key('shoulder')+'] 어깨 전환':this.vaultPlan?'['+key('vault')+'] 낮은 장애물 넘기':this.stuckFor>.45&&me.alive&&!this.localMenu?'앞이 막혔어요 · 옆으로 이동하세요':'';
    if(item?.type==='gun')n['battle-pickup'].textContent+='\n'+weaponPickupComparison(item,me);
    const category = c ? gun.category : null, art = category ? this.artFor(eye, category) : null;
    if (this.mountedCategory !== category || this.mountedArt !== art) {
      this.mountedCategory = category; this.mountedArt = art;
      if (art) this.applyArt(art);
    }
    if (this.scoped && !me.weapon) this.setScoped(false);
    if (this.weapon) this.weapon.mesh.visible = !eye.healMs && !!art && (this.cameraMode === 'first' || this.scoped || this.player.visible);
    this.viewButton.textContent = (this.cameraMode === 'third' ? '3인칭' : '1인칭') + ' ['+key('view')+']'; this.viewButton.setAttribute('aria-pressed', String(this.cameraMode === 'first'));
    this.paintMinimap(eye);
    if (me.choices?.length) this.showUpgrade(); else if (this.upgradePanel) { this.upgradePanel.remove(); this.upgradePanel = null; this.upgradeVisible = false; }
    if (this.resultPanel && roundView.finished) this.resultPanel.querySelector('[data-result-state]').textContent = roundView.status;
  }
  artFor(player, category) { return player.art?.[category]?.art || this.presentation.world?.arts[category] || this.sampleArt; }
  paintMinimap(me) {
    const canvas = this.hud.querySelector('canvas'), g = canvas.getContext('2d'), s = 1; g.clearRect(0, 0, 220, 220); g.fillStyle = '#233c38'; g.fillRect(0, 0, 220, 220);
    for(const route of RULES.map.environment?.routes||[]){g.strokeStyle=route.kind==='road'?'#6f7562':'#435b4b';g.lineWidth=route.width*2;g.beginPath();route.points.forEach(([x,z],i)=>i?g.lineTo(110+x,110+z):g.moveTo(110+x,110+z));g.stroke();}
    for(const p of RULES.map.environment?.placements||[]){g.fillStyle=p.category==='building'?'#b6a58c':p.category==='tree'?'#486452':'#69756a';if(p.category==='building'){const poi=RULES.map.environment.pois.find(q=>q.id===p.id);g.fillRect(110+p.x-poi.width/2,110+p.z-poi.depth/2,poi.width,poi.depth);}else{g.beginPath();g.arc(110+p.x,110+p.z,p.category==='tree'?2:1.5,0,Math.PI*2);g.fill();}}
    g.fillStyle='#87958b';for(const c of RULES.map.covers)g.fillRect(110+c.x-c.width/2,110+c.z-c.depth/2,c.width,c.depth);
    const center = this.snapshot.zoneCenter || [0,0], next = this.snapshot.nextZone;
    g.strokeStyle = '#f0be80'; g.lineWidth = 2; g.beginPath(); g.arc(110+center[0], 110+center[1], Math.max(.1, this.snapshot.zone[0] * s), 0, Math.PI * 2); g.stroke();
    if (next) { g.setLineDash([4,4]); g.strokeStyle = '#fff'; g.beginPath(); g.arc(110+next.x,110+next.z,Math.max(.1,next.radius),0,Math.PI*2); g.stroke(); g.setLineDash([]); }
    if (this.snapshot.supplyIn >= 0 && this.snapshot.supplyIn <= 30) { g.fillStyle='#f4d485';g.fillRect(106,114,8,8); }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(110 + me.x, 110 + me.z, 4, 0, Math.PI * 2); g.fill();
    g.save();g.translate(110+me.x,110+me.z);g.rotate(this.yaw);g.fillStyle='#f1ce8a';g.beginPath();g.moveTo(0,-10);g.lineTo(-4,-4);g.lineTo(4,-4);g.closePath();g.fill();g.restore();
    for (const p of this.snapshot.players) if (p.visible && p.alive && p.id !== me.id) { g.fillStyle = '#f4b38c'; g.fillRect(108 + p.x, 108 + p.z, 4, 4); }
  }
  openUpgrade() { if (this.me?.alive) this.client.action('upgradeOpen'); }
  showUpgrade() {
    if(this.localMenu||this.settingsDialog?.open)return;
    if (this.closedUpgrade === this.me.upgradeToken) return;
    const timing=this.training?.isTutorial?'훈련은 시간 제한 없음 · 숫자키로 직접 선택하세요.':'이동·시점 유지 / 사격 잠시 중단 · '+(this.me.upgradeMs/1000).toFixed(1)+'초 후 첫 항목 자동 적용';
    if (this.upgradePanel?.dataset.token === this.me.upgradeToken) { this.upgradePanel.querySelector('p').textContent=timing; return; }
    this.upgradeVisible = true; this.firing = false;this.setScoped(false);this.upgradePanel?.remove();
    const panel = node('section', '', 'panel battle-upgrade'); panel.dataset.token = this.me.upgradeToken; panel.append(node('h3', '이동하면서 강화 선택'), node('p',timing));
    const gun = this.me.guns[this.me.slot], token = this.me.upgradeToken;
    this.me.choices.forEach((choice,index)=>panel.append(button('['+(index+1)+'] '+battleUpgradeLabel(choice, gun), () => this.chooseUpgrade(choice))));
    panel.append(button('['+battleKeyLabel(this.controls.bindings.upgrade)+'] 접기'+(this.training?.isTutorial?' · 다시 눌러 열기':' · 마감 유지'), () => this.foldUpgrade()));
    panel.setAttribute('role','group');panel.setAttribute('aria-label','현재 총 강화');this.upgradePanel = panel; document.getElementById('miniOverlay').append(panel);
  }
  foldUpgrade(){this.closedUpgrade=this.me?.upgradeToken;this.upgradePanel?.remove();this.upgradePanel=null;this.upgradeVisible=false;document.getElementById('view')?.focus();}
  chooseUpgrade(choice){if(!this.me?.choices?.includes(choice))return;this.client.action('upgrade',-1,{token:this.me.upgradeToken,choice});this.foldUpgrade();}
  showBattleResult() {
    this.settingsDialog?.close();this.menuPanel?.remove();this.menuPanel=null;
    this.resultPanel?.remove(); this.upgradePanel?.remove(); this.upgradeVisible = false; this.localMenu = true; this.releaseLook(); this.setScoped(false);
    const roundView=battleRoundPresentation(this.snapshot,this.me);
    const panel = node('section', '', 'panel battle-result'); if(this.snapshot.practice)panel.append(node('span','BOT 연습 경기','battle-mode-stamp')); panel.append(node('h2',roundView.outcome), node('p', '처치 ' + this.me.kills + ' · 피해 ' + this.me.damage + ' · 다음 판은 다시 빈손으로 시작해요.'));
    if(this.snapshot.recap){const recap=damageRecapText(this.snapshot.recap),details=node('details','','battle-recap');details.open=!this.me.alive;details.append(node('summary',recap.reason+' · 최근 피격'));const list=node('ol');for(const row of recap.rows)list.append(node('li',row));details.append(recap.rows.length?list:node('p','기록된 최근 피해가 없어요.'));panel.append(details);}
    if(this.snapshot.telemetry){const metrics=node('details','','battle-recap');metrics.open=true;metrics.append(node('summary','이번 판 플레이 지표'));for(const line of battleMetricLines(this.snapshot.telemetry))metrics.append(node('p',line));panel.append(metrics);}
    appendBattleResultArt(panel,this.snapshot.telemetry,category=>this.artFor(this.me,category));panel.append(node('p',nextBattleTip(this.snapshot.telemetry),'battle-next-tip'));
    const status = node('p',roundView.status); status.dataset.resultState = ''; panel.append(status);
    panel.append(button(this.snapshot.practice?'봇과 다시 한 판':this.snapshot.lobbyMode==='custom'?'멀티플레이에서 다음 판':'바로 다음 판', () => { this.localMenu=false;this.restart(); }));
    if(roundView.canSpectate)panel.append(button('관전 계속', () => { panel.remove(); this.resultPanel = null; this.localMenu = false; }));
    panel.append(button('그림 수정 · 작업실', () => this.openWorkshop()));
    const used=this.snapshot.telemetry?.loadout?.[0]?.category;if(used)panel.append(button('이 총 사격 연습',()=>this.startTraining(used)),button('이 총 그림 수정',async()=>{await this.openWorkshop();this.editCategory(used);}));
    panel.setAttribute('role','dialog');panel.setAttribute('aria-label','경기 결과');this.resultPanel = panel; document.getElementById('miniOverlay').append(panel);const heading=panel.querySelector('h2');heading.tabIndex=-1;heading.focus();
  }
  updateBattleOptic(){
    this.scopeOverlay?.remove();this.scopeOverlay=null;
    this.hud?.classList.remove('has-drawn-optic');
    if(!this.hud||!this.art?.scope?.enabled)return;
    const optic=node('div','','battle-drawn-optic');optic.setAttribute('aria-hidden','true');optic.append(scopeZoomCanvas(this.art));optic.hidden=!this.scoped;this.hud.append(optic);this.scopeOverlay=optic;this.hud.classList.toggle('has-drawn-optic',this.scoped);
  }
  setScoped(on) { this.scoped = !!on && !this.training?.isAimCoach && !!this.me?.weapon && this.me.alive && !this.me.vault && !this.localMenu&&!this.me.reloadMs&&!this.me.healMs;this.hud?.classList.toggle('is-scoped',this.scoped);this.hud?.classList.toggle('has-drawn-optic',this.scoped&&!!this.scopeOverlay);if(this.scopeOverlay)this.scopeOverlay.hidden=!this.scoped; this.mountViewWeapon(); }
  toggleScope() { this.setScoped(!this.scoped); }
  toggleBattleView() { if (!this.firstPerson || this.localMenu || this.upgradeVisible||this.training?.isAimCoach) return; this.cameraMode = this.cameraMode === 'third' ? 'first' : 'third'; this.firing = false;this.fireIntent.clear();this.sendFireEdge(false,true);this.setScoped(false); this.paintHud(); this.pose(0,0,false); }
  resize(aspect) { this.camera.aspect=aspect;if(!this.firstPerson)this.camera.fov=46;this.camera.updateProjectionMatrix(); }
  requestLook() {
    if(!this.firstPerson||this.localMenu||!this.me?.alive)return;
    document.getElementById('view')?.focus();this.firing=false;this.fireIntent.clear();this.lastPointer=null;this.lookControl.request(this.controls.rawInput);this.hudPaintAt=0;this.paintHud();
  }
  releaseLook(){this.fireIntent?.clear();this.lastBattleInput=null;this.lookControl?.release();}
  persistControls(){if(this.hud)this.hud.dataset.hudLayout=this.controls.hudLayout;this.tutorialView?.update();this.hudPaintAt=0;this.paintHud();return saveBattleControls(globalThis.localStorage,this.controls);}
  feedback(message,duration=2400){this.feedbackText=message;this.feedbackUntil=performance.now()+duration;this.hudPaintAt=0;}
  resumeBattleMenu(){if(!this.training&&this.connection!=='online'){this.paintConnection();return;}this.menuPanel?.remove();this.menuPanel=null;this.localMenu=false;this.hudPaintAt=0;this.requestLook();}
  pauseFirstPerson() {
    if (!this.firstPerson || this.localMenu) return;this.foldUpgrade(); this.localMenu = true; this.firing = false; this.setScoped(false); this.releaseLook(); this.sendStop();
    this.menuOpenedAt=performance.now();this.lookDragging=false;this.lastPointer=null;
    const panel=node('section','','panel battle-result battle-menu');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label','개인 메뉴');panel.append(node('h2','개인 메뉴'),node('p',this.training?.isTutorial?'튜토리얼 일시정지 · 시간과 목표 판정이 멈춰 있어요.':this.training?'사격 연습 · 감도를 맞춘 뒤 바로 쏴보세요.':'경기는 계속됩니다. 메뉴 중에도 피해를 받습니다.','battle-menu-notice'));
    this.menuResume=button('계속하기',()=>this.resumeBattleMenu());panel.append(this.menuResume,this.training?.isAimCoach?button('에임 테스트 처음부터',()=>this.startTraining('pistol',{defaultArt:true,aimCoach:true})):button('조작 · 감도 설정',()=>openBattleSettings(this,()=>panel.querySelectorAll('button')[1]?.focus())),button('멀티플레이 메인으로',()=>this.openMain()));
    if(this.training?.isTutorial)panel.append(node('h3',this.training.step?.title||'훈련 완료'),node('p',this.training.description(this.controls.bindings,this.controls)),node('p',this.training.status(this.controls.bindings)));
    if(this.training?.isTutorial)panel.append(button('현재 훈련 다시 시도',()=>{this.training.retry();this.predicted={...this.me};this.yaw=0;this.pitch=0;this.crouchWanted=!!this.me.crouched;this.proneWanted=!!this.me.prone;this.sprintLatched=false;this.closedUpgrade=null;this.hud.classList.remove('battle-map-large');this.resumeBattleMenu();}));
    panel.append(button(this.onboarding.enabled?'첫 경기 안내 끄기':'첫 경기 안내 켜기',()=>{this.onboarding.setEnabled(!this.onboarding.enabled);this.resumeBattleMenu();}),node('p',battlePerformanceText(this.frameStats),'battle-perf-note'));
    if(this.debugLook)panel.append(button('입력 측정 초기화 · 계속',()=>{this.lookMeasurement=null;this.resumeBattleMenu();}),button('입력 출처 진단 기록',()=>this.inputTrace.show()),button('새 입력 출처 기록 시작',()=>{this.inputTrace.reset();toast('입력 출처 기록을 새로 시작했어요.');}));
    panel.append(node('p',`이동 ${['forward','left','back','right'].map(id=>battleKeyLabel(this.controls.bindings[id])).join(' / ')} · 왼쪽 클릭 발사 · 우클릭 조준 전환 · 1 / 2 무기 교체`,'battle-menu-help'));
    panel.onkeydown=event=>{if(event.code==='Tab'){const buttons=[...panel.querySelectorAll('button')].filter(el=>!el.disabled&&el.getClientRects().length);const i=buttons.indexOf(document.activeElement);if(event.shiftKey&&i===0){event.preventDefault();buttons.at(-1).focus();}else if(!event.shiftKey&&i===buttons.length-1){event.preventDefault();buttons[0].focus();}}};
    document.getElementById('miniOverlay').append(panel);this.menuPanel=panel;this.paintConnection();[...panel.querySelectorAll('button')].find(el=>!el.disabled&&el.getClientRects().length)?.focus();
  }
  handleEscape() {
    if(this.multiplayerView?.handleEscape())return true;
    if(this.tutorialDialog?.element.open)return true;
    if(this.settingsDialog?.open){this.settingsDialog.close();return true;}
    if(this.multiplayerScreen==='entry'){this.multiplayerView?.root?.focus({preventScroll:true});return true;}
    if(this.multiplayerScreen==='lobby'){this.multiplayerView?.leaveButton?.focus();return true;}
    if (!this.firstPerson) return false;
    if (this.upgradePanel) {this.foldUpgrade();this.pauseFirstPerson();return true;}
    if(this.resultPanel)return true;
    if(this.me&&!this.me.alive){this.showBattleResult();return true;}
    if(this.localMenu){if(performance.now()-this.menuOpenedAt>180)this.resumeBattleMenu();return true;}
    this.pauseFirstPerson(); return true;
  }
  keyDown(code) {
    if(!this.firstPerson||this.localMenu||this.settingsDialog?.open)return;
    if(this.training?.isAimCoach)return;
    const action=battleAction(code,this.controls);
    if(this.upgradeVisible){const choice=upgradeKeyChoice(code,this.me.choices);if(choice)this.chooseUpgrade(choice);else if(action==='upgrade')this.foldUpgrade();return;}
    if(action==='help'){this.toggleBattleHelp();return;}
    if(!this.me.alive&&!['view','map','sound'].includes(action))return;
    if(!this.lookControl.locked&&!['view','map','sound'].includes(action))return;
    if(action==='sprint'&&this.controls.sprintToggle)this.sprintLatched=!this.sprintLatched;
    if((action==='crouch'||action==='prone')&&!this.me.vault){
      const prone=action==='prone'?!this.predicted.prone:false,crouched=action==='crouch'?!this.predicted.crouched:false;
      if(battlePostureBlocked({...this.predicted,yaw:this.yaw,prone,crouched}))this.feedback('자세를 바꿀 공간이 부족해요. 옆으로 이동해 주세요.');
      else{this.proneWanted=prone;this.crouchWanted=crouched;this.sprintLatched=false;this.hudPaintAt=0;}
    }
    if(action==='vault'){if(this.me.vault)return;if(this.predicted.prone){this.feedback('엎드린 상태에서는 넘을 수 없어요. 먼저 일어나 주세요.');return;}if(!battleVaultPlan({...this.predicted,yaw:this.yaw}))this.feedback('가까운 낮은 장애물을 바라보고 착지 공간을 확인해 주세요.');else{this.crouchWanted=false;this.proneWanted=false;this.firing=false;this.setScoped(false);this.client.input({x:0,z:0,yaw:this.yaw,pitch:this.pitch,fire:false,crouch:false,prone:false,sprint:false,aim:false,autoAmmo:false});this.client.action('vault',-1,{yaw:this.yaw});}return;}
    if(this.me.vault&&!['view','map','sound'].includes(action))return;
    if(['reload','drop','heal','upgrade','pickup'].includes(action)||code==='Digit1'||code==='Digit2')this.fireIntent.clear();
    if(action==='cycleLoot'){const items=nearbyBattleLoot(this.snapshot,this.me);if(items.length>1){const index=items.findIndex(item=>item.id===this.pickup?.id);this.pickupSelectionId=items[(index+1)%items.length].id;this.hudPaintAt=0;this.paintHud();}else this.feedback('가까운 다른 아이템이 없어요.');}
    if(action==='pickup'){if(this.pickup){const reason=lootCapacityReason(this.pickup,this.me);if(reason)this.feedback(reason);else this.client.action('pickup',this.pickup.id);}else this.feedback('보이는 아이템 가까이에서 주울 수 있어요.');}
    if(action==='reload'){if(this.me.reloadMs>0)this.feedback('장전 중 · '+(this.me.reloadMs/1000).toFixed(1)+'초 남음');else if(!this.me.weapon)this.feedback('먼저 총을 주워주세요.');else if(this.me.weapon.magazine===battleCategory(this.me.weapon.category).magazine)this.feedback('탄창이 가득 찼어요.');else if(!battleTrainingInfiniteAmmo(this.training)&&!this.me.ammo?.[this.me.weapon.category])this.feedback('이 총의 여분 탄약이 없어요.');else this.client.action('reload');}
    if(action==='drop')this.client.action('drop');
    if (code === 'Digit1' || code === 'Digit2') this.client.action('slot', Number(code.at(-1)) - 1);
    if(action==='heal'){if(!this.me.heals)this.feedback('회복 아이템이 없어요.');else if(this.me.hp>=100)this.feedback('체력이 가득 찼어요.');else this.client.action('heal');}
    if(action==='upgrade'){this.closedUpgrade=null;if(this.me.choices?.length)this.showUpgrade();else if(!this.me.weapon||this.me.chips<1)this.feedback('총과 강화 칩이 필요해요.');else this.openUpgrade();}
    if(action==='sound'){if(this.presentation.audio.enabled){this.presentation.audio.mute();this.feedback('경기 소리 꺼짐');}else{void this.presentation.enableSound();this.feedback('경기 소리 켜짐');}}
    if(action==='map')this.hud?.classList.toggle('battle-map-large');
    if(action==='scope')this.toggleScope();
    if(action==='view')this.toggleBattleView();
    if(action==='shoulder'){this.shoulder=-(this.shoulder||1);this.hudPaintAt=0;this.paintHud();}
  }
  pointer(e) {
    if(!this.firstPerson||!this.me?.alive||this.localMenu||this.settingsDialog?.open)return;
    const motion=lockedBattleMotion(e,this.lookControl.locked);if(!motion)return;
    const lookControls=this.training?.isAimCoach?this.training.coach.controls:this.controls;
    const before=this.yaw,look=battleLook(this.yaw,this.pitch,motion.dx,motion.dy,lookControls,this.scoped);
    if(this.predicted?.prone&&battlePostureBlocked({...this.predicted,yaw:look.yaw}))look.yaw=this.yaw;
    Object.assign(this,look);
    if(this.debugLook&&(motion.dx||motion.dy)){
      const radiansPerCount=battleRadiansPerCount(lookControls)*(this.scoped?lookControls.ads:1);
      if(!this.lookMeasurement||this.lookMeasurement.radiansPerCount!==radiansPerCount||this.lookMeasurement.scoped!==this.scoped)this.lookMeasurement={radiansPerCount,scoped:this.scoped,dx:0,dy:0,events:0,freeEvents:0,degrees:0};
      const d=this.lookMeasurement;d.dx+=motion.dx;d.dy+=motion.dy;d.events++;if(e.buttons===0)d.freeEvents++;d.degrees+=Math.atan2(Math.sin(this.yaw-before),Math.cos(this.yaw-before))*180/Math.PI;
    }
  }
  pointerDown(e) {if(e.button!==0||!this.me?.alive||this.localMenu||this.upgradeVisible||this.settingsDialog?.open||this.state!=='play')return;
    if(!this.lookControl.locked){this.requestLook();return;}
    if(!this.firing){this.fireIntent.capture(this.yaw,this.pitch,this.scoped);this.firing=true;this.presentation.weaponAudio?.trigger(true,performance.now(),this.me.weapon?.id);this.sendFireEdge(true);}
  }
  secondaryDown(){if(this.localMenu||this.upgradeVisible||!this.me?.alive||this.settingsDialog?.open)return;if(!this.lookControl.locked){this.requestLook();return;}this.toggleScope();}
  pointerUp(e){if(e?.button===2){this.lookDragging=false;this.lastPointer=null;}else{const wasFiring=this.firing;super.pointerUp(e);if(wasFiring&&!this.firing){this.presentation.weaponAudio?.stop();this.sendFireEdge(false);}}}
  sendFireEdge(fire,cancelFire=false){
    if(this.training||this.connection!=='online'||!this.lookControl.locked||this.localMenu)return;
    // An edge updates the held state immediately; it never adds a movement prediction step.
    this.client?.input({...this.lastBattleInput,x:this.lastBattleInput?.x||0,z:this.lastBattleInput?.z||0,yaw:this.yaw,pitch:this.pitch,aim:!!this.scoped,fire,cancelFire});
  }
  cancelInput() { this.firing = false; this.sendStop(); if (this.firstPerson) this.pauseFirstPerson(); }
  toggleBattleHelp(){const open=this.hud?.classList.toggle('battle-help-open');this.helpButton?.setAttribute('aria-expanded',String(!!open));this.hudPaintAt=0;this.paintHud();}
  sendStop() { this.presentation?.weaponAudio?.stop();this.fireIntent?.clear();this.lastBattleInput=null;this.sprintLatched=false;this.client?.input({ x: 0, z: 0, yaw: this.yaw || 0, pitch: this.pitch || 0, fire: false,cancelFire:true,crouch:!!this.crouchWanted,prone:!!this.proneWanted,sprint:false,aim:false,autoAmmo:false }); }
  pose(dt, t, moving) {
    if (!this.firstPerson) { if (this.avatar && this.weapon) super.pose(dt, t, moving); return; }
    if (!this.player) return;
    if((this.me?.reloadMs||this.me?.healMs||this.me?.vault)&&this.scoped)this.setScoped(false);
    const firstView=this.cameraMode === 'first' || this.scoped;
    if(!this.bodyFade||this.bodyFade.root!==this.player){this.bodyFade?.dispose();this.bodyFade=localBodyFade(this.player);}
    if(firstView){this.bodyFade.set(1);this.cameraDistance=undefined;}
    const eye=this.snapshot?.players.find(p=>p.id===this.snapshot.observer)||this.me;
    const fov=this.scoped?(battleCategory(eye?.weapon?.category)?.zoom||52):72;
    const nextFov=Math.abs(this.camera.fov-fov)<.001?fov:dampViewmodel(this.camera.fov,fov,.20,dt);
    if(this.camera.fov!==nextFov){this.camera.fov=nextFov;this.camera.updateProjectionMatrix();}
    if (firstView) {
      const subject=this.snapshot?.players.find(p=>p.id===this.snapshot.observer)||this.me,eye={...subject,...(this.me.alive?this.predicted:{})};
      this.presentation.animate(this.avatar,{...eye,yaw:this.yaw},dt,t,moving);
      this.player.visible=false; this.camera.position.set(this.player.position.x,this.player.position.y+battleEyeHeight(eye),this.player.position.z); this.camera.rotation.set(this.pitch,-this.yaw,0,'YXZ');
      this.camera.rotation.z=this.presentation.combat.hurtRoll()*this.controls.cameraShake;
      const weaponPose=this.presentation.weaponPose(eye),modelMotion=this.weapon?.animate?.(weaponPose);
      this.battleSupportHand.position.copy(this.battleSupportRest);this.battleSupportHand.position.z+=modelMotion?.supportZ||0;
      this.viewmodel.bind(this.weapon,this.mountedArt,this.mountedCategory);
      this.viewmodel.update(dt,t,{eye,scoped:this.scoped,moving,motion:{...weaponPose,...modelMotion},near:nearbyAimBlock(eye,this.yaw,this.pitch),look:eye.look||this.ctx.save.look,visible:!!this.mountedArt&&!eye.healMs});
      if(this.presentation.ready&&!this.firstPack){this.firstPack=this.presentation.world.prototypes.heal.clone(true);this.viewmodel.camera.add(this.firstPack);this.firstPack.position.set(.18,-.36,-.65);}
      if(this.firstPack)this.firstPack.visible=!!eye.healMs;
    } else {
      this.viewmodel.update(dt,t,{visible:false});
      const eye=this.snapshot?.players.find(p=>p.id===this.snapshot.observer) || this.me;
      this.shoulderOffset+=(this.shoulder-this.shoulderOffset)*(dt>0?1-Math.exp(-12*dt):1);
      const rawFrame=battleCameraFrame({...this.player.position,crouched:(this.me.alive?this.predicted:eye).crouched,prone:(this.me.alive?this.predicted:eye).prone,lift:(this.me.alive?this.predicted:eye).lift},this.yaw,this.pitch,BATTLE_OBSTACLES,this.snapshot?.players,eye?.id,battleCategory(eye?.weapon?.category)?.range || 85,this.shoulderOffset);
      const frame=easeBattleCamera(rawFrame,this.cameraDistance,dt);this.cameraDistance=frame.distance;
      this.camera.position.set(frame.position.x,frame.position.y,frame.position.z); this.camera.lookAt(frame.target.x,frame.target.y,frame.target.z);
      const opacity=cameraBodyOpacity(frame.distance);this.bodyFade.set(opacity);this.player.visible=opacity>.02;
      const visualPlayer={...eye,...(this.me.alive?this.predicted:{}),yaw:this.yaw};this.presentation.animate(this.avatar,visualPlayer,dt,t,moving);
      this.localActor??={avatar:this.avatar};this.localActor.avatar=this.avatar;if(this.presentation.ready)this.presentation.attachPack(this.localActor,visualPlayer);
      if (this.avatar && this.weapon) {
        const j=this.avatar.joints;
        this.player.updateMatrixWorld(true); j.handL.getWorldPosition(this.weapon.mesh.position); this.weapon.mesh.rotation.set(0,Math.PI-this.yaw,0); this.weapon.mesh.visible=!!this.mountedArt && this.player.visible && !eye.healMs;
        this.presentation.followReloadHand(this.avatar,this.weapon,this.weapon.animate?.(this.presentation.weaponPose(eye)),'R');
      }
    }
    if(firstView&&this.localActor?.pack)this.localActor.pack.visible=false;
    if(!firstView&&this.firstPack)this.firstPack.visible=false;
    this.camera.updateMatrixWorld(true); if (this.weapon) { this.weapon.mesh.updateMatrixWorld(true);this.viewmodel.worldPoint(this.weapon.muzzle,this.weapon,this.muzzleWorld); }
  }
  mountViewWeapon() { if (this.cameraMode === 'first' || this.scoped) { super.mountViewWeapon();if(this.weapon)this.viewmodel?.bind(this.weapon,this.mountedArt,this.mountedCategory); } else { if(this.weapon){this.scene.add(this.weapon.mesh);this.weapon.mesh.scale.setScalar(.65);}this.viewmodel?.update(0,0,{visible:false});this.viewRig.visible=false; } }
  battleShot() { const c=battleCategory(this.me?.weapon?.category);this.pitch=Math.min(1.1,this.pitch+(c?.recoilPitch||0)); }
  clearTutorial(){this.aimCoachView?.dispose();this.aimCoachView=null;this.aimCoachResultShown=false;this.tutorialUnsubscribe?.();this.tutorialUnsubscribe=null;this.tutorialView?.dispose();this.tutorialView=null;this.tutorialDialog?.dispose();this.tutorialDialog=null;if(this.training?.isTutorial)this.training.dispose();}
  showAimCoachIntro(returnIntent=null){
    if(!this.presentation.ready||this.workshopLoading)return;
    this.aimCoachReturn=returnIntent;
    this.tutorialDialog?.dispose();
    this.tutorialDialog=tutorialDialog({title:'숫자 대신 움직임으로 감도 찾기',body:'현재 감도와 이웃한 후보를 번갈아 써 봅니다. 빛나는 원을 조준하고 클릭하세요. 테스트 중에는 설정을 저장하지 않으며 결과를 보고 직접 적용할 수 있어요.',items:['DPI를 몰라도 시작할 수 있어요.','표적 18개 · 약 1분 · 이동과 확대 조준은 사용하지 않아요.','비슷한 결과면 현재 감도를 유지해요. 추천은 시작점이며 정답은 아니에요.'],actions:[{label:'에임 테스트 시작',primary:true,run:()=>{this.cameraMode='first';this.startTraining('pistol',{defaultArt:true,aimCoach:true});}},{label:'작업실로 돌아가기',run:()=>this.openWorkshop()}],onBack:()=>this.openWorkshop()});
  }
  finishAimCoach(){
    this.aimCoachResultShown=true;this.firing=false;this.fireIntent.clear();this.localMenu=true;this.releaseLook();this.sendStop();this.aimCoachView?.dispose();this.aimCoachView=null;
    const summary=this.training.coach.summary(),recommended=summary.profiles.find(p=>p.id===summary.recommendedId);
    const nextLabel=this.aimCoachReturn?'튜토리얼 계속':'사격 연습';
    const continuePractice=()=>{const intent=this.aimCoachReturn;this.aimCoachReturn=null;if(intent)this.startTutorial(intent);else this.startTraining('pistol',{defaultArt:true});};
    const body=!summary.enough?'명중 표본이 적어 새 감도를 추천하지 않았어요. 현재 감도를 유지하고 원한다면 다시 검사해 보세요.':summary.changed?'속도와 빗나감을 함께 비교했을 때 아래 후보가 더 편안한 시작점으로 나왔어요. 적용한 뒤 일반 사격 연습에서 느낌을 확인해 보세요.':'후보 사이의 차이가 작거나 현재 감도가 더 안정적이어서 기존 감도를 권합니다.';
    const actions=[];
    if(summary.enough&&summary.changed)actions.push({label:'추천 감도 적용하고 '+nextLabel,primary:true,run:()=>{
      const before=aimSensitivityFields(this.controls);this.aimPreviousControls=before;Object.assign(this.controls,recommended.fields);
      const saved=this.persistControls();const history=saved&&saveAimProfile(globalThis.localStorage,before,this.controls);
      continuePractice();this.feedback(saved?(history?'추천 감도를 저장했어요. 설정에서 이전 감도로 되돌릴 수 있어요.':'감도를 저장했어요. 이전 감도 기록은 저장하지 못했어요.'):'추천 감도를 이번 세션에 적용했어요. 브라우저 저장은 사용할 수 없어요.',6000);
    }});
    actions.push({label:'현재 감도로 '+nextLabel,primary:!summary.changed,run:continuePractice},{label:'에임 테스트 다시 하기',run:()=>{this.cameraMode='first';this.startTraining('pistol',{defaultArt:true,aimCoach:true});}},{label:'작업실로 돌아가기',run:()=>this.openWorkshop()});
    const items=summary.profiles.map(p=>`${p.label}${p.id===recommended.id?' · 추천':''}: ${p.hits}/${p.trials} 표적 완료 · 중앙 ${p.seconds.toFixed(2)}초 · 빗나간 클릭 ${p.misses}회 · 지나침 ${p.overshoots}회`);
    this.tutorialDialog=tutorialDialog({title:'내 감도 에임 테스트 결과',body,items,actions,onBack:()=>this.openWorkshop()});
  }
  showTutorialIntro(intent='workshop'){
    if(!this.presentation.ready||this.workshopLoading)return;
    this.tutorialIntent=intent;this.workshopView='tutorial';this.tutorialDialog?.dispose();
    const returnToWorkshop=()=>{this.tutorialDialog=null;this.tutorialIntent=null;this.paintWorkshop();document.querySelector('.battle-tutorial-launch button')?.focus();};
    const actions=[{label:'튜토리얼 시작',primary:true,run:()=>this.startTutorial(intent)}];
    actions.push({label:'먼저 내 감도 찾기 · 에임 테스트',run:()=>this.showAimCoachIntro(intent)});
    if(intent!=='workshop')actions.push({label:'건너뛰고 '+(intent==='practice'?'봇 경기 시작':'매칭 참가'),run:()=>{if(!this.tutorialProgress.save('skip'))toast('건너뛰기는 이번 세션에 적용됐지만 브라우저에 저장하지 못했어요.');void this.enterQueue(intent==='practice');}});
    actions.push({label:'작업실로 돌아가기',run:returnToWorkshop});
    this.tutorialDialog=tutorialDialog({title:'경기 전에, 내 손으로 한 번',body:'키보드와 마우스로 배우는 안전한 훈련입니다. 시작하면 커서가 사라지고 마우스로 시선을 돌려요. Esc로 언제든 멈추고 도움말·현재 단계 재시도·나가기를 선택할 수 있어요. 시간 제한과 공격하는 적은 없습니다.',items:['시점·이동·총 줍기','조준·명중·장전·무기 교체','달리기·웅크리기·회복·강화','지도 확인·다음 안전지대 이동'],actions,onBack:returnToWorkshop});
  }
  startTutorial(intent='workshop'){this.tutorialIntent=intent;this.cameraMode='first';this.startTraining('pistol',{tutorial:true});}
  finishTutorial(){
    this.tutorialProgress.save('done');this.firing=false;this.setScoped(false);this.localMenu=true;this.releaseLook();this.sendStop();this.tutorialView?.dispose();this.tutorialView=null;
    const intent=['match','practice'].includes(this.tutorialIntent)?this.tutorialIntent:null;
    const returnToWorkshop=()=>this.openWorkshop();
    const primary=intent?{label:intent==='practice'?'봇 7명과 한 판 시작':'빈손으로 매칭 참가',primary:true,run:()=>{this.tutorialIntent=null;return this.enterQueue(intent==='practice');}}:{label:'작업실로 돌아가기',primary:true,run:returnToWorkshop};
    const secondary=intent?{label:'작업실로 돌아가기',run:returnToWorkshop}:{label:'새로 봇 7명과 연습하기',run:()=>this.enterQueue(true)};
    this.tutorialDialog=tutorialDialog({title:'기본 훈련을 마쳤어요',body:'직접 해 본 조작으로 이제 한 판을 시작할 수 있어요. 실제 경기는 총과 아이템 없이 출발합니다.'+(this.tutorialProgress.persisted?'':' 완료는 이번 세션에 적용됐지만 브라우저에 저장하지 못했어요.'),items:TUTORIAL_STEPS.map(s=>s.title+' ✓'),actions:[
      primary,secondary,
      {label:'내 감도 찾기 · 에임 테스트',run:()=>this.showAimCoachIntro()},
      {label:'처음부터 다시 연습',run:()=>this.startTutorial(this.tutorialIntent)},
    ],onBack:()=>this.openWorkshop()});
  }
  startTraining(category,{defaultArt=false,mobility=false,tutorial=false,aimCoach=false}={}) {
    this.closeMultiplayerView();this.stopConnectionTimer();
    if(!this.presentation.ready)return;void this.presentation.enableSound();
    if(aimCoach)this.cameraMode='first';
    this.clearTutorial();this.menuPanel?.remove();this.menuPanel=null;this.settingsDialog?.close();
    ++this.epoch; void this.client?.leave().catch(() => {}); this.clearBattleMeshes(); this.firstPerson = false; this.localMenu = false; this.resultKey = null;
    this.training = aimCoach?new BattleAimTraining(this.controls,{},this.ctx.save.look):tutorial?new BattleTutorialTraining(this.bank,this.ctx.save.look):new BattleTraining(category, defaultArt?{}:this.bank, this.ctx.save.look,{mobility,infiniteAmmo:loadBattleTrainingOptions(globalThis.localStorage).infiniteAmmo}); this.connection = 'online';
    this.client = { input: () => -1, action: (kind,target,extra) => this.training?.action(kind,target,extra), leave: async () => {}, send: () => {} };
    this.receiveBattle(this.training.room);
    if(tutorial){this.tutorialView=new BattleTutorialView(this,this.training);const session=this.training;this.tutorialUnsubscribe=session.subscribe(()=>{if(this.training===session&&session.complete&&!this.tutorialDialog?.element.open)this.finishTutorial();});}
    if(aimCoach){this.aimCoachSerial=0;this.aimCoachView=new BattleAimCoachView(this,this.training);}
    this.requestLook();
  }
  update(dt, t, keys) {
    if (!this.firstPerson) { this.pose(dt, t, false); return; }
    const room = this.snapshot, me = this.me; if (!room || !me) return; dt = Math.min(.05, dt);
    const {canMove,blockHeld}=battleMovementPermission({alive:me.alive,locked:this.lookControl.locked,menu:this.localMenu||this.settingsDialog?.open,connected:this.connection==='online',phase:room.phase});
    if(blockHeld)for(const key of keys)this.blockedKeys.add(key);
    for(const key of this.blockedKeys)if(!keys.has(key))this.blockedKeys.delete(key);
    const activeKeys=this.blockedKeys.size?new Set([...keys].filter(key=>!this.blockedKeys.has(key))):keys;
    const axes=this.training?.isAimCoach?{x:0,z:0}:battleMoveInput(activeKeys,this.controls,canMove);
    const motion={sprint:canMove&&(this.controls.sprintToggle?this.sprintLatched:activeKeys.has(this.controls.bindings.sprint)),crouch:!!this.crouchWanted,prone:!!this.proneWanted,aim:!!this.scoped,autoAmmo:canMove&&this.controls.autoAmmo};
    const fireAllowed=canMove&&!this.upgradeVisible&&!me.vault;
    const fireAim=this.fireIntent.consume(fireAllowed);
    const frameInput={...axes,...motion,yaw:this.yaw,pitch:this.pitch,fire:fireAllowed&&this.firing};
    this.lastBattleInput=frameInput;
    const intended=canMove&&(axes.x||axes.z)?moveBattle(this.predicted,{...axes,...motion,yaw:this.yaw}):null;
    this.stuckFor=intended&&Math.hypot(intended.x-this.predicted.x,intended.z-this.predicted.z)<.005?this.stuckFor+dt:0;
    if(canMove&&this.firing&&me.weapon?.magazine===0&&!me.reloadMs&&performance.now()-(this.emptyAt||0)>750){this.emptyAt=performance.now();this.presentation.play('empty_click');}
    if(this.training?.isAimCoach&&!canMove)this.training.coach.observe(performance.now(),false,this.yaw,this.pitch);
    if (this.training&&(!(this.training.isTutorial||this.training.isAimCoach)||canMove)) {
      const input={...frameInput,fire:frameInput.fire||!!fireAim,fireAim,timeMs:performance.now(),interactive:canMove};
      this.snapshot = this.training.tick(dt,input); this.me = this.snapshot.players[0]; this.predicted = {...this.me};
      this.ctx.onBattleRoom?.(this.snapshot,this.me);
      this.presentation.consume(this.snapshot,this.me);
      this.playerFeedback.consume(this.snapshot,this.me,performance.now());
      if (this.snapshot.events.some(e=>e.type==='shot')) this.battleShot();
      if(this.training.isTutorial)this.training.observe({interactive:canMove,yaw:this.yaw,pitch:this.pitch,scoped:this.scoped,mapOpen:this.hud.classList.contains('battle-map-large')});
      if(this.training.isAimCoach&&this.aimCoachSerial!==this.training.coach.index){this.aimCoachSerial=this.training.coach.index;this.firing=false;this.fireIntent.clear();}
      if(this.training.isAimCoach&&this.training.coach.complete&&!this.aimCoachResultShown)this.finishAimCoach();
    }
    this.inputClock += dt;
    if (this.inputClock >= .05 && this.connection === 'online' && !this.training) {
      this.inputClock %= .05;
      const input=frameInput;
      const seq = this.client.input(input); if (canMove) { this.pending.push({ seq, input, dt: .05 }); this.pending = this.pending.slice(-40); this.predicted = moveBattle(this.predicted, input); }
    }
    this.presentation.weaponAudio?.update(performance.now(),{active:fireAllowed&&this.firing&&me.alive&&me.weapon?.category==='rifle'&&me.weapon.magazine>0&&!me.reloadMs&&!me.healMs,weaponId:me.weapon?.id,interval:battleCategory('rifle').interval});
    const eye = room.players.find((p) => p.id === room.observer) || me;
    const base=me.alive?(this.training?this.predicted:battleLocalPresentation(this.predicted,frameInput,this.inputClock,canMove)):eye;
    const target=me.alive&&!this.training?this.localCorrection.sample(base,dt):base;
    this.player.position.x=target.x;this.player.position.z=target.z;this.player.position.y=battleHeight(target.x,target.z)+(target.lift||0);
    this.daylight.focus(this.player.position);
    if (!me.alive) { this.yaw = eye.yaw || 0; this.pitch = eye.pitch || 0; }
    const moving=canMove&&(axes.x!==0||axes.z!==0);
    this.pose(dt, t, moving); this.zoneMesh.scale.set(Math.max(.05, room.zone[0]), 1, Math.max(.05, room.zone[0])); this.zoneMesh.position.x=room.zoneCenter?.[0] || 0; this.zoneMesh.position.z=room.zoneCenter?.[1] || 0;
    this.flash.visible=false;this.presentation.tick(performance.now(),this.camera,moving,me);this.crosshair?.classList.toggle('battle-hit-confirm',performance.now()<this.presentation.hitUntil);
    if(this.training)this.remoteTimeline.push(this.snapshot,performance.now());
    this.syncBattleMeshes(dt, t); this.paintHud();this.aimCoachView?.update();this.damageOverlay?.update(this.playerFeedback.hit,this.yaw,performance.now(),this.controls.damageMask,this.presentation.reduced);
  }
  syncBattleMeshes(dt, t) {
    const r = this.snapshot, ids = new Set();
    for (const it of r.loot) {
      ids.add(it.id); let mesh = this.lootMeshes.get(it.id);
      if(!mesh&&this.presentation.ready){mesh=this.presentation.createLoot(it);this.scene.add(mesh);this.lootMeshes.set(it.id,mesh);}
      if(mesh)mesh.position.set(it.x,battleHeight(it.x,it.z)+.02,it.z);
    }
    for(const [id,mesh]of this.lootMeshes)if(!ids.has(id)){mesh.removeFromParent();this.lootMeshes.delete(id);}
    const present = new Set(r.players.map(p=>p.id)),now=performance.now();
    for(const [id,peer]of this.opponents){const p=r.players.find(p=>p.id===id);if(!p?.visible||!p.alive||id===r.observer){peer.avatar.root.visible=false;if(peer.weapon)peer.weapon.mesh.visible=false;if(peer.pack)peer.pack.visible=false;}}
    for (const p of r.players) if (p.visible && p.alive && p.id !== r.observer) {
      let peer = this.opponents.get(p.id);
      if (!peer) { const avatar=p.trainingTarget?new BattleTrainingTarget({source:this.targetSource,reducedMotion:this.presentation.reduced}):new Avatar(p.look || npcLook({}), { height: 1.6 }); this.scene.add(avatar.root); peer = { avatar,remote:true,trainingTarget:!!p.trainingTarget };this.opponents.set(p.id, peer);avatar.root.position.set(p.x,battleHeight(p.x,p.z),p.z); }
      const pose=this.remoteTimeline.sample(p.id,now)||p,root=peer.avatar.root;
      const moving=Math.hypot(root.position.x-pose.x,root.position.z-pose.z)>.0005;
      root.visible=true;root.position.set(pose.x,battleHeight(pose.x,pose.z)+(pose.lift||0),pose.z);
      if(peer.trainingTarget){root.rotation.y=-(p.yaw||0);const state=this.presentation.state(p);if(Number.isFinite(state.hitAt)&&state.hitAt!==peer.hitAt){peer.avatar.hit(state.hitRegion,now);peer.hitAt=state.hitAt;}peer.avatar.update(dt,now);continue;}
      const displayed={...p,...pose};this.presentation.animate(peer.avatar,displayed,dt,t,moving,{remote:true});if(this.presentation.ready)this.presentation.attachPack(peer,displayed);
      const art = p.weapon ? this.artFor(p, p.weapon.category) : null;
      if (peer.art !== art || peer.category !== p.weapon?.category) { peer.weapon?.dispose(); peer.art = art; peer.category=p.weapon?.category;peer.weapon = art ? this.presentation.createWeapon(art,peer.category) : null; if (peer.weapon) { peer.weapon.mesh.scale.setScalar(.65); this.scene.add(peer.weapon.mesh); } }
      if (peer.weapon) { peer.weapon.mesh.visible=!p.healMs;peer.avatar.root.updateMatrixWorld(true); peer.avatar.joints.handR.getWorldPosition(peer.weapon.mesh.position); peer.weapon.mesh.rotation.y = Math.PI - pose.yaw; }
      if(peer.weapon?.animate)this.presentation.followReloadHand(peer.avatar,peer.weapon,peer.weapon.animate(this.presentation.weaponPose(p)));
    }
    for (const [id, peer] of this.opponents) if (!present.has(id)) { peer.pack?.removeFromParent(); peer.weapon?.dispose(); peer.avatar.dispose(); peer.avatar.root.removeFromParent(); this.opponents.delete(id); }
    const shots = new Set();
    for(const b of r.bullets.slice(0,64)){shots.add(b.id);let mesh=this.bulletMeshes.get(b.id);if(!mesh&&this.presentation.ready){mesh=this.bulletPool.pop()||new THREE.Mesh(this.presentation.bulletGeometry,this.presentation.bulletMaterial);this.scene.add(mesh);this.bulletMeshes.set(b.id,mesh);}if(mesh){const [direction,toward,across,normal,scale]=this.bulletScratch;direction.set(b.vx,b.vy,b.vz).normalize();toward.copy(this.camera.position).sub(normal.set(b.x,b.y,b.z)).normalize();across.crossVectors(toward,direction).normalize();if(across.lengthSq()<.01)across.set(0,1,0);normal.crossVectors(direction,across);mesh.matrixAutoUpdate=false;mesh.matrix.makeBasis(direction,across,normal).scale(scale.set(b.category==='shotgun'?.35:.7,.025,1)).setPosition(b.x,b.y,b.z);mesh.matrixWorldNeedsUpdate=true;}}
    for (const [id, mesh] of this.bulletMeshes) if (!shots.has(id)) { mesh.removeFromParent(); this.bulletMeshes.delete(id);if(this.bulletPool.length<64)this.bulletPool.push(mesh); }
  }
  clearBattleMeshes() { this.remoteTimeline?.reset();this.localCorrection?.reset();this.inputClock=0;this.proneWanted=false;this.crouchWanted=false;this.viewmodel?.reset();this.bodyFade?.dispose();this.bodyFade=null;this.cameraDistance=undefined;this.aimMarker.visible=false;for (const mesh of this.lootMeshes?.values() || []) { mesh.removeFromParent(); } this.lootMeshes?.clear(); for (const peer of this.opponents?.values() || []) { peer.pack?.removeFromParent(); peer.weapon?.dispose(); peer.avatar.dispose(); peer.avatar.root.removeFromParent(); } this.opponents?.clear(); this.localActor?.pack?.removeFromParent();this.localActor=null;this.presentation?.clear();this.clearCombat();this.bulletPool=[]; this.mountedArt = null; this.mountedCategory = null; }
  restart() { if(this.snapshot&&(!this.me?.alive||this.snapshot.phase==='finished'))this.pendingRematch=this.snapshot.id;if(this.snapshot?.lobbyMode==='custom'){void this.openMain();return;}void this.enterQueue(!!this.snapshot?.practice); }
  renderScene(renderer) { applyBattleQuality(this,renderer);renderer.info.reset();const auto=renderer.info.autoReset;renderer.info.autoReset=false;try{this.daylight.render(renderer,this.camera);this.viewmodel.render(renderer);}finally{renderer.info.autoReset=auto;}this.frameStats.sample(performance.now(),this.firstPerson&&!document.hidden&&!this.localMenu&&this.snapshot?.phase==='playing',renderer.info.render); }
  dispose() { this.closeMultiplayerView();this.stopConnectionTimer();this.targetsDisposed=true;this.clearBattleMeshes();disposeBattleTrainingTargetSource(this.targetSource);disposeBattleTrainingTargetSource();this.targetSource=null;this.inputTrace?.dispose();this.clearTutorial();restoreBattleQuality(this);this.viewmodel?.dispose();this.damageOverlay?.dispose();this.bodyFade?.dispose();this.bodyFade=null;this.settingsDialog?.close();this.lookControl?.dispose();document.removeEventListener('mousemove',this.mouseLook);this.daylight?.dispose();super.dispose();this.presentation?.dispose(); }
  leave() { this.closeMultiplayerView();this.stopConnectionTimer();this.clearTutorial();restoreBattleQuality(this);if(this.snapshot&&!this.training)recordBattlePlay(globalThis.localStorage,this.playLogKey,this.snapshot,this.me,{left:true,performance:this.frameStats.view(),graphics:this.controls.graphics});++this.epoch; this.sendStop(); void this.client?.leave().catch(() => {}); this.client = null; this.training = null; this.clearBattleMeshes(); this.pending = []; this.snapshot = null; this.hud = null; this.resultPanel = null; this.localMenu = false;super.leave(); }
}
