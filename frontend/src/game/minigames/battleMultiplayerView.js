import {MULTIPLAYER_COPY as COPY,battleLobbyModel,battleRoomSummary,battleConnectionCopy,battleLobbyPlayerStatus,normalizeBattleJoinCode,validBattleJoinCode} from './battleMultiplayerModel.js';
import {drawPortrait} from '../character.js';

const el=(tag,text,className)=>{const element=document.createElement(tag);if(text!=null)element.textContent=text;if(className)element.className=className;return element;};
const text=(node,value)=>{if(node.textContent!==String(value??''))node.textContent=value??'';};
const button=(label,action,className='')=>{const b=el('button',label,'battle-multi-button '+className);b.type='button';b.onclick=action;return b;};
const controls=root=>[...root.querySelectorAll('button,input,select,textarea,a[href]')].filter(node=>!node.disabled&&!node.hidden&&!node.closest('[hidden]')&&node.getClientRects().length);
const entryDestinations=Object.freeze([
  Object.freeze({label:'플레이',callback:null}),
  Object.freeze({label:'총 제작',callback:'onBack'}),
  Object.freeze({label:'연습',callback:'onTraining'}),
  Object.freeze({label:'경기 기록',callback:'onHistory'}),
]);

/** A waiting-room snapshot updates stable elements; it never replaces the focused action. */
export class BattleMultiplayerView{
  constructor({host,...callbacks}={}){
    this.host=host;this.callbacks=callbacks;this.pending=new Set();this.dialogs=[];this.roomRows=new Map();this.playerRows=new Map();this.savedFocus=document.activeElement;this.padHeld=new Map();
    this.onPadConnected=()=>this.watchGamepad();globalThis.addEventListener?.('gamepadconnected',this.onPadConnected);
  }
  mount(screen,title){
    if(this.screen===screen&&this.root?.isConnected)return false;
    this.closeDialogs();this.screen=screen;this.roomRows.clear();this.playerRows.clear();this.emptySlots=[];this.chatSignature=null;
    this.root=el('section',null,'battle-multiplayer battle-multiplayer-'+screen.split(':')[0]);this.root.dataset.screen=screen;this.root.setAttribute('aria-label',title);this.root.tabIndex=-1;
    this.root.onkeydown=event=>this.navigate(event,this.root);
    this.host.replaceChildren(this.root);this.watchGamepad();return true;
  }
  header(title,description,onBack,backLabel=COPY.back){
    const header=el('header',null,'battle-multi-header'),copy=el('div');
    copy.append(el('span','동글서울 · 함께 노는 경기장','battle-multi-eyebrow'),el('h2',title),el('p',description));
    const navigation=el('nav',null,'battle-multi-navigation');navigation.setAttribute('aria-label','배틀로얄 화면 이동');
    navigation.append(button(backLabel,onBack,'battle-multi-back'));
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
    if(!busy&&this.dialogRestore){if(this.dialogRestore.isConnected)this.dialogRestore.focus();this.dialogRestore=null;}
  }
  requestButton(label,key,callback,...args){const b=button(label,()=>void this.run(key,callback,...args));b.dataset.request=key;return b;}
  syncError(){if(this.errorNode){text(this.errorNode,this.error||'');this.errorNode.hidden=!this.error;}}
  focusFirst(root=this.root){queueMicrotask(()=>{if(!this.disposed&&root?.isConnected&&!root.contains(document.activeElement)){const items=controls(root);(items.find(node=>node.matches('.is-primary'))||items.find(node=>node.dataset.request==='ready')||items[0])?.focus({preventScroll:true});}});}
  aimModePicker(){
    const fieldset=el('fieldset',null,'battle-multi-aim-mode'),legend=el('legend','경기 전 조준 방식'),help=el('p','경기 중에도 설정에서 바꿀 수 있어요.'),choices=el('div',null,'battle-multi-aim-choices');
    const name='battle-aim-mode-'+Math.random().toString(36).slice(2);this.aimModeInputs=[];
    for(const [value,title,description]of [['toggle','한 번 클릭','우클릭 한 번으로 확대를 유지하고, 다시 클릭하면 해제'],['hold','누르는 동안','우클릭을 누르고 있는 동안만 확대']]){
      const label=el('label'),input=el('input'),copy=el('span');input.type='radio';input.name=name;input.value=value;input.onchange=()=>{if(input.checked)this.callbacks.onAimMode?.(value);};copy.append(el('strong',title),el('small',description));label.append(input,copy);choices.append(label);this.aimModeInputs.push(input);
    }
    fieldset.append(legend,help,choices);this.syncAimMode();return fieldset;
  }
  syncAimMode(){const current=this.callbacks.getAimMode?.()==='hold'?'hold':'toggle';for(const input of this.aimModeInputs||[])input.checked=input.value===current;}
  showEntry({rooms=[],loading=false,error='',busy=false,canResume=false,resumeRoom}={}){
    this.externalBusy=busy;this.error=error;
    if(this.mount('entry',COPY.title)){
      const header=el('header',null,'battle-multi-header'),brand=el('div'),utilities=el('nav',null,'battle-multi-navigation');
      brand.append(el('span','동글서울 레인저 · 그림 총 배틀로얄','battle-multi-eyebrow'),el('h2','함께 모여, 한 판.'));
      utilities.setAttribute('aria-label','게임 설정과 나가기');
      for(const [label,key]of [['설정','onSettings'],['동글서울으로','onExit']])if(this.callbacks[key])utilities.append(button(label,()=>this.callbacks[key]()));
      header.append(brand,utilities);this.root.append(header);
      const navigation=el('nav',null,'battle-multi-entry-navigation');navigation.setAttribute('aria-label','게임 화면');
      for(const destination of entryDestinations){const control=button(destination.label,()=>this.callbacks[destination.callback]?.());if(!destination.callback)control.setAttribute('aria-current','page');navigation.append(control);}this.root.append(navigation);
      const content=el('div',null,'battle-multi-entry-content');this.root.append(content);
      this.resumeButton=this.requestButton(COPY.resume,'resume',this.callbacks.onResume);this.resumeButton.classList.add('battle-multi-resume');content.append(this.resumeButton);
      content.append(this.aimModePicker());
      const launch=el('div',null,'battle-multi-launch'),quick=el('section',null,'battle-multi-quick');
      const quickButton=this.requestButton(COPY.quick,'quick',this.callbacks.onQuickMatch);quickButton.classList.add('is-primary');quickButton.setAttribute('aria-label',COPY.quick);
      const mascot=el('img',null,'battle-multi-mascot');mascot.src='/battle-assets/ui/match-mascot-a.png';mascot.alt='';mascot.width=170;mascot.height=180;mascot.decoding='async';
      const quickCopy=el('span',null,'battle-multi-quick-copy');quickCopy.append(el('strong',COPY.quick),el('span','2~8명 · 빈손 출발'),el('small','총과 탄약은 경기장에서 찾아요'));
      quickButton.replaceChildren(mascot,quickCopy);quick.append(quickButton);
      const browser=el('section',null,'battle-multi-browser'),browserHead=el('div',null,'battle-multi-section-head');this.roomCount=el('p');
      this.refreshButton=this.requestButton(COPY.refresh,'refresh',this.callbacks.onRefresh);browserHead.append(el('h3','열린 대기실'),this.refreshButton);this.roomList=el('ul',null,'battle-multi-rooms');this.emptyNode=el('p',null,'battle-multi-empty');this.roomCount.setAttribute('role','status');
      browser.append(browserHead,this.roomCount,this.roomList,this.emptyNode);
      const together=el('div',null,'battle-multi-entry-invite'),togetherActions=el('div',null,'battle-multi-actions'),create=button(COPY.create,()=>this.openCreate()),join=button(COPY.join,()=>this.openJoin());create.dataset.request='open-create';join.dataset.request='open-join';togetherActions.append(create,join);together.append(el('h3','친구와 한 판'),el('p','같은 대기실로 모여 함께 출발해요.'),togetherActions);browser.append(together);launch.append(quick,browser);content.append(launch);
      this.errorNode=el('p',null,'battle-multi-error');this.errorNode.setAttribute('role','alert');content.append(this.errorNode);
      const tools=el('footer',null,'battle-multi-footer battle-multi-entry-footer');tools.append(el('p','처음이라면 연습에서 조작부터 익혀요.'));
      if(this.callbacks.onTraining)tools.append(button('연습에서 기본 조작 보기',()=>this.callbacks.onTraining()));
      if(this.callbacks.onTutorial)tools.append(this.requestButton('튜토리얼','tutorial',this.callbacks.onTutorial));
      if(this.callbacks.onAimCoach)tools.append(this.requestButton('감도 · 에임 테스트','aim-coach',this.callbacks.onAimCoach));
      if(this.callbacks.onPractice)tools.append(this.requestButton('BOT 연습 경기','practice',this.callbacks.onPractice));this.root.append(tools);
      this.focusFirst();
    }
    this.resumeButton.hidden=!(canResume||resumeRoom);text(this.resumeButton,resumeRoom?.phase==='finished'?'지난 경기 결과 보기':COPY.resume);this.syncAimMode();
    const focused=document.activeElement,wasRoomFocused=this.roomList.contains(focused);
    this.renderRooms(rooms,loading);this.syncBusy();this.syncError();
    if(wasRoomFocused&&(!focused.isConnected||focused.disabled)){const fallback=controls(this.root).find(node=>node===this.refreshButton)||controls(this.root).find(node=>node.matches('.is-primary'))||this.root;fallback.focus();}
  }
  renderRooms(rooms,loading){
    const summaries=rooms.map(battleRoomSummary).filter(room=>room.visibility!=='private'),ids=new Set(summaries.map(room=>room.id));
    for(const [id,row]of this.roomRows)if(!ids.has(id)){row.element.remove();this.roomRows.delete(id);}
    for(const room of summaries){
      let row=this.roomRows.get(room.id);
      if(!row){const item=el('li'),copy=el('div'),name=el('strong'),detail=el('p'),join=this.requestButton('참가','join-'+room.id,this.callbacks.onJoinRoom,room.id);join.setAttribute('aria-label',room.name+' 참가');copy.append(name,detail);item.append(copy,join);row={element:item,name,detail,join};this.roomRows.set(room.id,row);this.roomList.append(item);}
      text(row.name,room.name);text(row.detail,`${room.count}/${room.capacity}명 · ${room.gameMode==='team'?'2팀전':'개인전'} · 전원 준비 후 방장 시작`);row.join.dataset.unavailable=String(room.count>=room.capacity||loading);row.join.setAttribute('aria-label',room.name+' 참가');text(row.join,room.count>=room.capacity?'정원 가득':'참가');
    }
    text(this.roomCount,loading?'대기실을 확인하고 있어요.':`참가 가능한 공개 대기실 ${summaries.length}개`);
    this.emptyNode.hidden=summaries.length>0;text(this.emptyNode,loading?'연결을 확인하는 중입니다.':'아직 열린 방이 없어요. 빠른 매칭을 시작하거나 첫 방을 만들어 보세요.');
  }
  showLobby(room,{connection='online',error='',busy=false,messages=[]}={}){
    this.externalBusy=busy;this.error=error;this.model=battleLobbyModel(room,connection);const m=this.model;
    if(this.mount('lobby:'+m.id,'멀티플레이 대기실')){
      const header=el('header',null,'battle-multi-header'),name=el('div'),navigation=el('nav',null,'battle-multi-navigation');this.roomName=el('h2');this.roomMeta=el('p',null,'battle-multi-lobby-meta');name.append(this.roomMeta,this.roomName);
      this.connectionLabel=el('strong',null,'battle-multi-connection-chip');this.connectionLabel.setAttribute('role','status');navigation.setAttribute('aria-label','대기실 이동');navigation.append(this.connectionLabel,button('방 목록으로',()=>this.askLeave(),'battle-multi-back'));header.append(name,navigation);this.root.append(header);
      const content=el('div',null,'battle-multi-content');this.root.append(content);
      this.connectionNode=el('div',null,'battle-multi-connection');this.connectionDetail=el('span');this.reconnectButton=this.requestButton(COPY.retry,'reconnect',this.callbacks.onReconnect);this.connectionNode.append(this.connectionDetail,this.reconnectButton);this.connectionNode.setAttribute('role','status');content.append(this.connectionNode);
      const split=el('div',null,'battle-multi-lobby-split'),participants=el('section'),aside=el('aside',null,'battle-multi-lobby-aside');
      const rosterHead=el('div',null,'battle-multi-section-head');this.rosterCount=el('h3');this.readyCount=el('p');rosterHead.append(this.rosterCount,this.readyCount);this.roster=el('ol',null,'battle-multi-roster');participants.append(rosterHead,this.roster);
      this.codeRegion=el('section',null,'battle-multi-invite-card');const inviteHead=el('div',null,'battle-multi-invite-head'),inviteIcon=el('img'),inviteCopy=el('div');inviteIcon.src='/battle-assets/ui/ranger-invite-icon-v1.png';inviteIcon.alt='';inviteIcon.width=inviteIcon.height=52;inviteCopy.append(el('h3','친구 초대하기'),el('p','친구에게 아래 코드를 알려주세요.'));inviteHead.append(inviteIcon,inviteCopy);
      const code=el('div',null,'battle-multi-code');this.codeInput=el('input');this.codeInput.readOnly=true;this.codeInput.setAttribute('aria-label','초대 코드');this.copyButton=button(COPY.copy,()=>void this.copyCode());code.append(this.codeInput,this.copyButton);this.codeRegion.append(inviteHead,code);
      this.chatRegion=el('section',null,'battle-multi-chat');const chatHead=el('div',null,'battle-multi-chat-head');chatHead.append(el('h3','대기실 채팅'),el('small','같은 방 친구에게만 보여요'));this.chatLog=el('div',null,'battle-multi-chat-log');this.chatLog.setAttribute('role','log');this.chatLog.setAttribute('aria-live','polite');this.chatLog.setAttribute('aria-label','대기실 채팅 내용');
      this.chatForm=el('form',null,'battle-multi-chat-form');this.chatInput=el('input');this.chatInput.type='text';this.chatInput.autocomplete='off';this.chatInput.maxLength=160;this.chatInput.placeholder='메시지 입력';this.chatInput.setAttribute('aria-label','대기실 메시지');this.chatSend=button('보내기',null);this.chatSend.type='submit';this.chatForm.onsubmit=event=>{event.preventDefault();const value=Array.from(this.chatInput.value.trim()).slice(0,80).join('');if(!value||this.chatInput.disabled)return;this.callbacks.onChat?.(value);this.chatInput.value='';};this.chatForm.append(this.chatInput,this.chatSend);this.chatRegion.append(chatHead,this.chatLog,this.chatForm);
      aside.append(this.codeRegion,this.chatRegion,this.aimModePicker());split.append(participants,aside);content.append(split);
      this.errorNode=el('p',null,'battle-multi-error');this.errorNode.setAttribute('role','alert');content.append(this.errorNode);
      const actions=el('footer',null,'battle-multi-footer'),waitCopy=el('div',null,'battle-multi-wait-copy'),actionNav=el('nav',null,'battle-multi-lobby-actions');actionNav.setAttribute('aria-label','대기실 준비와 나가기');this.startReason=el('p',null,'battle-multi-start-reason');this.startReason.setAttribute('role','status');this.startHelp=el('p',null,'battle-multi-start-help');waitCopy.append(this.startReason,this.startHelp);this.leaveButton=button(COPY.leave,()=>this.askLeave(),'is-quiet');
      this.readyButton=this.requestButton(COPY.ready,'ready',()=>this.callbacks.onReady?.(!this.model.me?.ready));
      this.startButton=this.requestButton(COPY.start,'start',this.callbacks.onStart);this.startButton.classList.add('is-primary');actionNav.append(this.leaveButton,this.readyButton,this.startButton);actions.append(waitCopy,actionNav);this.root.append(actions);this.focusFirst();
    }
    text(this.roomName,m.name);text(this.roomMeta,`동글서울 레인저 · ${m.custom?(m.visibility==='private'?'초대 전용 대기실':'공개 대기실'):'빠른 매칭 대기실'} · ${m.gameMode==='team'?'2팀전':'개인전'} · ${m.minPlayers}~${m.capacity}명`);this.syncAimMode();
    this.codeRegion.hidden=!m.code;if(this.codeInput.value!==m.code)this.codeInput.value=m.code;
    const status=battleConnectionCopy(connection,m.graceSeconds);this.connectionNode.dataset.connection=status.kind;this.connectionLabel.dataset.connection=status.kind;this.connectionNode.hidden=status.kind==='online';text(this.connectionLabel,`${status.label} · ${m.connected}/${m.capacity}명`);text(this.connectionDetail,status.detail);this.reconnectButton.hidden=status.kind!=='offline';
    this.roster.dataset.mode=m.gameMode;this.roster.setAttribute('aria-label',m.gameMode==='team'?'레드팀과 블루팀 참가자':'함께할 레인저');
    text(this.rosterCount,m.gameMode==='team'?`레드팀 vs 블루팀 · ${m.players.length}/${m.capacity}명`:`함께할 레인저 ${m.players.length}/${m.capacity}`);text(this.readyCount,`준비 ${m.ready}/${m.players.length}명`);
    text(this.startHelp,`최소 ${m.minPlayers}명이 모이고 모두 준비하면 방장이 시작할 수 있어요.`);
    this.renderPlayers(m);this.renderChat(messages);this.chatInput.disabled=!m.isOnline||busy;this.chatSend.disabled=this.chatInput.disabled;text(this.startReason,m.startReason);this.readyButton.hidden=false;this.readyButton.dataset.unavailable=String(!m.canReady);text(this.readyButton,m.me?.ready?COPY.unready:COPY.ready);this.readyButton.setAttribute('aria-pressed',String(!!m.me?.ready));
    this.readyButton.classList.toggle('is-primary',!m.me?.ready);
    this.startButton.hidden=!m.isHost;this.startButton.dataset.unavailable=String(!m.canStart);text(this.startButton,m.waiting?COPY.start:'경기 준비 중');this.syncBusy();this.syncError();
  }
  renderPlayers(m){
    const ids=new Set(m.players.map(p=>p.id));for(const [id,row]of this.playerRows)if(!ids.has(id)){row.element.remove();this.playerRows.delete(id);}
    for(const p of m.players){let row=this.playerRows.get(p.id);if(!row){const item=el('li'),avatar=el('canvas',null,'battle-multi-avatar'),copy=el('div'),name=el('strong'),role=el('span',null,'battle-multi-role'),status=el('span',null,'battle-multi-player-status'),team=el('select',null,'battle-multi-team');team.setAttribute('aria-label','내 팀 선택');for(const [value,label]of [[1,'블루팀'],[2,'레드팀']]){const option=el('option',label);option.value=String(value);team.append(option);}team.onchange=()=>this.callbacks.onTeam?.(Number(team.value));avatar.width=avatar.height=128;avatar.setAttribute('aria-hidden','true');copy.append(name,role);item.append(avatar,copy,status,team);row={element:item,avatar,name,role,status,team};this.playerRows.set(p.id,row);this.roster.append(item);}
      const look=JSON.stringify(p.look||{});if(row.look!==look){drawPortrait(p.look,row.avatar);row.look=look;}text(row.name,p.name);
      text(row.role,[p.id===m.you?'나':'',p.id===m.host?'방장':'',m.gameMode==='team'&&p.team?(Number(p.team)===1?'블루팀':Number(p.team)===2?'레드팀':`${p.team}팀`):''].filter(Boolean).join(' · '));
      text(row.status,battleLobbyPlayerStatus(p));row.element.dataset.ready=String(p.ready);row.element.dataset.connected=String(p.connected);row.element.dataset.self=String(p.id===m.you);row.element.dataset.team=m.gameMode==='team'?String(p.team||''):'';
      row.team.hidden=!(m.gameMode==='team'&&p.id===m.you);row.team.disabled=!m.canReady||this.pending.size>0;row.team.value=String(p.team||1);
    }
    const open=Math.max(0,m.capacity-m.players.length),teamCounts=[0,1,2].map(team=>team?m.players.filter(p=>Number(p.team)===team).length:0);
    for(let i=0;i<Math.max(open,this.emptySlots.length);i++){
      let slot=this.emptySlots[i];if(!slot){slot=el('li','친구 기다리는 중','battle-multi-open-slot');slot.setAttribute('aria-hidden','true');this.emptySlots.push(slot);}slot.hidden=i>=open;
      if(m.gameMode==='team'&&i<open){const team=teamCounts[1]<=teamCounts[2]?1:2;teamCounts[team]++;slot.dataset.team=String(team);text(slot,team===1?'블루팀 자리 비었어요':'레드팀 자리 비었어요');}else{slot.dataset.team='';text(slot,'친구 기다리는 중');}
      this.roster.append(slot);
    }
  }
  renderChat(messages=[]){
    if(!this.chatLog)return;const rows=messages.slice(-50),signature=rows.map(message=>`${message.id}:${message.at}:${message.text}`).join('\n');if(signature===this.chatSignature)return;this.chatSignature=signature;
    const follow=this.chatLog.scrollHeight-this.chatLog.scrollTop-this.chatLog.clientHeight<24,current=[...this.chatLog.querySelectorAll('.battle-multi-chat-message')];
    if(!rows.length){this.chatLog.replaceChildren(el('p','아직 메시지가 없어요. 먼저 인사해 보세요!','battle-multi-chat-empty'));}
    else{const keys=rows.map(message=>`${message.id}:${message.at}:${message.text}`);let drop=0;while(drop<=current.length&&!current.slice(drop).every((node,index)=>node.dataset.key===keys[index]))drop++;const kept=current.length-drop;
      if(drop<=current.length&&kept<=rows.length){this.chatLog.querySelector('.battle-multi-chat-empty')?.remove();for(let index=0;index<drop;index++)this.chatLog.firstElementChild?.remove();for(const message of rows.slice(kept)){const row=el('p',null,'battle-multi-chat-message');row.dataset.key=`${message.id}:${message.at}:${message.text}`;row.dataset.self=String(message.id===this.model?.you);row.append(el('strong',message.name||'레인저'),el('span',message.text||''));this.chatLog.append(row);}}
      else this.chatLog.replaceChildren(...rows.map(message=>{const row=el('p',null,'battle-multi-chat-message');row.dataset.key=`${message.id}:${message.at}:${message.text}`;row.dataset.self=String(message.id===this.model?.you);row.append(el('strong',message.name||'레인저'),el('span',message.text||''));return row;}));}
    if(follow)queueMicrotask(()=>{if(this.chatLog?.isConnected)this.chatLog.scrollTop=this.chatLog.scrollHeight;});
  }
  openDialog(title,description){
    const dialog=el('dialog',null,'battle-multi-dialog'),heading=el('h3',title),desc=el('p',description),body=el('div',null,'battle-multi-dialog-body'),message=el('p',null,'battle-multi-error'),status=el('p',null,'battle-multi-request'),footer=el('footer',null,'battle-multi-actions');
    const label='battle-multi-dialog-'+Math.random().toString(36).slice(2);heading.id=label;dialog.setAttribute('aria-labelledby',label);message.setAttribute('role','alert');status.setAttribute('role','status');status.hidden=true;dialog.append(heading,desc,body,message,status,footer);const restore=document.activeElement;
    const entry={element:dialog,body,message,status,footer,restore};this.dialogs.push(entry);this.host.append(dialog);
    dialog.oncancel=event=>{event.preventDefault();this.closeDialog(entry);};dialog.onkeydown=event=>{event.stopPropagation();this.navigate(event,dialog);};dialog.showModal();return entry;
  }
  closeDialog(entry=this.dialogs.at(-1),{force=false}={}){if(!entry||!this.dialogs.includes(entry))return;if(!force&&(this.pending.size||this.externalBusy)){entry.status.hidden=false;text(entry.status,'요청을 처리하고 있어요. 잠시 기다려 주세요.');return;}this.dialogs=this.dialogs.filter(v=>v!==entry);entry.element.close();entry.element.remove();if(entry.restore?.isConnected){if(entry.restore.disabled)this.dialogRestore=entry.restore;else entry.restore.focus({preventScroll:true});}}
  closeDialogs(){for(const entry of [...this.dialogs].reverse())this.closeDialog(entry,{force:true});}
  handleEscape(){if(!this.dialogs.length)return false;this.closeDialog();return true;}
  openCreate(){
    if(this.pending.size||this.externalBusy)return;const d=this.openDialog(COPY.create,'방장이 모두의 준비를 확인하고 시작합니다.'),nameLabel=el('label','방 이름'),name=el('input');name.name='roomName';name.maxLength=32;name.value='동글서울 한 판';name.autocomplete='off';nameLabel.append(name);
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
