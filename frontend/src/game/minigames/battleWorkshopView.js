import {BATTLE_RULES as RULES} from './battleModel.js';
import {PLAYER_RULES} from './battleLocomotion.js';
import {gunArtCanvas} from './battleResults.js';
import {openBattleSettings} from './battleSettings.js';

const el=(tag,text,className)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;if(className)node.className=className;return node;};
const button=(label,run,key,primary=false)=>{const node=el('button',label,'btn'+(primary?' battle-workshop-primary':''));node.type='button';node.onclick=run;if(key)node.dataset.workshopFocus=key;return node;};
const ready=game=>!game.workshopLoading&&game.presentation.ready;
const category=game=>RULES.categories[game.workshopCategory]?game.workshopCategory:'pistol';
const exitIsland=()=>{const quit=document.getElementById('quitMini');if(quit)quit.click();else location.href='/';};
const launch=(game,label,run,key,primary=false)=>{const node=button(label,run,key,primary);node.disabled=!ready(game);return node;};

function header(game,panel){
  const node=el('header',null,'battle-workbench-header'),copy=el('div');
  if(game.workshopTab!=='practice'){
    copy.append(el('span','동글스울 레인저 · 그림 총 배틀로얄','battle-multi-eyebrow'),el('h2','내 그림 총 작업실'));
    const utilities=el('nav',null,'battle-craft-utilities');utilities.setAttribute('aria-label','작업실 설정과 나가기');
    utilities.append(button('설정',()=>openBattleSettings(game),'nav-settings'),button('동글스울으로',exitIsland,'nav-exit'));node.append(copy,utilities);
    const nav=el('nav',null,'battle-craft-navigation');nav.setAttribute('aria-label','게임 화면');
    nav.append(launch(game,'플레이',()=>game.openMultiplayer(),'nav-match'));
    for(const [tab,label]of [['craft','총 제작'],['practice','연습']]){const entry=button(label,()=>game.paintWorkshop(tab),'nav-'+tab);if(game.workshopTab===tab)entry.setAttribute('aria-current','page');nav.append(entry);}
    nav.append(button('경기 기록',()=>game.showHistory(),'nav-history'));panel.append(node,nav);return;
  }
  copy.append(el('span','동글스울 · 함께 노는 경기장','battle-multi-eyebrow'),el('h2',game.workshopTab==='practice'?'연습하기':'그림 총 작업실'));
  const nav=el('nav');nav.setAttribute('aria-label','작업실 화면 이동');
  nav.append(launch(game,'대전으로',()=>game.openMultiplayer(),'nav-match'));
  for(const [tab,label]of [['craft','총 제작'],['practice','연습']]){
    const entry=button(label,()=>game.paintWorkshop(tab),'nav-'+tab);if(game.workshopTab===tab)entry.setAttribute('aria-current','page');nav.append(entry);
  }
  nav.append(button('기록',()=>game.showHistory(),'nav-history'),button('설정',()=>openBattleSettings(game),'nav-settings'),button('동글스울로',exitIsland,'nav-exit'));
  node.append(copy,nav);panel.append(node);
}

