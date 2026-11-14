import {MULTIPLAYER_COPY as COPY,battleLobbyModel,filterBattleRooms,battleConnectionCopy,battleLobbyPlayerStatus,normalizeBattleJoinCode,validBattleJoinCode} from './battleMultiplayerModel.js';
import {GUEST_NETWORK_MESSAGE} from './battleGuestClient.js';
import {battleUiIcon} from './battleUiIcons.js';
import {drawPortrait} from '../character.js';
import {avatarFace} from '../avatarFace.js';
import '../../styles/battle-weapon-gallery.css';
import '../../styles/battle-room-browser.css';
import {BATTLE_FPS_MAPS,BATTLE_MAP_CHOICES} from './battleFpsMaps.js';

const el=(tag,text,className)=>{const element=document.createElement(tag);if(text!=null)element.textContent=text;if(className)element.className=className;return element;};
const text=(node,value)=>{if(node.textContent!==String(value??''))node.textContent=value??'';};
const button=(label,action,className='')=>{const b=el('button',label,'battle-multi-button '+className);b.type='button';b.onclick=action;b.classList.add('battle-ui-button');b.dataset.uiAction=className.includes('is-primary')?'primary':className.includes('is-quiet')?'quiet':'secondary';return b;};
const chatIcon=path=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),shape=document.createElementNS('http://www.w3.org/2000/svg','path');svg.setAttribute('viewBox','0 0 20 20');svg.setAttribute('aria-hidden','true');shape.setAttribute('d',path);svg.append(shape);return svg;};
const controls=root=>[...root.querySelectorAll('button,input,select,textarea,a[href],summary,[data-room-row][tabindex="0"]')].filter(node=>!node.disabled&&!node.hidden&&!node.closest('[hidden],[inert]')&&node.getClientRects().length);
const entryDestinations=Object.freeze([
  Object.freeze({label:'플레이',callback:null}),
  Object.freeze({label:'무기',callback:'onWeaponCatalog'}),
  Object.freeze({label:'연습',callback:'onTraining'}),
  Object.freeze({label:'경기 기록',callback:'onHistory'}),
]);

