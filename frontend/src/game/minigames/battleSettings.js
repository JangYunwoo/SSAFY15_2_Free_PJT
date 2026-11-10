import {battleUiIcon} from './battleUiIcons.js';
import {BATTLE_ACTIONS,BATTLE_HUD_LAYOUTS,BINDABLE_KEYS,normalizeBattleControls,rebindBattleAction,battleKeyLabel} from './battleControls.js';
import {BATTLE_QUALITY,battlePerformanceText} from './battlePerformance.js';
import {loadAimProfile,AIM_PROFILE_KEY} from './battleAimCoach.js';
import {createBattleTrainingSettings} from './battleTrainingOptions.js';

/** Native modal owns focus and makes the game beneath it inert. Escape closes exactly one layer. */
export function openBattleSettings(game,onClose=()=>{},initialSection='screen') {
  game.settingsDialog?.close();
  const fpsKeys=game.fpsFrame&&!game.practiceDispose?{forward:'KeyW',left:'KeyA',back:'KeyS',right:'KeyD',jump:'Space',sprint:'ShiftLeft',crouch:'ControlLeft',prone:'KeyC',pickup:'KeyF',heal:'KeyH',drop:'KeyG',reload:'KeyR'}:null;
  const dialog=document.createElement('dialog');dialog.className='battle-ui battle-ui-panel battle-settings battle-settings-s3';dialog.setAttribute('aria-labelledby','battle-settings-title');
  dialog.innerHTML='<header><span class="battle-ui-note">동글스울 · 나에게 맞는 플레이</span><h2 class="battle-ui-title" id="battle-settings-title">플레이 설정</h2><p class="battle-ui-body">바꾸면 바로 적용돼요. 보기 편한 화면과 조작을 골라 주세요.</p></header><div class="battle-settings-body"><nav class="battle-settings-nav" role="tablist" aria-label="설정 분류" aria-orientation="vertical"></nav><div class="battle-settings-fields"></div></div><footer><p class="battle-settings-message" role="status">설정을 바꾸면 저장 여부를 알려드려요.</p><div class="battle-settings-actions"></div></footer>';
  const fields=dialog.querySelector('.battle-settings-fields'),message=dialog.querySelector('.battle-settings-message');
  message.tabIndex=0;
  const nav=dialog.querySelector('.battle-settings-nav'),sections={},tabs={};let selectedSection=initialSection;
  const selectSection=(id,focus=false)=>{
    if(fpsKeys&&id==='screen')id='controls';
    selectedSection=id;
    for(const key of Object.keys(sections)){const selected=key===id;sections[key].hidden=!selected;tabs[key].setAttribute('aria-selected',String(selected));tabs[key].tabIndex=selected?0:-1;}
    fields.scrollTop=0;if(focus)tabs[id].focus();
  };
  for(const [id,title,description]of [
    ['screen','화면·HUD','경기 정보의 위치와 화면 품질을 골라요.'],
    ['controls','조작·감도','마우스 움직임과 조준 속도를 내 손에 맞춰요.'],
    ['comfort','편의·접근성','흔들림과 효과를 줄이고 필요한 안내를 켜요.'],
    ['keys','키 설정','각 행동에 사용할 키를 골라요. 중복 키는 사용할 수 없어요.'],
  ]){
    const tab=document.createElement('button');tab.type='button';tab.classList.add('battle-ui-button','battle-ui-choice');tab.dataset.uiAction='secondary';tab.textContent=title;tab.id='battle-setting-tab-'+id;tab.setAttribute('role','tab');tab.setAttribute('aria-controls','battle-setting-panel-'+id);tab.onclick=()=>selectSection(id);tabs[id]=tab;nav.append(tab);
    const section=document.createElement('section');section.id='battle-setting-panel-'+id;section.className='battle-settings-section';section.setAttribute('role','tabpanel');section.setAttribute('aria-labelledby',tab.id);
    const heading=document.createElement('h3');heading.classList.add('battle-ui-title');heading.textContent=title;const help=document.createElement('p');help.className='battle-settings-section-help battle-ui-body';help.textContent=description;section.append(heading,help);sections[id]=section;fields.append(section);
  }
  if(fpsKeys){tabs.screen.hidden=true;sections.keys.querySelector('.battle-settings-section-help').textContent='FPS 경기에서 사용하는 고정 키예요.';sections.comfort.querySelector('.battle-settings-section-help').textContent='FPS 모션 재생을 켜거나 끌 수 있어요.';}
  nav.onkeydown=event=>{
    const ids=Object.keys(tabs).filter(id=>!tabs[id].hidden),index=ids.findIndex(id=>tabs[id]===event.target);if(index<0)return;
    const next=event.key==='Home'?0:event.key==='End'?ids.length-1:['ArrowDown','ArrowRight'].includes(event.key)?(index+1)%ids.length:['ArrowUp','ArrowLeft'].includes(event.key)?(index+ids.length-1)%ids.length:-1;
    if(next<0)return;event.preventDefault();selectSection(ids[next],true);
  };
  const media=matchMedia('(max-width: 700px)'),orientation=()=>nav.setAttribute('aria-orientation',media.matches?'horizontal':'vertical');orientation();media.addEventListener('change',orientation);
  const {screen,controls,comfort,keys}=sections;
  const commit=()=>{const saved=game.persistControls();message.textContent=saved?'설정을 저장했어요.':'이번 세션에 적용했어요. 브라우저 저장은 사용할 수 없어요.';};
  const layouts=document.createElement('fieldset');layouts.className='battle-layout-settings';
  const legend=document.createElement('legend');legend.textContent='HUD 배치';
  const layoutHelp=document.createElement('p');layoutHelp.textContent='동글서울 스타일은 그대로, 보기 편한 위치를 골라 주세요. 선택하면 바로 적용됩니다.';
  layouts.append(legend,layoutHelp);
  const selectedLayout=normalizeBattleControls(game.controls).hudLayout;
  for(const {id,name,description} of BATTLE_HUD_LAYOUTS){
    const label=document.createElement('label');label.className='battle-layout-option';
    const input=document.createElement('input');input.type='radio';input.name='battle-hud-layout';input.value=id;input.checked=id===selectedLayout;input.setAttribute('aria-label',name);
    const preview=document.createElement('span');preview.className='battle-layout-preview';preview.dataset.layout=id;preview.setAttribute('aria-hidden','true');
    for(const part of ['map','match','health','weapon','tools']){const marker=document.createElement('i');marker.dataset.part=part;preview.append(marker);}
    const copy=document.createElement('span'),title=document.createElement('strong'),detail=document.createElement('small');title.textContent=name;detail.textContent=description;copy.append(title,detail);
    input.onchange=()=>{if(input.checked){game.controls.hudLayout=id;commit();}};
    label.append(input,preview,copy);layouts.append(label);
  }
  screen.append(layouts);
  const rangeSettings=createBattleTrainingSettings(game,{onChange:()=>{game.hudPaintAt=0;game.paintHud?.();}});if(rangeSettings)comfort.append(rangeSettings);

  let previous=game.aimPreviousControls;if(!previous)try{previous=loadAimProfile(globalThis.localStorage)?.before;}catch{}
  if(previous){const undo=document.createElement('button');undo.type='button';undo.className='btn';undo.textContent='에임 테스트 적용 전 감도로 되돌리기';undo.onclick=()=>{
    Object.assign(game.controls,previous);const saved=game.persistControls();game.aimPreviousControls=null;
    if(saved)try{globalThis.localStorage.removeItem(AIM_PROFILE_KEY);}catch{}
    dialog.close();const next=openBattleSettings(game,onClose,'controls');next.querySelector('.battle-settings-message').textContent=saved?'이전 감도로 되돌리고 저장했어요.':'이전 감도를 이번 세션에 적용했어요. 저장은 사용할 수 없어요.';
  };controls.append(undo);}
  const sensitivityRows=[];
  const modeRow=document.createElement('label');modeRow.className='battle-setting-row';modeRow.textContent='감도 기준';
  const mode=document.createElement('select');mode.setAttribute('aria-label','감도 기준');
  for(const [value,title]of [['relative','기존 감도 배율'],['cm360','이동 거리로 맞추기 · cm/360']]){const option=document.createElement('option');option.value=value;option.textContent=title;mode.append(option);}
  mode.value=game.controls.sensitivityMode;
  const updateMode=()=>{for(const [row,physical]of sensitivityRows)row.hidden=(mode.value==='cm360')!==physical;};
  mode.onchange=()=>{game.controls.sensitivityMode=mode.value;updateMode();commit();};modeRow.append(mode);controls.append(modeRow);
  const aimModeRow=document.createElement('label');aimModeRow.className='battle-setting-row';aimModeRow.textContent='확대 조준 방식';
  const aimMode=document.createElement('select');aimMode.setAttribute('aria-label','확대 조준 방식');
  for(const [value,title]of [['toggle','한 번 눌러 켜기·끄기'],['hold','누르는 동안만 확대']]){const option=document.createElement('option');option.value=value;option.textContent=title;aimMode.append(option);}
  aimMode.value=game.controls.aimMode;aimMode.onchange=()=>{game.controls.aimMode=aimMode.value;game.setScoped?.(false);commit();};aimModeRow.append(aimMode);controls.append(aimModeRow);
  for(const [key,title,min,max,step]of [['dpiDeclared','마우스 DPI · 직접 입력',100,32000,1],['targetCm360','한 바퀴 회전 거리 · cm',5,200,'any'],['calibrationScale','실측 보정 배율',.1,10,'any']]){
    const label=document.createElement('label');label.className='battle-setting-row';label.textContent=title;
    const input=document.createElement('input');input.type='number';input.min=min;input.max=max;input.step=step;input.value=game.controls[key];input.setAttribute('aria-label',title);
    input.oninput=()=>{const value=input.valueAsNumber;if(Number.isFinite(value)&&value>=min&&value<=max){game.controls[key]=value;commit();}};
    input.onchange=()=>{input.value=game.controls[key];};label.append(input);controls.append(label);sensitivityRows.push([label,true]);
  }
  const calibrationHelp=document.createElement('small');calibrationHelp.textContent='DPI는 마우스 설정에서 확인해 입력하세요. 한 바퀴 이동을 5회 재고, 보정 배율에 실측 거리 ÷ 목표 거리를 곱해 다시 확인하세요. 브라우저와 장치를 바꾸면 다시 교정하세요.';controls.append(calibrationHelp);sensitivityRows.push([calibrationHelp,true]);
  const qualityLabel=document.createElement('label');qualityLabel.className='battle-setting-row';qualityLabel.textContent='그래픽 최대 품질';const quality=document.createElement('select');quality.setAttribute('aria-label','그래픽 품질');for(const [id,p]of Object.entries(BATTLE_QUALITY)){const option=document.createElement('option');option.value=id;option.textContent=p.name+(id==='low'?' · 그림자 끄기':id==='balanced'?' · 낮은 해상도 그림자':' · 상세 그림자');quality.append(option);}quality.value=game.controls.graphics;quality.onchange=()=>{game.controls.graphics=quality.value;commit();const perf=fields.querySelector('.battle-perf-note');if(perf)perf.textContent='품질 변경 후 측정을 새로 시작합니다. 메뉴를 닫고 플레이해 주세요.';};qualityLabel.append(quality);screen.append(qualityLabel);
  const adaptiveLabel=document.createElement('label');adaptiveLabel.className='battle-setting-check';const adaptiveInput=document.createElement('input');adaptiveInput.type='checkbox';adaptiveInput.checked=game.controls.adaptiveGraphics===true;
  adaptiveInput.onchange=()=>{game.controls.adaptiveGraphics=adaptiveInput.checked;commit();};adaptiveLabel.append(adaptiveInput,document.createTextNode('화질 자동 조절 · 프레임 우선'));screen.append(adaptiveLabel);
  const adaptiveHelp=document.createElement('small');adaptiveHelp.textContent='자동 조절을 켜면 선택한 품질을 상한으로 해상도·그림자·환경 밀도·효과 수를 조절해요. 끄면 선택한 품질로 고정해요.';screen.append(adaptiveHelp);if(game.frameStats){const perf=document.createElement('p');perf.className='battle-perf-note';perf.textContent=battlePerformanceText(game.frameStats);screen.append(perf);}
  for(const [key,title,min,max,step,help] of [
    ['sensitivity','마우스 감도',.2,2,.001,'낮출수록 같은 마우스 이동으로 천천히 회전해요. 에임 테스트의 세밀한 추천값도 그대로 표시해요.'],
    ['ads','확대 조준 감도 배율',.2,1.2,.05,'일반 감도에 곱해집니다. Q / 우클릭 확대 조준에 적용돼요.'],
    ['crosshair','조준점 크기',1,2,.1,'중앙 조준점의 크기만 조절해요. 탄의 성능은 같아요.'],
    ['weaponSway','총·팔 흔들림',0,1,.1,'0으로 설정하면 장식적인 흔들림을 끕니다. 조준 성능은 같아요.'],
    ['cameraShake','피격 시 화면 흔들림',0,1,.1,'0에서도 피해량과 공격받은 방향은 표시해요.'],
    ['damageMask','피격 시 가장자리 효과',0,1,.1,'화면 가장자리 색 효과의 강도입니다. 0이면 끕니다.'],
  ]) {
    if(fpsKeys&&!['sensitivity','ads'].includes(key))continue;
    const label=document.createElement('label');label.className='battle-setting-row';
    const titleNode=document.createElement('span');titleNode.textContent=title;const output=document.createElement('output');
    const input=document.createElement('input');input.type='range';input.min=min;input.max=max;input.step=step;input.value=game.controls[key];input.setAttribute('aria-label',title);
    const detail=document.createElement('small');detail.textContent=help;
    const update=()=>{output.textContent=Number(input.value).toFixed(key==='sensitivity'?3:2)+'×';};update();
    input.oninput=()=>{game.controls[key]=Number(input.value);update();commit();};label.append(titleNode,output,input,detail);(key==='crosshair'?screen:['sensitivity','ads'].includes(key)?controls:comfort).append(label);if(key==='sensitivity')sensitivityRows.push([label,false]);
  }
  updateMode();
  for(const [key,title] of [['invertY','마우스 Y축 반전'],['rawInput','마우스 가속 없는 입력 요청'],['motionEnabled','모션 재생'],['audioCaptions','방향 소리 자막'],['autoAmmo','소지한 총의 탄약 자동 줍기'],['sprintToggle','달리기를 누를 때마다 켜기·끄기']]) {
    if(fpsKeys&&!['invertY','rawInput','motionEnabled'].includes(key))continue;
    const label=document.createElement('label');label.className='battle-setting-check';const input=document.createElement('input');input.type='checkbox';input.checked=game.controls[key];
    input.onchange=()=>{game.controls[key]=input.checked;commit();};label.append(input,document.createTextNode(title));(['invertY','rawInput'].includes(key)?controls:comfort).append(label);
  }
  const note=document.createElement('small');note.textContent='가속 없는 입력을 지원하지 않으면 일반 마우스 입력으로 연결합니다.';controls.append(note);
  const keyGrid=document.createElement('div');keyGrid.className='battle-key-grid';keys.append(keyGrid);
  const keyHelp=document.createElement('p');keyHelp.textContent='1 / 2 무기 교체 · Esc 메뉴 · 마우스 왼쪽 발사 · 오른쪽 조준은 선택한 확대 조준 방식 적용';keys.append(keyHelp);
  if(fpsKeys)keyHelp.textContent='FPS 경기 키는 고정되어 있어요. 1 / 2 총기 · 3 근접 · 4 베리어 · Esc 메뉴 · 마우스 왼쪽 발사 · 오른쪽 조준';
  for(const [id,[title]] of Object.entries(BATTLE_ACTIONS)) {
    if(fpsKeys&&!fpsKeys[id])continue;
    const label=document.createElement('label');label.textContent=title;const select=document.createElement('select');select.setAttribute('aria-label',title+' 키');
    for(const key of BINDABLE_KEYS.filter(k=>!['Digit1','Digit2'].includes(k))){const option=document.createElement('option');option.value=key;option.textContent=battleKeyLabel(key);select.append(option);}
    select.value=fpsKeys?.[id]||game.controls.bindings[id];select.disabled=!!fpsKeys;select.onchange=()=>{const error=rebindBattleAction(game.controls,id,select.value);if(error){message.textContent=error;select.value=game.controls.bindings[id];}else commit();};
    label.append(select);keyGrid.append(label);
  }
  const reset=document.createElement('button');reset.type='button';reset.className='btn';reset.textContent='조작·화면 기본값';reset.onclick=()=>{game.controls=normalizeBattleControls();const saved=game.persistControls();dialog.close();const next=openBattleSettings(game,onClose,selectedSection);next.querySelector('.battle-settings-message').textContent=saved?'기본값으로 되돌리고 저장했어요.':'이번 세션을 기본값으로 되돌렸어요. 브라우저 저장은 사용할 수 없어요.';};
  const close=document.createElement('button');close.type='button';close.className='btn battle-primary';close.textContent='완료 · 돌아가기';close.onclick=()=>dialog.close();
  dialog.querySelector('.battle-settings-actions').append(reset,close);close.prepend(battleUiIcon('check'));reset.prepend(battleUiIcon('retry'));
  if(game.runUxAudit){const audit=document.createElement('button');audit.type='button';audit.className='btn';audit.textContent='이 화면 UX 점검';audit.onclick=()=>game.runUxAudit();dialog.querySelector('.battle-settings-actions').append(audit);}
  for(const control of dialog.querySelectorAll('button')){control.classList.add('battle-ui-button');if(!control.dataset.uiAction)control.dataset.uiAction=control===close?'primary':'secondary';}
  dialog.onkeydown=event=>{
    event.stopPropagation();if(event.key!=='Tab')return;
    const focusable=[...dialog.querySelectorAll('button,input,select,textarea,summary,a[href],[tabindex]')].filter(el=>!el.disabled&&el.tabIndex>=0&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden');
    const first=focusable[0],last=focusable.at(-1),active=document.activeElement;
    if(!first){event.preventDefault();return;}
    if(event.shiftKey?(active===first||!dialog.contains(active)):(active===last||!dialog.contains(active))){event.preventDefault();(event.shiftKey?last:first).focus();}
  };dialog.oncancel=event=>{event.preventDefault();dialog.close();};
  dialog.onclose=()=>{media.removeEventListener('change',orientation);dialog.remove();if(game.settingsDialog===dialog)game.settingsDialog=null;onClose();};
  selectSection(sections[initialSection]?initialSection:'screen');
  document.body.append(dialog);game.settingsDialog=dialog;dialog.showModal();(selectedSection==='screen'?layouts.querySelector('input:checked'):tabs[selectedSection]).focus();
  return dialog;
}
