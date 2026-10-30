import {MULTIPLAYER_COPY as COPY,battleLobbyModel,battleRoomSummary,battleConnectionCopy,battleLobbyPlayerStatus,normalizeBattleJoinCode,validBattleJoinCode} from './battleMultiplayerModel.js';
import {drawPortrait} from '../character.js';

const el=(tag,text,className)=>{const element=document.createElement(tag);if(text!=null)element.textContent=text;if(className)element.className=className;return element;};
const text=(node,value)=>{if(node.textContent!==String(value??''))node.textContent=value??'';};
const button=(label,action,className='')=>{const b=el('button',label,'battle-multi-button '+className);b.type='button';b.onclick=action;return b;};
const controls=root=>[...root.querySelectorAll('button,input,select,textarea,a[href]')].filter(node=>!node.disabled&&!node.hidden&&!node.closest('[hidden]')&&node.getClientRects().length);

/** A waiting-room snapshot updates stable elements; it never replaces the focused action. */
export class BattleMultiplayerView{
  constructor({host,...callbacks}={}){
    this.host=host;this.callbacks=callbacks;this.pending=new Set();this.dialogs=[];this.roomRows=new Map();this.playerRows=new Map();this.savedFocus=document.activeElement;this.padHeld=new Map();
    this.onPadConnected=()=>this.watchGamepad();globalThis.addEventListener?.('gamepadconnected',this.onPadConnected);
  }
  mount(screen,title){
    if(this.screen===screen&&this.root?.isConnected)return false;
    this.closeDialogs();this.screen=screen;this.roomRows.clear();this.playerRows.clear();
    this.root=el('section',null,'battle-multiplayer battle-multiplayer-'+screen.split(':')[0]);this.root.dataset.screen=screen;this.root.setAttribute('aria-label',title);this.root.tabIndex=-1;
    this.root.onkeydown=event=>this.navigate(event,this.root);
    this.host.replaceChildren(this.root);this.watchGamepad();return true;
  }
  header(title,description,onBack,backLabel=COPY.back){
    const header=el('header',null,'battle-multi-header'),copy=el('div');
    copy.append(el('span','동글스울 · 함께 노는 경기장','battle-multi-eyebrow'),el('h2',title),el('p',description));
    const navigation=el('nav',null,'battle-multi-navigation');navigation.setAttribute('aria-label','배틀로얄 화면 이동');
    navigation.append(button(backLabel,onBack,'battle-multi-back'));
    if(this.screen==='entry'){
      for(const [label,key] of [['연습','onTraining'],['기록','onHistory'],['설정','onSettings'],['동글스울로','onExit']])if(this.callbacks[key])navigation.append(button(label,()=>this.callbacks[key]()));
    }
    header.append(copy,navigation);this.root.append(header);
  }
  async run(key,callback,...args){
    if(this.disposed||this.pending.size||this.externalBusy||typeof callback!=='function')return false;
    this.pending.add(key);this.syncBusy();
    try{await callback(...args);return true;}
    catch(error){this.error=error?.message||'요청을 완료하지 못했어요. 다시 시도해 주세요.';const dialog=this.dialogs.at(-1);if(dialog)text(dialog.message,this.error);this.syncError();return false;}
    finally{this.pending.delete(key);if(!this.disposed)this.syncBusy();}
  }
  syncBusy(){
    const busy=this.pending.size>0||this.externalBusy===true;
    for(const b of this.root?.querySelectorAll('[data-request]')||[])b.disabled=busy||b.dataset.unavailable==='true';
    for(const dialog of this.dialogs){for(const control of dialog.element.querySelectorAll('button,input,select,textarea'))control.disabled=busy;dialog.element.setAttribute('aria-busy',String(busy));dialog.status.hidden=!busy;text(dialog.status,busy?'요청을 처리하고 있어요. 잠시 기다려 주세요.':'');}
    this.root?.setAttribute('aria-busy',String(busy));
  }
  requestButton(label,key,callback,...args){const b=button(label,()=>void this.run(key,callback,...args));b.dataset.request=key;return b;}
  syncError(){if(this.errorNode){text(this.errorNode,this.error||'');this.errorNode.hidden=!this.error;}}
  focusFirst(root=this.root){queueMicrotask(()=>{if(!this.disposed&&root?.isConnected&&!root.contains(document.activeElement)){const items=controls(root);(items.find(node=>node.matches('.is-primary'))||items.find(node=>node.dataset.request==='ready')||items[0])?.focus({preventScroll:true});}});}
  showEntry({rooms=[],loading=false,error='',busy=false,canResume=false,resumeRoom}={}){
    this.externalBusy=busy;this.error=error;
    if(this.mount('entry',COPY.title)){
      this.header('그림 총 배틀로얄','같이 모여서, 마지막 한 명까지.',()=>this.callbacks.onBack?.(),'총 제작');
      this.resumeButton=this.requestButton(COPY.resume,'resume',this.callbacks.onResume);this.resumeButton.classList.add('battle-multi-resume');this.root.append(this.resumeButton);
      const launch=el('div',null,'battle-multi-launch'),quick=el('section',null,'battle-multi-quick');
      const quickButton=this.requestButton(COPY.quick,'quick',this.callbacks.onQuickMatch);quickButton.classList.add('is-primary');quickButton.setAttribute('aria-label',COPY.quick);
      const mascot=el('img',null,'battle-multi-mascot');mascot.src='/battle-assets/ui/match-mascot-a.png';mascot.alt='';mascot.width=170;mascot.height=180;mascot.decoding='async';
      const quickCopy=el('span',null,'battle-multi-quick-copy');quickCopy.append(el('strong',COPY.quick),el('span','2~8명 · 빈손 출발'),el('small','총과 탄약은 경기장에서 찾아요'));
      quickButton.replaceChildren(mascot,quickCopy);quick.append(quickButton);
      const together=el('section',null,'battle-multi-together');together.append(el('h3','친구들과 함께'),el('p','같은 대기실로 모여 한 판 즐겨요.'));
      const togetherActions=el('div',null,'battle-multi-actions'),create=button(COPY.create,()=>this.openCreate()),join=button(COPY.join,()=>this.openJoin());create.setAttribute('aria-label',COPY.create);join.setAttribute('aria-label',COPY.join);create.dataset.request='open-create';join.dataset.request='open-join';togetherActions.append(create,join);together.append(togetherActions);launch.append(quick,together);this.root.append(launch);
      const browser=el('section',null,'battle-multi-browser'),browserHead=el('div',null,'battle-multi-section-head');this.roomCount=el('p');
      browserHead.append(el('h3','열린 대기실'),this.requestButton(COPY.refresh,'refresh',this.callbacks.onRefresh));this.roomList=el('ul',null,'battle-multi-rooms');this.emptyNode=el('p',null,'battle-multi-empty');
      browser.append(browserHead,this.roomCount,this.roomList,this.emptyNode);this.root.append(browser);
      this.errorNode=el('p',null,'battle-multi-error');this.errorNode.setAttribute('role','alert');this.root.append(this.errorNode);
      if(this.callbacks.onPractice||this.callbacks.onTutorial||this.callbacks.onAimCoach){const tools=el('nav',null,'battle-multi-footer battle-multi-entry-footer');tools.setAttribute('aria-label','연습과 도움말');tools.append(el('p','처음이라면 기본 조작이나 감도를 먼저 확인해 보세요.'));if(this.callbacks.onTutorial)tools.append(this.requestButton('튜토리얼','tutorial',this.callbacks.onTutorial));if(this.callbacks.onAimCoach)tools.append(this.requestButton('감도 · 에임 테스트','aim-coach',this.callbacks.onAimCoach));if(this.callbacks.onPractice)tools.append(this.requestButton('BOT 연습 경기','practice',this.callbacks.onPractice));this.root.append(tools);}
      this.focusFirst();
    }
    this.resumeButton.hidden=!(canResume||resumeRoom);text(this.resumeButton,resumeRoom?.phase==='finished'?'지난 경기 결과 보기':COPY.resume);
    this.renderRooms(rooms,loading);this.syncBusy();this.syncError();
  }
  renderRooms(rooms,loading){
    const summaries=rooms.map(battleRoomSummary).filter(room=>room.visibility!=='private'),ids=new Set(summaries.map(room=>room.id));
    for(const [id,row]of this.roomRows)if(!ids.has(id)){row.element.remove();this.roomRows.delete(id);}
    for(const room of summaries){
      let row=this.roomRows.get(room.id);
      if(!row){const item=el('li'),art=el('img',null,'battle-multi-room-art'),copy=el('div'),name=el('strong'),detail=el('p'),join=this.requestButton('참가','join-'+room.id,this.callbacks.onJoinRoom,room.id);art.src='/battle-assets/ui/category_rifle_128.png';art.alt='';art.width=art.height=56;join.setAttribute('aria-label',room.name+' 참가');copy.append(name,detail);item.append(art,copy,join);row={element:item,name,detail,join};this.roomRows.set(room.id,row);this.roomList.append(item);}
      text(row.name,room.name);text(row.detail,`${room.count}/${room.capacity}명 · ${room.gameMode==='team'?'2팀전':'개인전'} · 전원 준비 후 방장 시작`);row.join.dataset.unavailable=String(room.count>=room.capacity||loading);row.join.setAttribute('aria-label',room.name+' 참가');text(row.join,room.count>=room.capacity?'정원 가득':'참가');
    }
    text(this.roomCount,loading?'대기실을 확인하고 있어요.':`참가 가능한 공개 대기실 ${summaries.length}개`);
    this.emptyNode.hidden=summaries.length>0;text(this.emptyNode,loading?'연결을 확인하는 중입니다.':'아직 열린 방이 없어요. 빠른 매칭을 시작하거나 첫 방을 만들어 보세요.');
  }
  showLobby(room,{connection='online',error='',busy=false}={}){
    this.externalBusy=busy;this.error=error;this.model=battleLobbyModel(room,connection);const m=this.model;
    if(this.mount('lobby:'+m.id,'멀티플레이 대기실')){
      this.header('함께 출발하기','빈손으로 시작하는 한 판. 총의 그림은 각자의 개성입니다.',()=>this.askLeave(),'방 목록으로');
      const overview=el('div',null,'battle-multi-overview'),name=el('div');this.roomName=el('h3');this.roomMeta=el('p');name.append(this.roomName,this.roomMeta);
      this.codeRegion=el('div',null,'battle-multi-code');const codeLabel=el('label','초대 코드');this.codeInput=el('input');this.codeInput.readOnly=true;this.codeInput.setAttribute('aria-label','초대 코드');codeLabel.append(this.codeInput);this.copyButton=button(COPY.copy,()=>void this.copyCode());this.codeRegion.append(codeLabel,this.copyButton);overview.append(name,this.codeRegion);this.root.append(overview);
      this.connectionNode=el('div',null,'battle-multi-connection');this.connectionLabel=el('strong');this.connectionDetail=el('span');this.reconnectButton=this.requestButton(COPY.retry,'reconnect',this.callbacks.onReconnect);this.connectionNode.append(this.connectionLabel,this.connectionDetail,this.reconnectButton);this.connectionNode.setAttribute('role','status');this.root.append(this.connectionNode);
      const rosterHead=el('div',null,'battle-multi-section-head');this.rosterCount=el('h3');this.readyCount=el('p');rosterHead.append(this.rosterCount,this.readyCount);this.roster=el('ol',null,'battle-multi-roster');this.root.append(rosterHead,this.roster);
      this.startReason=el('p',null,'battle-multi-start-reason');this.startReason.setAttribute('role','status');this.root.append(this.startReason);
      this.errorNode=el('p',null,'battle-multi-error');this.errorNode.setAttribute('role','alert');this.root.append(this.errorNode);
      const actions=el('footer',null,'battle-multi-footer');this.leaveButton=button(COPY.leave,()=>this.askLeave(),'is-quiet');
      this.readyButton=this.requestButton(COPY.ready,'ready',()=>this.callbacks.onReady?.(!this.model.me?.ready));
      this.startButton=this.requestButton(COPY.start,'start',this.callbacks.onStart);this.startButton.classList.add('is-primary');actions.append(this.leaveButton,this.readyButton,this.startButton);this.root.append(actions);
      const content=el('div',null,'battle-multi-content');for(const child of [...this.root.children])if(!child.matches('header,footer'))content.append(child);this.root.querySelector('header').after(content);this.focusFirst();
    }
    text(this.roomName,m.name);text(this.roomMeta,`${m.custom?(m.visibility==='private'?'초대 전용 방':'공개 방'):'빠른 매칭'} · ${m.gameMode==='team'?'2팀전':'개인전'} · ${m.minPlayers}~${m.capacity}명`);
    this.codeRegion.hidden=!m.code;if(this.codeInput.value!==m.code)this.codeInput.value=m.code;
    const status=battleConnectionCopy(connection,m.graceSeconds);this.connectionNode.dataset.connection=status.kind;text(this.connectionLabel,status.label);text(this.connectionDetail,status.detail);this.reconnectButton.hidden=status.kind!=='offline';
    text(this.rosterCount,`참가자 ${m.players.length}/${m.capacity}`);text(this.readyCount,`준비 ${m.ready}/${m.players.length}명`);
    this.renderPlayers(m);text(this.startReason,m.startReason);this.readyButton.hidden=false;this.readyButton.dataset.unavailable=String(!m.canReady);text(this.readyButton,m.me?.ready?COPY.unready:COPY.ready);this.readyButton.setAttribute('aria-pressed',String(!!m.me?.ready));
    this.readyButton.classList.toggle('is-primary',!m.me?.ready);
    this.startButton.hidden=!m.isHost;this.startButton.dataset.unavailable=String(!m.canStart);text(this.startButton,m.waiting?COPY.start:'경기 준비 중');this.syncBusy();this.syncError();
  }
  renderPlayers(m){
    const ids=new Set(m.players.map(p=>p.id));for(const [id,row]of this.playerRows)if(!ids.has(id)){row.element.remove();this.playerRows.delete(id);}
    for(const p of m.players){let row=this.playerRows.get(p.id);if(!row){const item=el('li'),avatar=el('canvas',null,'battle-multi-avatar'),copy=el('div'),name=el('strong'),role=el('span',null,'battle-multi-role'),status=el('span',null,'battle-multi-player-status'),team=el('select',null,'battle-multi-team');team.setAttribute('aria-label','내 팀 선택');for(const [value,label]of [[1,'1팀'],[2,'2팀']]){const option=el('option',label);option.value=String(value);team.append(option);}team.onchange=()=>this.callbacks.onTeam?.(Number(team.value));avatar.width=avatar.height=128;avatar.setAttribute('aria-hidden','true');copy.append(name,role);item.append(avatar,copy,status,team);row={element:item,avatar,name,role,status,team};this.playerRows.set(p.id,row);this.roster.append(item);}
      const look=JSON.stringify(p.look||{});if(row.look!==look){drawPortrait(p.look,row.avatar);row.look=look;}text(row.name,p.name);
      text(row.role,[p.id===m.you?'나':'',p.id===m.host?'방장':'',m.gameMode==='team'&&p.team?`${p.team}팀`:''].filter(Boolean).join(' · '));
      text(row.status,battleLobbyPlayerStatus(p));row.element.dataset.ready=String(p.ready);row.element.dataset.connected=String(p.connected);row.element.dataset.self=String(p.id===m.you);row.element.dataset.team=m.gameMode==='team'?String(p.team||''):'';
      row.team.hidden=!(m.gameMode==='team'&&p.id===m.you);row.team.disabled=!m.canReady||this.pending.size>0;row.team.value=String(p.team||1);
    }
  }
  openDialog(title,description){
    const dialog=el('dialog',null,'battle-multi-dialog'),heading=el('h3',title),desc=el('p',description),body=el('div',null,'battle-multi-dialog-body'),message=el('p',null,'battle-multi-error'),status=el('p',null,'battle-multi-request'),footer=el('footer',null,'battle-multi-actions');
    const label='battle-multi-dialog-'+Math.random().toString(36).slice(2);heading.id=label;dialog.setAttribute('aria-labelledby',label);message.setAttribute('role','alert');status.setAttribute('role','status');status.hidden=true;dialog.append(heading,desc,body,message,status,footer);const restore=document.activeElement;
    const entry={element:dialog,body,message,status,footer,restore};this.dialogs.push(entry);this.host.append(dialog);
    dialog.oncancel=event=>{event.preventDefault();this.closeDialog(entry);};dialog.onkeydown=event=>{event.stopPropagation();this.navigate(event,dialog);};dialog.showModal();return entry;
  }
  closeDialog(entry=this.dialogs.at(-1),{force=false}={}){if(!entry||!this.dialogs.includes(entry))return;if(!force&&(this.pending.size||this.externalBusy)){entry.status.hidden=false;text(entry.status,'요청을 처리하고 있어요. 잠시 기다려 주세요.');return;}this.dialogs=this.dialogs.filter(v=>v!==entry);entry.element.close();entry.element.remove();if(entry.restore?.isConnected)entry.restore.focus({preventScroll:true});}
  closeDialogs(){for(const entry of [...this.dialogs].reverse())this.closeDialog(entry,{force:true});}
  handleEscape(){if(!this.dialogs.length)return false;this.closeDialog();return true;}
  openCreate(){
    if(this.pending.size||this.externalBusy)return;const d=this.openDialog(COPY.create,'방장이 모두의 준비를 확인하고 시작합니다.'),nameLabel=el('label','방 이름'),name=el('input');name.name='roomName';name.maxLength=32;name.value='동글스울 한 판';name.autocomplete='off';nameLabel.append(name);
    const modeLabel=el('label','경기 방식'),mode=el('select');for(const [value,label]of [['team','2팀전 · 같은 팀 공격 없음'],['solo','개인전 · 마지막 한 명']]){const option=el('option',label);option.value=value;mode.append(option);}modeLabel.append(mode);
    const privacy=el('label',null,'battle-multi-check'),privateInput=el('input');privateInput.type='checkbox';privacy.append(privateInput,el('span','초대 코드로만 참가'));d.body.append(nameLabel,modeLabel,privacy);
    const create=this.requestButton(COPY.create,'create',async()=>{const value=name.value.trim();if(!value){text(d.message,'방 이름을 입력해 주세요.');return;}const ok=await this.callbacks.onCreateRoom?.({name:value,visibility:privateInput.checked?'private':'public',gameMode:mode.value});if(ok!==false)this.closeDialog(d,{force:true});});
    d.footer.append(button('취소',()=>this.closeDialog(d)),create);name.focus();name.select();
  }
  openJoin(){
    if(this.pending.size||this.externalBusy)return;const d=this.openDialog(COPY.join,'친구에게 받은 6자리 초대 코드를 입력해 주세요.'),label=el('label','초대 코드'),input=el('input');input.name='joinCode';input.maxLength=12;input.autocomplete='off';input.autocapitalize='characters';input.spellcheck=false;input.placeholder='ABC234';label.append(input);d.body.append(label);
    const submit=async()=>{const code=normalizeBattleJoinCode(input.value);input.value=code;if(!validBattleJoinCode(code)){text(d.message,'초대 코드는 6자리입니다. I, O, 0, 1은 사용하지 않아요.');input.focus();return;}const ok=await this.run('join-code',this.callbacks.onJoinCode,code);if(ok)this.closeDialog(d,{force:true});};
    const join=button('참가',()=>void submit(),'is-primary');join.dataset.request='join-code';d.footer.append(button('취소',()=>this.closeDialog(d)),join);input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();void submit();}};input.focus();
  }
  askLeave(){const d=this.openDialog('대기실에서 나갈까요?','다시 참가하려면 방 목록이나 초대 코드를 이용할 수 있어요.');d.footer.append(button('계속 기다리기',()=>this.closeDialog(d)),this.requestButton(COPY.leave,'leave',async()=>{await this.callbacks.onLeave?.();this.closeDialog(d,{force:true});}));this.focusFirst(d.element);}
  async copyCode(){
    try{if(!globalThis.navigator?.clipboard?.writeText)throw Error('clipboard unavailable');await navigator.clipboard.writeText(this.codeInput.value);text(this.copyButton,'복사됨');clearTimeout(this.copyTimer);this.copyTimer=setTimeout(()=>{if(!this.disposed)text(this.copyButton,COPY.copy);},1500);}
    catch{this.codeInput.focus();this.codeInput.select();this.error='초대 코드를 선택했어요. 복사해서 친구에게 보내 주세요.';this.syncError();}
  }
  navigate(event,root){
    if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey)return;
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation?.();if(this.dialogs.length)this.closeDialog();else if(this.screen?.startsWith('lobby'))this.leaveButton?.focus();else (this.callbacks.onEntryEscape||this.callbacks.onBack)?.();return;}
    const list=controls(root);if(!list.length)return;const current=list.indexOf(document.activeElement);
    if(event.key==='Tab'){event.preventDefault();list[(current+(event.shiftKey?-1:1)+list.length)%list.length].focus();return;}
    if(['INPUT','TEXTAREA','SELECT'].includes(event.target?.tagName))return;
    const direction=['ArrowDown','ArrowRight'].includes(event.key)?1:['ArrowUp','ArrowLeft'].includes(event.key)?-1:0;
    if(direction){event.preventDefault();list[(current+direction+list.length)%list.length].focus();}
  }
  watchGamepad(){
    if(this.padFrame||this.disposed||!globalThis.navigator?.getGamepads)return;
    const poll=now=>{this.padFrame=null;if(this.disposed||!this.root?.isConnected)return;const pads=[...navigator.getGamepads()].filter(Boolean);if(!pads.length)return;
      const pad=pads[0],root=this.dialogs.at(-1)?.element||this.root,buttons=pad.buttons||[],signals={down:buttons[13]?.pressed||pad.axes?.[1]>.65,right:buttons[15]?.pressed||pad.axes?.[0]>.65,up:buttons[12]?.pressed||pad.axes?.[1]<-.65,left:buttons[14]?.pressed||pad.axes?.[0]<-.65,confirm:buttons[0]?.pressed,back:buttons[1]?.pressed};
      for(const [key,pressed]of Object.entries(signals)){if(!pressed){this.padHeld.delete(key);continue;}const last=this.padHeld.get(key);if(last!=null&&(key==='confirm'||key==='back'||now-last<220))continue;this.padHeld.set(key,now);if(key==='confirm'){if(!root.contains(document.activeElement))this.focusFirst(root);else document.activeElement.click?.();}else if(key==='back')this.navigate({key:'Escape',preventDefault(){},target:root},root);else this.navigate({key:({up:'ArrowUp',down:'ArrowDown',left:'ArrowLeft',right:'ArrowRight'})[key],preventDefault(){},target:root},root);}
      this.padFrame=requestAnimationFrame(poll);
    };this.padFrame=requestAnimationFrame(poll);
  }
  dispose(){this.disposed=true;this.closeDialogs();clearTimeout(this.copyTimer);if(this.padFrame)cancelAnimationFrame(this.padFrame);globalThis.removeEventListener?.('gamepadconnected',this.onPadConnected);this.root?.remove();if(this.savedFocus?.isConnected)this.savedFocus.focus({preventScroll:true});}
}