/** A waiting-room snapshot updates stable elements; it never replaces the focused action. */
export class BattleMultiplayerView{
  constructor({host,...callbacks}={}){
    this.host=host;this.callbacks=callbacks;this.pending=new Set();this.dialogs=[];this.playerRows=new Map();this.savedFocus=document.activeElement;this.padHeld=new Map();
    this.onPadConnected=()=>this.watchGamepad();globalThis.addEventListener?.('gamepadconnected',this.onPadConnected);
  }
  mount(screen,title){
    if(this.screen===screen&&this.root?.isConnected)return false;
    this.closeDialogs();this.lobbyDialog?.remove();this.lobbyDialog=null;this.chatRegion?.remove();this.screen=screen;this.playerRows.clear();this.emptySlots=[];this.chatSignature=null;
    if(screen==='entry'&&this.entryRoot?.isConnected){this.root=this.entryRoot;this.root.inert=false;this.errorNode=this.entryErrorNode;return false;}
    if(!screen.startsWith('lobby:')){this.galleryDispose?.();this.galleryDispose=null;}
    this.root=el('section',null,'battle-ui battle-ui-panel battle-multiplayer battle-multiplayer-'+screen.split(':')[0]);this.root.dataset.screen=screen;this.root.setAttribute('aria-label',title);this.root.tabIndex=-1;
    this.root.onkeydown=event=>this.navigate(event,this.screen.startsWith('lobby:')?this.host:this.root);
    if(screen.startsWith('lobby:')){if(this.entryRoot)this.entryRoot.inert=true;const dialog=el('dialog',null,'battle-lobby-dialog');dialog.setAttribute('aria-label',title);dialog.append(this.root);this.host.append(dialog);dialog.show();this.lobbyDialog=dialog;}
    else {this.host.replaceChildren(this.root);if(screen==='entry')this.entryRoot=this.root;}
    this.watchGamepad();return true;
  }
  header(title,description,onBack,backLabel=COPY.back){
    const header=el('header',null,'battle-multi-header'),copy=el('div');
    copy.append(el('span','동글스울 · 함께 노는 경기장','battle-multi-eyebrow battle-ui-note'),el('h2',title,'battle-ui-title'),el('p',description,'battle-ui-body'));
    const navigation=el('nav',null,'battle-multi-navigation');navigation.setAttribute('aria-label','배틀로얄 화면 이동');
    const back=button(backLabel,onBack,'battle-multi-back');back.prepend(battleUiIcon('back'));navigation.append(back);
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
    for(const dialog of this.dialogs){for(const control of dialog.element.querySelectorAll('button,input,select,textarea'))control.disabled=busy||control.dataset.unavailable==='true';dialog.element.setAttribute('aria-busy',String(busy));dialog.status.hidden=!busy;text(dialog.status,busy?'요청을 처리하고 있어요. 잠시 기다려 주세요.':'');}
    this.root?.setAttribute('aria-busy',String(busy));
    if(!busy&&this.dialogRestore){if(this.dialogRestore.isConnected)this.dialogRestore.focus();this.dialogRestore=null;}
  }
  requestButton(label,key,callback,...args){const b=button(label,()=>void this.run(key,callback,...args));b.dataset.request=key;return b;}
  syncError(){if(this.errorNode){text(this.errorNode,this.error||'');this.errorNode.hidden=!this.error||(this.screen==='entry'&&this.error===GUEST_NETWORK_MESSAGE);}}
  focusFirst(root=this.root){queueMicrotask(()=>{if(!this.disposed&&root?.isConnected&&(!root.contains(document.activeElement)||root===document.activeElement)){const items=controls(root);(items.find(node=>node.matches('.is-primary'))||items.find(node=>node.dataset.request==='ready')||items[0])?.focus({preventScroll:true});}});}
  aimModePicker(){
    const fieldset=el('fieldset',null,'battle-multi-aim-mode'),legend=el('legend','경기 전 조준 방식'),help=el('p','경기 중에도 설정에서 바꿀 수 있어요.'),choices=el('div',null,'battle-multi-aim-choices');
    const name='battle-aim-mode-'+Math.random().toString(36).slice(2);this.aimModeInputs=[];
    for(const [value,title,description]of [['toggle','한 번 클릭','우클릭 한 번으로 확대를 유지하고, 다시 클릭하면 해제'],['hold','누르는 동안','우클릭을 누르고 있는 동안만 확대']]){
      const label=el('label'),input=el('input'),copy=el('span');input.type='radio';input.name=name;input.value=value;input.onchange=()=>{if(input.checked)this.callbacks.onAimMode?.(value);};copy.append(el('strong',title),el('small',description));label.append(input,copy);choices.append(label);this.aimModeInputs.push(input);
    }
    fieldset.append(legend,help,choices);this.syncAimMode();return fieldset;
  }
  syncAimMode(){const current=this.callbacks.getAimMode?.()==='hold'?'hold':'toggle';for(const input of this.aimModeInputs||[])input.checked=input.value===current;}
  mapPicker(labelText){
    const label=el('label',labelText,'battle-map-picker'),select=el('select');
    select.name='mapId';
    for(const [id,title] of Object.entries(BATTLE_MAP_CHOICES)){const option=el('option',title);option.value=id;select.append(option);}
    select.value=this.callbacks.getMap?.()||'garden';
    select.onchange=()=>this.callbacks.onMap?.(select.value);
    label.append(select);return label;
  }
  showEntry({rooms=[],loading=false,error='',busy=false,canResume=false,resumeRoom}={}){
    this.externalBusy=busy;this.error=error;this.entryRooms=rooms;this.roomsLoading=loading;
    if(this.mount('entry',COPY.title)){
      const header=el('header',null,'battle-multi-header'),brand=el('div'),utilities=el('nav',null,'battle-multi-navigation');
      brand.append(el('span','동글스울 레인저 · FPS 배틀로얄','battle-multi-eyebrow battle-ui-note'),el('h2','함께 모여, 한 판.','battle-ui-title'));
      utilities.setAttribute('aria-label','게임 설정과 나가기');
      for(const [label,key]of [['설정','onSettings'],['동글스울으로','onExit']])if(this.callbacks[key]){const control=button(label,()=>this.callbacks[key]());control.prepend(battleUiIcon(key==='onSettings'?'settings':'exit'));utilities.append(control);}
      header.append(brand,utilities);this.root.append(header);
      const navigation=el('nav',null,'battle-multi-entry-navigation');navigation.setAttribute('aria-label','게임 화면');
      for(const destination of entryDestinations){const control=button(destination.label,()=>this.callbacks[destination.callback]?.());control.classList.add('battle-ui-choice');if(!destination.callback)control.setAttribute('aria-current','page');control.prepend(battleUiIcon(({플레이:'play','무기':'workshop',연습:'practice','경기 기록':'history'})[destination.label]));navigation.append(control);}this.root.append(navigation);
      const content=el('div',null,'battle-multi-entry-content');this.root.append(content);
      this.resumeButton=this.requestButton(COPY.resume,'resume',this.callbacks.onResume);this.resumeButton.classList.add('battle-multi-resume');content.append(this.resumeButton);
      const launch=el('div',null,'battle-multi-launch'),quick=el('section',null,'battle-multi-quick');
      const quickButton=button(COPY.quick,()=>this.openRoomBrowser());quickButton.dataset.request='open-browser';quickButton.classList.add('is-primary');quickButton.dataset.uiAction='primary';quickButton.setAttribute('aria-label',COPY.quick);
      const mascot=el('img',null,'battle-multi-mascot');mascot.src='/battle-assets/ui/match-mascot-a.png';mascot.alt='';mascot.width=170;mascot.height=180;mascot.decoding='async';
      const quickCopy=el('span',null,'battle-multi-quick-copy');quickCopy.append(el('strong',COPY.quick),el('span','함께할 방을 골라요'),el('small','맵과 인원을 확인하고 참가해요'));
      quickButton.replaceChildren(mascot,quickCopy);quick.append(quickButton);

      const create=button(COPY.create,()=>this.openCreate());create.dataset.request='open-create';create.classList.add('battle-multi-create');create.setAttribute('aria-label',COPY.create);
      const roomMascot=el('img',null,'battle-multi-mascot');roomMascot.src='/battle-assets/ui/create-room-mascot.png';roomMascot.alt='';roomMascot.decoding='async';
      const roomCopy=el('span',null,'battle-multi-quick-copy');roomCopy.append(el('strong',COPY.create),el('span','친구와 함께 · 내 대기실'),el('small','맵과 팀을 골라 시작해요'));
      create.replaceChildren(roomMascot,roomCopy);
      launch.append(quick,create);content.append(launch);
      const gallery=el('section');content.append(gallery);
      const galleryRoot=this.root;gallery.textContent='무기 컬렉션 준비 중…';
      void import('./battleWeaponGallery.js').then(({createWeaponGallery})=>{
        if(!this.disposed&&this.entryRoot===galleryRoot)this.galleryDispose=createWeaponGallery(gallery,{motionEnabled:()=>this.callbacks.getMotionEnabled?.()!==false});
      }).catch(()=>{if(gallery.isConnected)gallery.textContent='무기 컬렉션을 불러오지 못했어요. 무기 탭에서 다시 확인해 주세요.';});
      this.errorNode=el('p',null,'battle-multi-error');this.entryErrorNode=this.errorNode;this.errorNode.setAttribute('role','alert');content.append(this.errorNode);
      this.focusFirst();
    }
    this.resumeButton.hidden=!(canResume||resumeRoom);text(this.resumeButton,resumeRoom?.phase==='finished'?'지난 경기 결과 보기':COPY.resume);this.syncAimMode();
    this.renderRoomBrowser();this.syncBusy();this.syncError();
  }
  openRoomBrowser(){
    if(this.pending.size||this.externalBusy||this.roomBrowser)return;
    const d=this.openDialog('매칭 찾기','목록에서 방을 선택하고 참가해 주세요.');d.element.classList.add('battle-room-browser');
    const filters=el('div',null,'battle-room-filters'),nameLabel=el('label','방 이름'),name=el('input');name.type='search';name.placeholder='방 이름 검색';nameLabel.append(name);
    const makeSelect=(label,choices)=>{const field=el('label',label),select=el('select');select.setAttribute('aria-label',label);for(const [value,title]of choices){const option=el('option',title);option.value=value;select.append(option);}field.append(select);filters.append(field);return select;};
    filters.append(nameLabel);
    const map=makeSelect('맵',[['','모든 맵'],...Object.entries(BATTLE_MAP_CHOICES)]),mode=makeSelect('경기 방식',[['','전체'],['team','2팀전'],['solo','개인전']]);
    const vacantLabel=el('label',null,'battle-multi-check'),vacant=el('input');vacant.type='checkbox';vacantLabel.append(vacant,el('span','빈자리만'));filters.append(vacantLabel,this.requestButton(COPY.refresh,'refresh',async()=>{this.roomsLoading=true;this.renderRoomBrowser();try{await this.callbacks.onRefresh?.();}finally{this.roomsLoading=false;this.renderRoomBrowser();}}));
    const count=el('p',null,'battle-room-count');count.setAttribute('role','status');
    const split=el('div',null,'battle-room-split'),list=el('div',null,'battle-room-list'),table=el('table'),head=el('thead'),headRow=el('tr'),body=el('tbody');
    table.setAttribute('role','grid');table.setAttribute('aria-label','참가할 대기실');
    for(const title of ['방 이름','맵','방식','인원','상태']){const cell=el('th',title);cell.scope='col';headRow.append(cell);}head.append(headRow);table.append(head,body);
    const empty=el('p',null,'battle-multi-empty');list.append(table,empty);
    const detail=el('aside',null,'battle-room-detail'),preview=el('canvas'),title=el('h4'),meta=el('dl'),hint=el('p');preview.width=preview.height=280;preview.setAttribute('role','img');
    const join=this.requestButton('방 참가','join-room',async()=>{const browser=this.roomBrowser,room=browser?.rooms.find(room=>room.id===browser.selected);if(!room||room.count>=room.capacity||this.roomsLoading)return;await this.callbacks.onJoinRoom?.(room.id);this.closeDialog(d,{force:true});});join.classList.add('is-primary');
    detail.append(preview,title,meta,hint,join);split.append(list,detail);d.body.append(filters,count,split);if(this.callbacks.onJoinCode)d.footer.append(button('초대 코드로 참가',()=>this.openJoin()));d.footer.append(button('닫기',()=>this.closeDialog(d)));
    this.roomBrowser={dialog:d,name,map,mode,vacant,count,body,empty,detail,preview,title,meta,hint,join,rows:new Map(),rooms:[],selected:null};
    name.oninput=()=>this.renderRoomBrowser();for(const control of [map,mode,vacant])control.onchange=()=>this.renderRoomBrowser();
    this.renderRoomBrowser();this.syncBusy();name.focus();
    void this.run('refresh',this.callbacks.onRefresh);
  }
  renderRoomBrowser(){
    const b=this.roomBrowser;if(!b)return;
    const rooms=filterBattleRooms(this.entryRooms,{name:b.name.value,mapId:b.map.value,gameMode:b.mode.value,vacancies:b.vacant.checked}),ids=new Set(rooms.map(room=>room.id));
    const focused=document.activeElement,focusedRow=b.body.contains(focused),removed=b.selected&&!ids.has(b.selected);b.rooms=rooms;
    if(!ids.has(b.selected))b.selected=rooms[0]?.id||null;
    for(const [id,row]of b.rows)if(!ids.has(id)){row.remove();b.rows.delete(id);}
    for(const room of rooms){
      let row=b.rows.get(room.id);
      if(!row){row=el('tr');row.dataset.roomRow=room.id;for(let i=0;i<5;i++)row.append(el('td'));row.onclick=()=>{b.selected=room.id;this.renderRoomBrowser();};row.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();row.click();if(event.key==='Enter')b.join.click();}};b.rows.set(room.id,row);}
      [room.name,BATTLE_FPS_MAPS[room.mapId||'classic']||'맵 확인 중',room.gameMode==='team'?'2팀전':'개인전',`${room.count}/${room.capacity}`,room.count>=room.capacity?'정원 가득':'참가 가능'].forEach((value,index)=>text(row.children[index],value));
      row.setAttribute('aria-selected',String(room.id===b.selected));row.tabIndex=room.id===b.selected?0:-1;
      const index=rooms.indexOf(room);if(b.body.children[index]!==row)b.body.insertBefore(row,b.body.children[index]||null);
    }
    text(b.count,this.roomsLoading?'대기실을 확인하고 있어요.':`대기실 ${rooms.length}개`);b.empty.hidden=!!rooms.length;
    text(b.empty,this.roomsLoading?'방 목록을 불러오는 중입니다.':this.error?'방 목록을 불러오지 못했어요. 새로고침해 주세요.':'조건에 맞는 방이 없어요. 검색 조건을 바꾸거나 방을 만들어 주세요.');
    const room=rooms.find(room=>room.id===b.selected);b.preview.hidden=!room;b.meta.hidden=!room;
    text(b.title,room?.name||'방을 선택해 주세요.');text(b.hint,removed?'선택한 방이 목록에서 사라졌어요. 참가할 방을 다시 확인해 주세요.':room?(room.count>=room.capacity?'빈자리가 생기면 참가할 수 있어요.':'모두 준비하면 방장이 경기를 시작해요.'):'왼쪽 목록에 참가 가능한 방이 표시됩니다.');
    if(room){const mapId=room.mapId||'classic';b.meta.replaceChildren();for(const [label,value]of [['맵',BATTLE_FPS_MAPS[mapId]||mapId],['경기 방식',room.gameMode==='team'?'2팀전':'개인전'],['참가 인원',`${room.count} / ${room.capacity}명`]])b.meta.append(el('dt',label),el('dd',value));if(b.preview.dataset.map!==mapId){b.preview.dataset.map=mapId;void this.drawRoomMap(b,mapId);}}
    b.join.dataset.unavailable=String(!room||room.count>=room.capacity||this.roomsLoading);b.join.disabled=b.join.dataset.unavailable==='true'||this.pending.size>0||this.externalBusy;
    text(b.dialog.message,this.error||'');
    if(focusedRow&&document.activeElement!==focused)(focused.isConnected?focused:b.rows.get(b.selected)||b.name).focus({preventScroll:true});
  }
  async drawRoomMap(browser,mapId){
    const {getFpsMap}=await import('../fps/maps.js');if(this.roomBrowser!==browser||browser.preview.dataset.map!==mapId)return;
    const map=getFpsMap(mapId),canvas=browser.preview,ctx=canvas.getContext('2d');if(!map||!ctx)return;
    canvas.setAttribute('aria-label',map.label+' 맵 배치 · 위에서 보기');
    const {minX,maxX,minZ,maxZ}=map.bounds,scale=256/Math.max(maxX-minX,maxZ-minZ),x=v=>12+(v-minX)*scale,z=v=>12+(v-minZ)*scale;
    ctx.fillStyle='#e9ebe7';ctx.fillRect(0,0,280,280);
    for(const water of map.scenery?.water||[]){ctx.fillStyle='#abc3ca';ctx.fillRect(x(water.x-water.width/2),z(water.z-water.depth/2),water.width*scale,water.depth*scale);}
    for(const solid of map.solids){if(['ground','tree','hill'].includes(solid.kind)||solid.boundary)continue;ctx.fillStyle=solid.destructible?'#b4a18b':'#71837c';ctx.fillRect(x(solid.x-solid.width/2),z(solid.z-solid.depth/2),Math.max(1,solid.width*scale),Math.max(1,solid.depth*scale));}
    ctx.fillStyle='#364b43';ctx.font='12px sans-serif';ctx.fillText('N ↑',12,18);ctx.fillText(`${map.size} m`,222,271);
  }
  showLobby(room,{connection='online',error='',busy=false,messages=[]}={}){
    if(!this.entryRoot?.isConnected)this.showEntry({rooms:[]});
    this.externalBusy=busy;this.error=error;this.model=battleLobbyModel(room,connection);const m=this.model;
    if(this.mount('lobby:'+m.id,'멀티플레이 대기실')){
      const header=el('header',null,'battle-multi-header'),name=el('div'),navigation=el('nav',null,'battle-multi-navigation');this.roomName=el('h2',null,'battle-ui-title');this.roomMeta=el('p',null,'battle-multi-lobby-meta battle-ui-note');name.append(this.roomMeta,this.roomName);
      this.connectionLabel=el('strong',null,'battle-multi-connection-chip');this.connectionLabel.setAttribute('role','status');navigation.setAttribute('aria-label','대기실 이동');navigation.append(this.connectionLabel,button('방 목록으로',()=>this.askLeave(),'battle-multi-back'));header.append(name,navigation);this.root.append(header);
      const content=el('div',null,'battle-multi-content');this.root.append(content);
      this.connectionNode=el('div',null,'battle-multi-connection');this.connectionDetail=el('span');this.reconnectButton=this.requestButton(COPY.retry,'reconnect',this.callbacks.onReconnect);this.connectionNode.append(this.connectionDetail,this.reconnectButton);this.connectionNode.setAttribute('role','status');content.append(this.connectionNode);
      const split=el('div',null,'battle-multi-lobby-split'),participants=el('section'),aside=el('aside',null,'battle-multi-lobby-aside');
      const rosterHead=el('div',null,'battle-multi-section-head');this.rosterCount=el('h3');this.readyCount=el('p');rosterHead.append(this.rosterCount,this.readyCount);this.roster=el('ol',null,'battle-multi-roster');
      this.fillNode=el('div',null,'battle-multi-ai-fill');this.fillNode.setAttribute('role','group');this.fillNode.setAttribute('aria-label','친구 초대하기');this.fillLess=button('−',()=>this.callbacks.onAiFill?.(this.model.aiFill-1));this.fillLess.setAttribute('aria-label','초대할 친구 한 명 줄이기');this.fillValue=el('strong');this.fillMore=button('+',()=>this.callbacks.onAiFill?.(this.model.aiFill+1));this.fillMore.setAttribute('aria-label','초대할 친구 한 명 늘리기');this.fillNode.append(el('span','친구 초대하기'),this.fillLess,this.fillValue,this.fillMore);
      participants.append(rosterHead,this.fillNode,this.roster);
      this.codeRegion=el('section',null,'battle-ui-panel battle-multi-invite-card');const inviteHead=el('div',null,'battle-multi-invite-head'),inviteIcon=el('img'),inviteCopy=el('div');inviteIcon.src='/battle-assets/ui/ranger-invite-icon-v1.png';inviteIcon.alt='';inviteIcon.width=inviteIcon.height=52;inviteCopy.append(el('h3','친구 초대하기'),el('p','친구에게 아래 코드를 알려주세요.'));inviteHead.append(inviteIcon,inviteCopy);
      const code=el('div',null,'battle-multi-code');this.codeInput=el('input');this.codeInput.readOnly=true;this.codeInput.setAttribute('aria-label','초대 코드');this.copyButton=button(COPY.copy,()=>void this.copyCode());code.append(this.codeInput,this.copyButton);this.codeRegion.append(inviteHead,code);
      this.chatRegion=el('section',null,'battle-floating-chat open');this.chatRegion.setAttribute('aria-label','대기실 채팅');this.chatHead=el('div',null,'chat-history-heading');const closeChat=el('button',null,'chat-close');closeChat.type='button';closeChat.setAttribute('aria-label','채팅 닫기');closeChat.title='채팅 닫기 (Esc)';closeChat.append(chatIcon('M5 5 L15 15 M15 5 L5 15'));closeChat.onclick=()=>this.setChatOpen(false);this.chatHead.append(el('span','대기실 채팅 · 같은 방 친구에게만 보여요'),closeChat);this.chatLog=el('ul',null,'chat-log');this.chatLog.setAttribute('role','log');this.chatLog.setAttribute('aria-live','polite');this.chatLog.setAttribute('aria-label','대기실 채팅 내용');
      this.chatForm=el('form',null,'chat-input pill');this.chatInput=el('input');this.chatInput.type='text';this.chatInput.autocomplete='off';this.chatInput.spellcheck=false;this.chatInput.maxLength=160;this.chatInput.placeholder='같은 방 친구에게 말하기 (Enter 보내기)';this.chatInput.setAttribute('aria-label','대기실 메시지');this.chatSend=el('button',null,'chat-send-btn');this.chatSend.type='submit';this.chatSend.setAttribute('aria-label','보내기');this.chatSend.title='보내기';this.chatSend.append(chatIcon('M3 10 L16 4 L12 17 L10 11 Z'));this.chatForm.onsubmit=event=>{event.preventDefault();const value=Array.from(this.chatInput.value.trim()).slice(0,80).join('');if(!value||this.chatInput.disabled)return;this.callbacks.onChat?.(value);this.chatInput.value='';};this.chatForm.append(this.chatInput,this.chatSend);this.chatBar=el('div',null,'chat-bar');this.chatToggle=el('button','💬 채팅 ','pill btn-pill');this.chatToggle.type='button';this.chatToggle.append(el('small','Enter'));this.chatToggle.onclick=()=>this.setChatOpen(true);this.chatBar.append(this.chatToggle);this.chatBar.hidden=true;this.chatRegion.append(this.chatHead,this.chatLog,this.chatForm,this.chatBar);
      aside.append(this.codeRegion);split.append(participants,aside);content.append(split);
      this.chatRegion.onkeydown=event=>{event.stopPropagation();if(event.isComposing)return;if(event.key==='Escape'){event.preventDefault();this.setChatOpen(false);return;}this.navigate(event,this.host);};this.host.append(this.chatRegion);
      this.errorNode=el('p',null,'battle-multi-error');this.errorNode.setAttribute('role','alert');content.append(this.errorNode);
      const actions=el('footer',null,'battle-multi-footer'),waitCopy=el('div',null,'battle-multi-wait-copy'),actionNav=el('nav',null,'battle-multi-lobby-actions');actionNav.setAttribute('aria-label','대기실 준비와 나가기');this.startReason=el('p',null,'battle-multi-start-reason');this.startReason.setAttribute('role','status');this.startHelp=el('p',null,'battle-multi-start-help');waitCopy.append(this.startReason,this.startHelp);this.leaveButton=button(COPY.leave,()=>this.askLeave(),'is-quiet');
      this.readyButton=this.requestButton(COPY.ready,'ready',()=>this.callbacks.onReady?.(!this.model.me?.ready));this.readyButton.classList.add('battle-ui-choice');
      this.startButton=this.requestButton(COPY.start,'start',this.callbacks.onStart);this.startButton.classList.add('is-primary');this.startButton.dataset.uiAction='primary';actionNav.append(this.leaveButton,this.readyButton,this.startButton);actions.append(waitCopy,actionNav);this.root.append(actions);this.focusFirst();
    }
    const mapLabel=BATTLE_FPS_MAPS[room.mapId];
    text(this.roomName,m.name);text(this.roomMeta,`동글스울 레인저 · ${m.custom?(m.visibility==='private'?'초대 전용 대기실':'공개 대기실'):'빠른 매칭 대기실'} · ${m.gameMode==='team'?'2팀전':'개인전'} · ${m.minPlayers}~${m.capacity}명${mapLabel?' · '+mapLabel:''}`);this.syncAimMode();
    this.codeRegion.hidden=!m.code;if(this.codeInput.value!==m.code)this.codeInput.value=m.code;
    const status=battleConnectionCopy(connection,m.graceSeconds);this.connectionNode.dataset.connection=status.kind;this.connectionLabel.dataset.connection=status.kind;this.connectionNode.hidden=status.kind==='online';text(this.connectionLabel,`${status.label} · ${m.connected}/${m.capacity}명`);text(this.connectionDetail,status.detail);this.reconnectButton.hidden=status.kind!=='offline';
    this.roster.dataset.mode=m.gameMode;this.roster.setAttribute('aria-label',m.gameMode==='team'?'레드팀과 블루팀 참가자':'함께할 레인저');
    text(this.rosterCount,m.gameMode==='team'?`레드팀 vs 블루팀 · ${m.players.length}/${m.capacity}명`:`함께할 레인저 ${m.players.length}/${m.capacity}`);text(this.readyCount,`준비 ${m.ready}/${m.players.length}명`);
    text(this.startHelp,`최소 ${m.minPlayers}명이 모이고 모두 준비하면 방장이 시작할 수 있어요.`);
    this.fillNode.hidden=!m.waiting;text(this.fillValue,`${m.aiFill}명`);this.fillLess.hidden=this.fillMore.hidden=!m.isHost;this.fillLess.disabled=!m.isOnline||m.aiFill<=0;this.fillMore.disabled=!m.isOnline||m.aiFill>=m.maxAiFill;
    this.chatRegion.hidden=!m.waiting;
    this.renderPlayers(m);this.renderChat(messages);this.chatInput.disabled=!m.isOnline||!m.waiting||busy;this.chatSend.disabled=this.chatInput.disabled;text(this.startReason,m.startReason);this.readyButton.hidden=false;this.readyButton.dataset.unavailable=String(!m.canReady);text(this.readyButton,m.me?.ready?COPY.unready:COPY.ready);this.readyButton.setAttribute('aria-pressed',String(!!m.me?.ready));
    this.readyButton.classList.toggle('is-primary',!m.me?.ready);this.readyButton.dataset.uiAction=m.me?.ready?'secondary':'primary';
    this.startButton.hidden=!m.isHost;this.startButton.dataset.unavailable=String(!m.canStart);text(this.startButton,m.waiting?COPY.start:'경기 준비 중');this.syncBusy();this.syncError();
  }
  renderPlayers(m){
    const ids=new Set(m.players.map(p=>p.id));for(const [id,row]of this.playerRows)if(!ids.has(id)){row.element.remove();this.playerRows.delete(id);}
    for(const p of m.players){let row=this.playerRows.get(p.id);if(!row){const item=el('li'),avatar=el('canvas',null,'battle-multi-avatar'),copy=el('div'),name=el('strong'),role=el('span',null,'battle-multi-role'),status=el('span',null,'battle-multi-player-status'),team=el('select',null,'battle-multi-team');team.setAttribute('aria-label','내 팀 선택');for(const [value,label]of [[1,'블루팀'],[2,'레드팀']]){const option=el('option',label);option.value=String(value);team.append(option);}team.onchange=()=>this.callbacks.onTeam?.(Number(team.value));avatar.width=avatar.height=128;avatar.setAttribute('aria-hidden','true');copy.append(name,role);item.append(avatar,copy,status,team);row={element:item,avatar,name,role,status,team};this.playerRows.set(p.id,row);this.roster.append(item);}
      const look=JSON.stringify(p.look||{});if(row.look!==look){row.look=look;drawPortrait(p.look,row.avatar);const face=avatarFace(p.look);const paint=url=>{if(!url||this.disposed||this.playerRows.get(p.id)!==row||row.look!==look)return;const image=new Image();image.onload=()=>{if(this.playerRows.get(p.id)===row&&row.look===look&&!this.disposed){const ctx=row.avatar.getContext('2d');ctx.clearRect(0,0,128,128);ctx.drawImage(image,0,0,128,128);}};image.src=url;};if(face){paint(face.url);void face.ready.then(paint);}}text(row.name,p.name);if(row.name.title!==(p.name??''))row.name.title=p.name??'';
      text(row.role,[p.id===m.you?'나':'',p.id===m.host&&!p.bot?'방장':'',m.gameMode==='team'&&p.team?(Number(p.team)===1?'블루팀':Number(p.team)===2?'레드팀':`${p.team}팀`):''].filter(Boolean).join(' · '));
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
  setChatOpen(open){
    this.chatRegion.classList.toggle('open',open);this.chatHead.hidden=this.chatForm.hidden=!open;this.chatBar.hidden=open;this.chatLog.scrollTop=this.chatLog.scrollHeight;(open?this.chatInput:this.chatToggle).focus({preventScroll:true});
  }
  renderChat(messages=[]){
    if(!this.chatLog)return;const rows=messages.slice(-50),signature=rows.map(message=>`${message.id}:${message.at}:${message.text}`).join('\n');if(signature===this.chatSignature)return;this.chatSignature=signature;
    const follow=this.chatLog.scrollHeight-this.chatLog.scrollTop-this.chatLog.clientHeight<24,current=[...this.chatLog.querySelectorAll('.battle-multi-chat-message')];
    if(!rows.length){this.chatLog.replaceChildren(el('li','아직 채팅이 없어요. 친구에게 인사를 건네 보세요.','chat-history-empty'));}
    else{const keys=rows.map(message=>`${message.id}:${message.at}:${message.text}`);let drop=0;while(drop<=current.length&&!current.slice(drop).every((node,index)=>node.dataset.key===keys[index]))drop++;const kept=current.length-drop;
      if(drop<=current.length&&kept<=rows.length){this.chatLog.querySelector('.chat-history-empty')?.remove();for(let index=0;index<drop;index++)this.chatLog.firstElementChild?.remove();for(const message of rows.slice(kept))this.chatLog.append(this.chatMessage(message));}
      else this.chatLog.replaceChildren(...rows.map(message=>this.chatMessage(message)));}
    if(follow)queueMicrotask(()=>{if(this.chatLog?.isConnected)this.chatLog.scrollTop=this.chatLog.scrollHeight;});
  }
  chatMessage(message){const row=el('li',null,'battle-multi-chat-message');row.classList.toggle('mine',message.id===this.model?.you);row.dataset.key=`${message.id}:${message.at}:${message.text}`;const say=el('span',null,'chat-say');say.append(el('b',message.name||'레인저'),document.createTextNode(message.text||''));row.append(say);return row;}
  openDialog(title,description){
    const dialog=el('dialog',null,'battle-ui battle-ui-panel battle-multi-dialog'),heading=el('h3',title,'battle-ui-title'),desc=el('p',description,'battle-ui-body'),body=el('div',null,'battle-multi-dialog-body'),message=el('p',null,'battle-multi-error'),status=el('p',null,'battle-multi-request'),footer=el('footer',null,'battle-multi-actions');
    const label='battle-multi-dialog-'+Math.random().toString(36).slice(2);heading.id=label;dialog.setAttribute('aria-labelledby',label);message.setAttribute('role','alert');status.setAttribute('role','status');status.hidden=true;dialog.append(heading,desc,body,message,status,footer);const restore=document.activeElement;
    const entry={element:dialog,body,message,status,footer,restore};this.dialogs.push(entry);this.host.append(dialog);
    dialog.oncancel=event=>{event.preventDefault();this.closeDialog(entry);};dialog.onkeydown=event=>{event.stopPropagation();this.navigate(event,dialog);};dialog.showModal();return entry;
  }
  closeDialog(entry=this.dialogs.at(-1),{force=false}={}){if(!entry||!this.dialogs.includes(entry))return;if(!force&&(this.pending.size||this.externalBusy)){entry.status.hidden=false;text(entry.status,'요청을 처리하고 있어요. 잠시 기다려 주세요.');return;}this.dialogs=this.dialogs.filter(v=>v!==entry);if(this.roomBrowser?.dialog===entry)this.roomBrowser=null;entry.element.close();entry.element.remove();if(entry.restore?.isConnected){if(entry.restore.disabled)this.dialogRestore=entry.restore;else entry.restore.focus({preventScroll:true});}}
  closeDialogs(){for(const entry of [...this.dialogs].reverse())this.closeDialog(entry,{force:true});}
  handleEscape(){if(!this.dialogs.length)return false;this.closeDialog();return true;}
  openCreate(){
    if(this.pending.size||this.externalBusy)return;const d=this.openDialog(COPY.create,'방장이 모두의 준비를 확인하고 시작합니다.'),nameLabel=el('label','방 이름'),name=el('input');name.name='roomName';name.maxLength=32;name.value='동글스울 한 판';name.autocomplete='off';nameLabel.append(name);
    const modeLabel=el('label','경기 방식'),mode=el('select');for(const [value,label]of [['solo','개인전 · 마지막 한 명'],['team','팀전·협동해서 전투']]){const option=el('option',label);option.value=value;mode.append(option);}modeLabel.append(mode);
    const privacy=el('label',null,'battle-multi-check'),privateInput=el('input');privateInput.type='checkbox';privacy.append(privateInput,el('span','초대 코드로만 참가'));d.body.append(nameLabel,modeLabel,privacy);
    const picker=this.callbacks.onMap&&this.mapPicker('경기장');
    if(picker)d.body.insertBefore(picker,privacy);
    const create=this.requestButton(COPY.create,'create',async()=>{const value=name.value.trim();if(!value){text(d.message,'방 이름을 입력해 주세요.');return;}const ok=await this.callbacks.onCreateRoom?.({name:value,visibility:privateInput.checked?'private':'public',gameMode:mode.value,...(picker?{mapId:picker.querySelector('select').value}:{})});if(ok!==false)this.closeDialog(d,{force:true});});
    create.dataset.uiAction='primary';create.prepend(battleUiIcon('party'));d.footer.append(button('취소',()=>this.closeDialog(d)),create);name.focus();name.select();
  }
  openJoin(){
    if(this.pending.size||this.externalBusy)return;const d=this.openDialog(COPY.join,'친구에게 받은 6자리 초대 코드를 입력해 주세요.'),label=el('label','초대 코드'),input=el('input');input.name='joinCode';input.maxLength=12;input.autocomplete='off';input.autocapitalize='characters';input.spellcheck=false;input.placeholder='ABC234';label.append(input);d.body.append(label);
    const submit=async()=>{const code=normalizeBattleJoinCode(input.value);input.value=code;if(!validBattleJoinCode(code)){text(d.message,'초대 코드는 6자리입니다. I, O, 0, 1은 사용하지 않아요.');input.focus();return;}const ok=await this.run('join-code',this.callbacks.onJoinCode,code);if(ok)this.closeDialog(d,{force:true});};
    const join=button('참가',()=>void submit(),'is-primary');join.prepend(battleUiIcon('party'));join.dataset.request='join-code';d.footer.append(button('취소',()=>this.closeDialog(d)),join);input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();void submit();}};input.focus();
  }
  askLeave(){const d=this.openDialog('대기실에서 나갈까요?','다시 참가하려면 방 목록이나 초대 코드를 이용할 수 있어요.'),leave=button(COPY.leave,async()=>{if(await this.run('leave',this.callbacks.onLeave)){this.closeDialog(d,{force:true});if(this.screen==='entry'){this.root.querySelector('[data-request=open-browser]')?.focus();this.openRoomBrowser();}}});leave.dataset.request='leave';d.footer.append(button('계속 기다리기',()=>this.closeDialog(d)),leave);this.focusFirst(d.element);}
  async copyCode(){
    try{if(!globalThis.navigator?.clipboard?.writeText)throw Error('clipboard unavailable');await navigator.clipboard.writeText(this.codeInput.value);text(this.copyButton,'복사됨');clearTimeout(this.copyTimer);this.copyTimer=setTimeout(()=>{if(!this.disposed)text(this.copyButton,COPY.copy);},1500);}
    catch{this.codeInput.focus();this.codeInput.select();this.error='초대 코드를 선택했어요. 복사해서 친구에게 보내 주세요.';this.syncError();}
  }
  navigate(event,root){
    if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey)return;
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation?.();if(this.dialogs.length)this.closeDialog();else if(this.screen?.startsWith('lobby'))this.leaveButton?.focus();else (this.callbacks.onEntryEscape||this.callbacks.onBack)?.();return;}
    const row=(event.target?.closest?.('[data-room-row]')||document.activeElement?.closest?.('[data-room-row]'));
    if(row&&['ArrowDown','ArrowUp'].includes(event.key)){
      event.preventDefault();const rows=[...root.querySelectorAll('[data-room-row]')],next=rows[(rows.indexOf(row)+(event.key==='ArrowDown'?1:-1)+rows.length)%rows.length];next?.click();next?.focus();return;
    }
    const list=controls(root);if(!list.length)return;const current=list.indexOf(document.activeElement);
    if(event.key==='Tab'){event.preventDefault();list[(current+(event.shiftKey?-1:1)+list.length)%list.length].focus();return;}
    if(['INPUT','TEXTAREA','SELECT'].includes(event.target?.tagName))return;
    const direction=['ArrowDown','ArrowRight'].includes(event.key)?1:['ArrowUp','ArrowLeft'].includes(event.key)?-1:0;
    if(direction){event.preventDefault();list[(current+direction+list.length)%list.length].focus();}
  }
  watchGamepad(){
    if(this.padFrame||this.disposed||!globalThis.navigator?.getGamepads)return;
    const poll=now=>{this.padFrame=null;if(this.disposed||!this.root?.isConnected)return;const pads=[...navigator.getGamepads()].filter(Boolean);if(!pads.length)return;
      const pad=pads[0],root=this.dialogs.at(-1)?.element||(this.screen?.startsWith('lobby:')?this.host:this.root),buttons=pad.buttons||[],signals={down:buttons[13]?.pressed||pad.axes?.[1]>.65,right:buttons[15]?.pressed||pad.axes?.[0]>.65,up:buttons[12]?.pressed||pad.axes?.[1]<-.65,left:buttons[14]?.pressed||pad.axes?.[0]<-.65,confirm:buttons[0]?.pressed,back:buttons[1]?.pressed};
      for(const [key,pressed]of Object.entries(signals)){if(!pressed){this.padHeld.delete(key);continue;}const last=this.padHeld.get(key);if(last!=null&&(key==='confirm'||key==='back'||now-last<220))continue;this.padHeld.set(key,now);if(key==='confirm'){if(!root.contains(document.activeElement))this.focusFirst(root);else document.activeElement.click?.();}else if(key==='back')this.navigate({key:'Escape',preventDefault(){},target:root},root);else this.navigate({key:({up:'ArrowUp',down:'ArrowDown',left:'ArrowLeft',right:'ArrowRight'})[key],preventDefault(){},target:root},root);}
      this.padFrame=requestAnimationFrame(poll);
    };this.padFrame=requestAnimationFrame(poll);
  }
  dispose(){this.disposed=true;this.galleryDispose?.();this.galleryDispose=null;this.closeDialogs();this.lobbyDialog?.remove();this.chatRegion?.remove();this.entryRoot?.remove();clearTimeout(this.copyTimer);if(this.padFrame)cancelAnimationFrame(this.padFrame);globalThis.removeEventListener?.('gamepadconnected',this.onPadConnected);this.root?.remove();if(this.savedFocus?.isConnected)this.savedFocus.focus({preventScroll:true});}
}
