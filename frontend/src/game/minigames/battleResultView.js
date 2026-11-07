import {battleUiIcon} from './battleUiIcons.js';
import {battleCategory} from './battleModel.js';
import {battleAdminEnded,battleRoundPresentation,battleWinnerPresentation,resultLoadout,gunArtCanvas,nextBattleTip} from './battleResults.js';
import {damageRecapText} from './battleExperience.js';
import {battleMetricLines} from './battlePlayLog.js';
import {survivalClock} from './survivalView.js';
import {battleMenuNavigation} from './battleMenuNavigation.js';

const node=(tag,text,className)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;if(className)el.className=className;return el;};
const button=(text,run,primary=false)=>{const el=node('button',text,'btn'+(primary?' battle-round-primary':''));el.type='button';el.onclick=run;el.classList.add('battle-ui-button');el.dataset.uiAction=primary?'primary':'secondary';return el;};
const amount=value=>Number.isFinite(value)?Math.round(value).toLocaleString('ko-KR'):'—';
const clock=value=>Number.isFinite(value)?survivalClock(value):'—';
const stats=entries=>{const dl=node('dl',null,'battle-round-stats');for(const [title,value]of entries){const item=node('div');item.append(node('dt',title),node('dd',value));dl.append(item);}return dl;};

export function updateBattleResultStatus(panel,room,me){
  const status=panel.querySelector('[data-result-state]');if(!status)return;
  const round=battleRoundPresentation(room,me);status.textContent=round.status;
  // 운영자 강제 종료: "운영자가 경기를 종료했어요 · 이번 경기는 기록 · 경험치가 없어요" (battleRoundPresentation 이 문구를 정함)
  status.dataset.resultStatus=battleAdminEnded(room)?'aborted':room.practice?'practice':!round.finished?'spectate':room.resultSaved?'saved':'saving';
}

/** R-3: only the current round's loadout can supply a picture or a category action. */
export function createBattleResultPanel(game){
  const room=game.snapshot,me=game.me,round=battleRoundPresentation(room,me),t=room.telemetry;
  const panel=node('section',null,'battle-ui battle-ui-panel panel battle-result battle-result-r3');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label','경기 결과');
  const header=node('header',null,'battle-round-header'),copy=node('div'),heading=node('h2','경기 결과','battle-ui-title');heading.tabIndex=-1;
  copy.append(node('span',room.practice?'동글스울 · BOT 연습 경기':'동글스울 · 함께 노는 경기장','battle-round-eyebrow battle-ui-note'),heading);
  const status=node('p',null,'battle-round-status');status.dataset.resultState='';status.setAttribute('role','status');status.tabIndex=0;header.append(copy,status);panel.append(header);
  const body=node('div',null,'battle-round-content'),hero=node('div',null,'battle-result-hero'),gallery=node('section',null,'battle-result-gallery');gallery.setAttribute('aria-label','이번 판 내 총');
  const guns=resultLoadout(t);let selected=0;
  if(guns.length){
    const paper=node('figure',null,'battle-round-art-paper battle-ui-panel'),art=node('div'),caption=node('figcaption');paper.append(art,caption);
    const renderArt=()=>{const gun=guns[selected];art.replaceChildren(gunArtCanvas(game.artFor(me,gun.category),gun.category));caption.textContent=battleCategory(gun.category).name;};
    if(guns.length>1){
      const tabs=node('div',null,'battle-round-gun-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','이번 판 총 선택');
      art.id='battle-round-gun-preview';art.setAttribute('role','tabpanel');
      const select=(index,focus=false)=>{selected=index;[...tabs.children].forEach((tab,i)=>{tab.setAttribute('aria-selected',String(i===index));tab.tabIndex=i===index?0:-1;});art.setAttribute('aria-labelledby',tabs.children[index].id);renderArt();if(focus)tabs.children[index].focus();};
      guns.forEach((gun,index)=>{const tab=button((index+1)+'. '+battleCategory(gun.category).name,()=>select(index));tab.classList.add('battle-ui-choice');tab.id='battle-round-gun-'+index;tab.setAttribute('role','tab');tab.setAttribute('aria-controls',art.id);tabs.append(tab);});
      tabs.onkeydown=event=>{const index=[...tabs.children].indexOf(event.target);if(index<0)return;const next=event.key==='Home'?0:event.key==='End'?guns.length-1:event.key==='ArrowRight'?(index+1)%guns.length:event.key==='ArrowLeft'?(index+guns.length-1)%guns.length:-1;if(next<0)return;event.preventDefault();select(next,true);};
      select(0);gallery.append(tabs);
    }else renderArt();
    const actions=node('div',null,'battle-round-art-actions');
    actions.append(button('이 총 사격 연습',()=>game.startFpsPractice(guns[selected].category)));
    gallery.append(paper,actions);
  }else{
    const empty=node('div',null,'battle-round-art-empty battle-ui-panel');empty.append(node('h3','이번 판, 내 총'),node('p','이번 판에 사용한 총이 없어요.'));gallery.append(empty);
  }
  const summary=node('section',null,'battle-result-summary'),badge=node('span',round.standing,'battle-round-standing'),winner=battleWinnerPresentation(room),outcome=node('div',null,'battle-round-outcome');badge.setAttribute('aria-hidden','true');
  if(winner)outcome.append(node('p',winner.title,'battle-round-winner'),node('p',winner.names.join(' · '),'battle-round-winner-names'));outcome.append(node('h3',round.outcome));summary.append(badge,outcome,stats([['처치',amount(me.kills)],['피해',amount(me.damage)],['생존 시간',clock(t?.at??me.survived)]]),node('p','다음 판도 엄폐벽 키트를 들고 시작해요.','battle-round-start-rule'));
  hero.append(summary,gallery);body.append(hero);
  if(room.recap){const recap=damageRecapText(room.recap),details=node('details',null,'battle-recap');details.append(node('summary',recap.reason+' · 최근 피격'));const list=node('ol');for(const row of recap.rows)list.append(node('li',row));details.append(recap.rows.length?list:node('p','기록된 최근 피해가 없어요.'));body.append(details);}
  if(t){
    const details=node('details',null,'battle-recap');details.append(node('summary','이번 판 플레이 지표'));for(const line of battleMetricLines(t))details.append(node('p',line));
    for(const c of t.categories||[])details.append(node('p',battleCategory(c.category).name+' · 발사 '+amount(c.shots)+' / 피해 '+amount(c.damage)+' / 처치 '+amount(c.kills)));
    body.append(details);
  }
  body.append(node('p',nextBattleTip(t),'battle-next-tip'));panel.append(body);
  const footer=node('footer',null,'battle-round-footer');
  const replay=button(room.practice?'봇과 다시 한 판':room.lobbyMode==='custom'?'멀티플레이에서 다음 판':'바로 다음 판',()=>{game.localMenu=false;game.restart();},true);
  replay.prepend(battleUiIcon('retry'));if(round.canSpectate)footer.append(button('관전 계속',()=>{panel.remove();game.resultPanel=null;game.localMenu=false;document.getElementById('view')?.focus();},true));
  footer.append(replay,button('연습 선택으로',()=>game.openWorkshop()));panel.append(footer);updateBattleResultStatus(panel,room,me);
  panel.onkeydown=event=>{
    event.stopPropagation();if(event.key!=='Tab')return;
    const focusable=[...panel.querySelectorAll('button,summary,[tabindex]')].filter(el=>el.tabIndex>=0&&!el.disabled&&el.getClientRects().length),index=focusable.indexOf(document.activeElement);
    if(event.shiftKey&&index<=0){event.preventDefault();focusable.at(-1)?.focus();}else if(!event.shiftKey&&index===focusable.length-1){event.preventDefault();focusable[0]?.focus();}
  };
  return panel;
}

