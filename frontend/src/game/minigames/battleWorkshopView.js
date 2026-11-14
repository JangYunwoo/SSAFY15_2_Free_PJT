import {battleUiIcon} from './battleUiIcons.js';
import {practiceMapPicker} from './battleFpsMaps.js';
import {PLAYER_RULES} from './battleLocomotion.js';
import {openBattleSettings} from './battleSettings.js';
import {battleMenuNavigation,leaveBattleToWorld} from './battleMenuNavigation.js';

const el=(tag,text,className)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;if(className)node.className=className;return node;};
const button=(label,run,key,primary=false)=>{const node=el('button',label,'btn'+(primary?' battle-workshop-primary':''));node.type='button';node.onclick=run;node.classList.add('battle-ui-button');if(key?.startsWith('nav-'))node.classList.add('battle-ui-choice');node.dataset.uiAction=primary?'primary':'secondary';if(key)node.dataset.workshopFocus=key;const icon=({'nav-settings':'settings','nav-exit':'exit','nav-match':'play','nav-practice':'practice','nav-history':'history',tutorial:'guide',shooting:'practice',mobility:'mobility',bots:'bot',aim:'aim',guide:'guide',report:'history',study:'history'})[key];if(icon)node.prepend(battleUiIcon(icon));return node;};
const ready=game=>!game.workshopLoading&&game.presentation.ready;
const launch=(game,label,run,key,primary=false)=>{const node=button(label,run,key,primary);node.disabled=!ready(game);return node;};

export function battleWorkbenchHeader(game,panel,title='연습하기',current='practice'){
  const node=el('header',null,'battle-workbench-header'),copy=el('div');
  copy.append(el('span','동글스울 레인저 · FPS 배틀로얄','battle-multi-eyebrow battle-ui-note'),el('h2',title,'battle-ui-title'));
  const utilities=el('nav',null,'battle-craft-utilities');utilities.setAttribute('aria-label','게임 설정과 나가기');
  utilities.append(button('설정',()=>openBattleSettings(game),'nav-settings'),button('동글스울으로',()=>leaveBattleToWorld(game),'nav-exit'));
  node.append(copy,utilities);panel.append(node,battleMenuNavigation(game,current));
}

function activity(title,description,iconName,className=''){
  const card=el('section',null,'battle-ui-panel battle-practice-card '+className),heading=el('header'),icon=battleUiIcon(iconName);
  const copy=el('div');copy.append(el('h3',title),el('p',description));heading.append(icon,copy);card.append(heading);return card;
}

function practice(game,panel){
  const grid=el('div',null,'battle-practice-grid');
  const aim=activity('에임 테스트','표적 18개로 현재 감도와 이웃한 감도를 비교해요. 결과를 보고 직접 적용할 수 있어요.','aim');
  aim.append(launch(game,'에임 테스트 시작',()=>game.showAimCoachIntro(),'aim',true));
  const bots=activity('친구와 연습 경기','나 1명 + 친구 7명 · 최대 8분 · 엄폐벽 키트로 시작','bot','battle-solo');bots.setAttribute('aria-label','혼자 한 판 테스트');
  const difficultyLabel=el('label','경기 난이도'),difficulty=el('select');difficulty.setAttribute('aria-label','경기 난이도');difficulty.dataset.workshopFocus='difficulty';
  for(const [id,value]of Object.entries(PLAYER_RULES.difficulty)){const option=el('option',value.name);option.value=id;difficulty.append(option);}difficulty.value=game.practiceDifficulty;
  difficulty.onchange=()=>{game.practiceDifficulty=difficulty.value;try{localStorage.setItem('seoul-island-battle-difficulty-v1',difficulty.value);}catch{}};difficultyLabel.append(difficulty);bots.append(practiceMapPicker(game),difficultyLabel,launch(game,game.workshopLoading?'경기 준비 중…':'친구 7명과 한 판 시작',()=>game.enterQueue(true),'bots',true));
  grid.append(aim,bots);
  panel.append(el('p','자유 연습은 대전 기록과 보상에 반영되지 않아요.','battle-workbench-note battle-workbench-intro'),grid);
}

export function paintBattleWorkshop(game){
  const host=document.getElementById('miniOverlay'),previous=host.querySelector('.battle-workbench'),active=previous?.contains(document.activeElement)?document.activeElement.dataset.workshopFocus:null;
  const panel=el('section',null,'battle-ui battle-ui-panel panel battle-workshop battle-workbench');panel.setAttribute('aria-label','배틀로얄 연습 선택');panel.dataset.workshopTab='practice';
  battleWorkbenchHeader(game,panel);const content=el('div',null,'battle-workbench-content');panel.append(content);practice(game,content);
  if(game.workshopLoading){const loading=el('p',game.assetProgress||'경기를 준비하고 있어요.','battle-asset-loading');loading.dataset.battleLoading='';loading.setAttribute('role','status');content.append(loading);}
  if(game.error){const error=el('p',game.error,'battle-error');error.setAttribute('role','alert');content.append(error);}
  host.replaceChildren(panel);
  if(!document.querySelector('dialog[open]')){
    const target=active?panel.querySelector('[data-workshop-focus="'+active+'"]'):panel.querySelector('[data-workshop-focus="aim"]');
    target?.focus({preventScroll:true});
  }
}
