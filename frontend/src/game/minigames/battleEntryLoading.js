import '../../styles/battle-entry-loading.css';
import {battleUiIcon} from './battleUiIcons.js';

const element=(tag,text,className)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(className)node.className=className;return node;};
const phases=[['경기장 불러오기','경기장과 장비를 챙기고 있어요.'],['화면 준비하기','총과 경기장이 자연스럽게 보이도록 화면을 준비해요.'],['메인 연결하기','거의 다 왔어요. 대전 메뉴를 연결하고 있어요.']];

/** Initial entry owns a modal until assets, graphics and the menu can be painted. */
export class BattleEntryLoading {
  constructor({onExit,onRetry,reload=false}){
    this.onExit=onExit;this.onRetry=onRetry;this.phase=0;
    const dialog=element('dialog',null,'battle-ui battle-entry-loading');this.element=dialog;dialog.setAttribute('aria-labelledby','battle-entry-loading-title');
    const card=element('div',null,'battle-ui-panel battle-entry-loading-card');card.append(element('p','동글스울 · 함께 노는 경기장','battle-entry-loading-eyebrow battle-ui-note'));
    const art=element('div',null,'battle-entry-loading-art'),image=element('img');image.src='/battle-assets/ui/match-mascot-a.png';image.alt='';image.width=180;image.height=170;art.append(image);card.append(art);
    this.title=element('h1','경기장으로 가는 중이에요');this.title.classList.add('battle-ui-title');this.title.id='battle-entry-loading-title';this.title.tabIndex=-1;
    this.status=element('p',null,'battle-entry-loading-status battle-ui-body');this.status.setAttribute('role','status');
    this.progress=element('div',null,'battle-entry-loading-track');this.progress.setAttribute('role','progressbar');this.progress.setAttribute('aria-label','배틀로얄 준비 중');this.progress.append(element('span'));
    this.steps=element('ol',null,'battle-entry-loading-steps');phases.forEach(([title],index)=>{const step=element('li'),number=element('span',String(index+1));number.setAttribute('aria-hidden','true');step.append(number,element('span',title));this.steps.append(step);});
    this.note=element('p','첫 방문에는 조금 더 걸릴 수 있어요.','battle-entry-loading-note battle-ui-note');
    const actions=element('div',null,'battle-entry-loading-actions');this.retry=element('button',reload?'새로고침해서 다시 시도':'다시 시도','battle-entry-loading-retry');this.retry.type='button';this.retry.classList.add('battle-ui-button');this.retry.dataset.uiAction='primary';this.retry.prepend(battleUiIcon('retry'));this.retry.hidden=true;this.retry.onclick=()=>this.onRetry?.();
    this.exit=element('button','동글스울로 돌아가기');this.exit.type='button';this.exit.classList.add('battle-ui-button');this.exit.dataset.uiAction='secondary';this.exit.prepend(battleUiIcon('back'));this.exit.onclick=()=>this.onExit?.();actions.append(this.retry,this.exit);
    card.append(this.title,this.status,this.progress,this.steps,this.note,actions);dialog.append(card);
    dialog.oncancel=event=>{event.preventDefault();this.onExit?.();};dialog.onkeydown=event=>{
      event.stopPropagation();if(event.key!=='Tab')return;
      const buttons=[...dialog.querySelectorAll('button')].filter(el=>!el.hidden&&!el.disabled&&el.getClientRects().length),at=buttons.indexOf(document.activeElement);
      if(at<0||(event.shiftKey?at===0:at===buttons.length-1)){event.preventDefault();(event.shiftKey?buttons.at(-1):buttons[0])?.focus();}
    };
    document.body.append(dialog);dialog.showModal();this.title.focus();this.setPhase(0);
    this.slowTimer=setTimeout(()=>{if(!this.failed)this.note.textContent='아직 준비하고 있어요. 이 창을 그대로 두거나 동글서울로 돌아갈 수 있어요.';},12000);
  }
  setPhase(index){
    if(this.disposed||this.failed||index<this.phase)return;this.phase=index;this.status.textContent=phases[index][1];this.progress.setAttribute('aria-valuetext',phases[index][0]);
    [...this.steps.children].forEach((step,i)=>{step.dataset.state=i<index?'done':i===index?'current':'waiting';if(i===index)step.setAttribute('aria-current','step');else step.removeAttribute('aria-current');step.firstChild.textContent=i<index?'✓':String(i+1);});
  }
  setProgress(text){if(/그래픽|총을 미리/.test(text))this.setPhase(1);}
  fail(message,reload=false){
    if(this.disposed)return;this.failed=true;clearTimeout(this.slowTimer);this.title.textContent='경기장에 들어가지 못했어요';this.status.textContent=message||'연결을 확인한 뒤 다시 시도해 주세요.';
    this.progress.hidden=true;this.steps.hidden=true;this.note.textContent='동글스울로 돌아갔다가 다시 들어올 수도 있어요.';this.retry.replaceChildren(battleUiIcon('retry'),document.createTextNode(reload?'새로고침해서 다시 시도':'다시 시도'));this.retry.hidden=false;this.retry.focus();
  }
  async reveal(){
    if(this.disposed)return false;
    // Retain the cover through the first ready scene/menu paint, including cached entries.
    const shown=await new Promise(resolve=>{this.resolvePaint=resolve;this.frame=requestAnimationFrame(()=>{this.frame=requestAnimationFrame(()=>{this.resolvePaint=null;resolve(true);});});});
    if(!shown||this.disposed)return false;this.dispose();return true;
  }
  dispose(){
    if(this.disposed)return;this.disposed=true;clearTimeout(this.slowTimer);cancelAnimationFrame(this.frame);this.resolvePaint?.(false);this.resolvePaint=null;this.element.close();this.element.remove();
  }
}