function craft(game,panel){
  const layout=el('div',null,'battle-craft-comparison'),types=el('section',null,'battle-craft-types');types.append(el('h3','나에게 맞는 총 고르기'));
  const tabs=el('div',null,'battle-craft-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','총 카테고리');tabs.setAttribute('aria-orientation','vertical');
  const content=el('div',null,'battle-craft-panels'),entries=[];
  const select=(id,focus=false)=>{
    game.workshopCategory=id;
    for(const entry of entries){const selected=entry.id===id;entry.tab.setAttribute('aria-selected',String(selected));entry.tab.tabIndex=selected?0:-1;entry.card.hidden=!selected;}
    if(focus)entries.find(entry=>entry.id===id).tab.focus();
  };
  for(const [id,c]of Object.entries(RULES.categories)){
    const tab=button(null,()=>select(id),'category-'+id);tab.id='battle-craft-tab-'+id;tab.setAttribute('role','tab');tab.setAttribute('aria-label',c.name);tab.setAttribute('aria-controls','battle-craft-panel-'+id);
    const pellets=c.pellets>1?' × '+c.pellets:'',copy=el('span',null,'battle-craft-type-copy'),numbers=el('span',null,'battle-craft-type-numbers');
    copy.append(el('strong',c.name),el('small',`헤드 ${c.damage}${pellets} · 바디 ${c.damage*.5}${pellets}`));numbers.append(el('span',c.magazine+'발'),el('small','장전 '+c.reload+'초'));tab.append(copy,numbers);tabs.append(tab);
    const card=el('article',null,'battle-class-card battle-craft-card');card.id='battle-craft-panel-'+id;card.setAttribute('role','tabpanel');card.setAttribute('aria-labelledby',tab.id);
    const validArt=art=>Array.isArray(art?.pixels)&&art.pixels.length===64*40*4,saved=validArt(game.bank[id]?.art),art=saved?game.bank[id].art:game.presentation.world?.arts?.[id];
    const heading=el('header',null,'battle-craft-preview-heading');heading.append(el('h3',c.name+' 미리보기'),el('p',saved?'저장한 내 그림':'저장 전 예시 그림'));
    const paper=el('figure',null,'battle-art-preview');
    if(validArt(art)){const canvas=gunArtCanvas(art,id);canvas.className='battle-art-preview-canvas';canvas.setAttribute('aria-label',c.name+' '+(saved?'저장한':'예시')+' 그림 미리보기');paper.append(canvas);}
    else{const image=el('img');image.src='/battle-assets/ui/category_'+id+'_128.png';image.alt=c.name+' 예시 외형';image.width=256;image.height=160;paper.append(image);}
    const status=el('figcaption',saved?'✓ 내 그림 저장됨':'예시 그림','battle-art-status');status.dataset.saved=String(saved);paper.append(status);
    const details=el('div',null,'battle-craft-details'),actions=el('div',null,'battle-craft-actions');
    actions.append(launch(game,'그림 편집',()=>{game.workshopCategory=id;game.editCategory(id);},'edit-'+id,true),launch(game,'사격 연습',()=>game.startTraining(id),'range-'+id));
    details.append(actions,launch(game,'기본 '+c.name+' 체험',()=>game.startTraining(id,{defaultArt:true}),'default-'+id));
    if(saved){
      const more=el('details',null,'battle-craft-legacy');more.append(el('summary','이전 생존 모드에도 사용'));
      more.append(button('이 그림을 기존 생존 모드에 사용',()=>game.useLegacyBattleArt(id),'legacy-'+id));details.append(more);
    }
    card.append(heading,paper,details);content.append(card);entries.push({id,tab,card});
  }
  tabs.onkeydown=event=>{
    const at=entries.findIndex(entry=>entry.tab===event.target);if(at<0)return;
    const next=event.key==='Home'?0:event.key==='End'?entries.length-1:['ArrowRight','ArrowDown'].includes(event.key)?(at+1)%entries.length:['ArrowLeft','ArrowUp'].includes(event.key)?(at+entries.length-1)%entries.length:-1;
    if(next<0)return;event.preventDefault();event.stopPropagation();select(entries[next].id,true);
  };
  select(category(game));types.append(tabs);layout.append(types,content);
  const footer=el('footer',null,'battle-craft-footer');footer.append(el('p','그림은 외형만 바뀌어요. 성능은 총 종류별로 같고, 경기는 빈손으로 시작해요.'),launch(game,'대전으로 돌아가기',()=>game.openMultiplayer(),'craft-back'));
  panel.append(layout,footer);
}

function activity(title,description,iconName,className=''){
  const card=el('section',null,'battle-practice-card '+className),heading=el('header'),icon=el('img');icon.src='/battle-assets/ui/'+iconName+'_128.png';icon.alt='';icon.width=icon.height=64;
  const copy=el('div');copy.append(el('h3',title),el('p',description));heading.append(icon,copy);card.append(heading);return card;
}