/** R-1: history only renders fields from confirmed server results, never current-round artwork. */
export function createBattleHistoryPanel(game){
  const panel=node('section',null,'battle-ui battle-ui-panel panel battle-workshop battle-history-r1');panel.setAttribute('aria-label','최근 경기 기록');
  const header=node('header',null,'battle-round-header'),copy=node('div'),heading=node('h2','최근 경기 기록','battle-ui-title');heading.tabIndex=-1;
  copy.append(node('span','동글스울 · 나의 지난 경기','battle-round-eyebrow battle-ui-note'),heading,node('p','서버에 확정된 최근 20판 · BOT 연습은 포함하지 않아요.'));header.append(copy);
  const body=node('div',null,'battle-round-content');body.setAttribute('aria-busy','true');body.append(node('p','경기 기록을 불러오고 있어요.','battle-history-notice battle-ui-panel'));body.firstChild.setAttribute('role','status');
  const footer=node('footer',null,'battle-round-footer');footer.append(button('대전으로',()=>game.openMultiplayer(),true),button('연습 선택으로',()=>game.paintWorkshop()));panel.append(header,battleMenuNavigation(game,'history'),body,footer);return panel;
}

export function updateBattleHistory(panel,{items=[],error,onRetry}){
  const body=panel.querySelector('.battle-round-content');body.setAttribute('aria-busy','false');body.replaceChildren();
  if(error){const message=node('p',error,'battle-history-notice battle-ui-panel');message.setAttribute('role','alert');body.append(message,button('기록 다시 불러오기',onRetry,true));return;}
  if(!items.length){const empty=node('div',null,'battle-history-empty battle-ui-panel');empty.append(node('h3','아직 확정된 경기 기록이 없어요.'),node('p','대전을 마치면 순위와 플레이 결과가 여기에 쌓여요.'));empty.setAttribute('role','status');body.append(empty);return;}
  const list=node('ol',null,'battle-history-list');list.setAttribute('aria-label','확정된 경기 목록');
  for(const record of items){
    const row=node('li',null,'battle-history-row battle-ui-panel'),rank=node('strong',amount(record.placement)+'위','battle-history-rank');rank.dataset.first=String(record.placement===1);
    row.append(rank,stats([['처치',amount(record.kills)],['피해',amount(record.damage)],['생존 시간',clock(record.survived)]]));list.append(row);
  }
  body.append(list);
}