function practice(game,panel){
  const grid=el('div',null,'battle-practice-grid');
  const tutorial=activity('튜토리얼','시간 제한 없이, 10단계로 기본 조작을 익혀요.','item_heal','battle-tutorial-launch');
  tutorial.append(launch(game,game.tutorialProgress.status==='done'?'튜토리얼 다시 보기':'처음이라면 · 튜토리얼',()=>game.showTutorialIntro(),'tutorial',true));
  const shooting=activity('사격 연습','총을 고르고 저장한 그림으로 조준과 장전을 연습해요.','category_rifle');
  const choiceLabel=el('label','연습할 총'),choice=el('select');choice.setAttribute('aria-label','연습할 총');choice.dataset.workshopFocus='shooting-category';
  for(const [id,c]of Object.entries(RULES.categories)){const option=el('option',c.name);option.value=id;choice.append(option);}choice.value=category(game);choice.onchange=()=>{game.workshopCategory=choice.value;};choiceLabel.append(choice);shooting.append(choiceLabel,launch(game,'내 그림으로 사격 연습',()=>game.startTraining(category(game)),'shooting',true));
  const mobility=activity('이동·파밍 연습','이동하고 아이템을 주우며 경기장에 익숙해져요.','item_ammo_rifle');mobility.append(launch(game,'이동·파밍 연습 시작',()=>game.startTraining('pistol',{defaultArt:true,mobility:true}),'mobility',true));
  const bots=activity('BOT 연습 경기','나 1명 + 봇 7명 · 최대 8분 · 빈손 출발','bot_patch','battle-solo');bots.setAttribute('aria-label','혼자 한 판 테스트');
  const difficultyLabel=el('label','봇 난이도'),difficulty=el('select');difficulty.setAttribute('aria-label','봇 난이도');difficulty.dataset.workshopFocus='difficulty';
  for(const [id,value]of Object.entries(PLAYER_RULES.difficulty)){const option=el('option',value.name);option.value=id;difficulty.append(option);}difficulty.value=game.practiceDifficulty;
  difficulty.onchange=()=>{game.practiceDifficulty=difficulty.value;try{localStorage.setItem('seoul-island-battle-difficulty-v1',difficulty.value);}catch{}};difficultyLabel.append(difficulty);bots.append(difficultyLabel,launch(game,game.workshopLoading?'작품 불러오는 중…':'봇 7명과 한 판 시작',()=>game.enterQueue(true),'bots',true));
  grid.append(tutorial,shooting,mobility,bots);
  const coach=el('section',null,'battle-practice-coach');coach.append(el('h3','내 감도 찾기'),el('p','직접 조준하며 나에게 편한 감도를 찾아요.'),launch(game,'내 감도 찾기 · 에임 테스트',()=>game.showAimCoachIntro(),'aim'));
  panel.append(el('p','연습은 대전 기록과 보상에 반영되지 않아요.','battle-workbench-note battle-workbench-intro'),grid,coach);
}

export function paintBattleWorkshop(game){
  const host=document.getElementById('miniOverlay'),previous=host.querySelector('.battle-workbench'),active=previous?.contains(document.activeElement)?document.activeElement.dataset.workshopFocus:null;
  const panel=el('section',null,'panel battle-workshop battle-workbench');panel.setAttribute('aria-label',game.workshopTab==='practice'?'배틀로얄 연습 선택':'배틀로얄 작업실');panel.dataset.workshopTab=game.workshopTab;
  header(game,panel);if(game.workshopTab==='practice')practice(game,panel);else craft(game,panel);
  const more=el('details',null,'battle-workbench-more');more.append(el('summary','기록·안내 더 보기'),button('플레이 리포트 · 이 브라우저',()=>game.showPlayReport(),'report'),button('첫 경기 안내 다시 보기',()=>game.enableBattleGuide(),'guide'),button('플레이 테스트 기록',()=>{location.href='/battle-study.html';},'study'));panel.append(more);
  if(game.workshopLoading){const loading=el('p',game.assetProgress||'작품을 불러오고 있어요.','battle-asset-loading');loading.dataset.battleLoading='';loading.setAttribute('role','status');panel.append(loading);}
  if(game.error){const error=el('p',game.error,'battle-error');error.setAttribute('role','alert');panel.append(error);}
  host.replaceChildren(panel);
  if(!document.querySelector('dialog[open]')){
    const target=active?panel.querySelector('[data-workshop-focus="'+active+'"]'):panel.querySelector(game.workshopTab==='practice'?'[data-workshop-focus="tutorial"]':'[role="tab"][aria-selected="true"]');
    target?.focus({preventScroll:true});
  }
}
