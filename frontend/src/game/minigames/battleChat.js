import { chatKey, mergeChat } from '../chatLines.js';
const element=(tag,text,cls)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node;};

export function battleChatMode(room){
  if(!room||room.practice)return {enabled:false,scope:'off',label:'채팅 없음',hint:'연습 경기에서는 채팅을 사용하지 않아요.'};
  if(room.phase==='waiting')return {enabled:true,scope:'all',label:'전체 채팅',hint:'같은 방 참가자 모두에게 보여요.'};
  return {enabled:false,scope:'off',label:'채팅 꺼짐',hint:'채팅은 대기실에서 이용할 수 있어요.'};
}

/** 게임방 채팅 창 (배틀로얄 · 멀티 축구). label = 창 이름, mode(room,me) = 지금 쓸 수 있는지 · 제목 · 안내,
 *  passKeyUp = 손을 뗀 키는 게임에 그대로 보냄 (채팅 열기 전에 누르던 이동 키가 눌린 채로 남지 않게) */
export class BattleChat {
  constructor(send,{onFocus,onDone,label='배틀로얄 채팅',mode=battleChatMode,passKeyUp=false}={}){
    this.send=send;this.onFocus=onFocus;this.onDone=onDone;this.mode=mode;this.messages=new Map();this.roomId=null;
    this.root=element('section',null,'battle-ui battle-ui-panel battle-chat');this.root.setAttribute('aria-label',label);
    const header=element('header'),title=element('strong','전체 채팅'),hint=element('small');title.classList.add('battle-ui-title');hint.classList.add('battle-ui-note');header.append(title,hint);this.title=title;this.hint=hint;
    this.list=element('ol',null,'battle-chat-messages');this.list.setAttribute('aria-live','polite');
    this.form=element('form',null,'battle-chat-form');this.input=element('input');this.input.type='text';this.input.maxLength=80;this.input.autocomplete='off';this.input.placeholder='메시지 입력';this.input.setAttribute('aria-label','채팅 메시지');
    this.button=element('button','보내기');this.button.type='submit';this.button.classList.add('battle-ui-button');this.button.dataset.uiAction='primary';this.form.append(this.input,this.button);this.root.append(header,this.list,this.form);
    this.form.onsubmit=event=>{event.preventDefault();const text=this.input.value.trim();if(!text||this.input.disabled)return;this.send?.(text);this.input.value='';this.input.blur();this.onDone?.();};
    this.input.onfocus=()=>this.onFocus?.();this.input.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();this.input.blur();this.onDone?.();}};
    for(const event of passKeyUp?['keydown','pointerdown']:['keydown','keyup','pointerdown'])this.root.addEventListener(event,value=>value.stopPropagation());
  }
  reset(){this.roomId=null;this.room=null;this.me=null;this.messages.clear();this.root.remove();this.renderMessages();}
  setContext(room,me){
    if(room?.id!==this.roomId){this.roomId=room?.id||null;this.messages.clear();this.renderMessages();}
    this.room=room;this.me=me;const mode=this.mode(room,me);this.root.hidden=this.mode===battleChatMode&&!mode.enabled;this.root.dataset.scope=mode.scope;this.title.textContent=mode.label;this.hint.textContent=mode.hint;this.input.disabled=!mode.enabled;this.button.disabled=!mode.enabled;this.input.placeholder=mode.enabled?'메시지 입력':'현재 채팅을 사용할 수 없어요';
  }
  accept(event){
    if(event?.t==='chat-history'){this.messages.clear();for(const message of event.messages||[])this.add(message);}
    if(event?.t==='chat')this.add(event.message||event);
    this.renderMessages();
  }
  add(message){if(message?.id==null&&message?.seq==null)return;this.messages=new Map(mergeChat([...this.messages.values()],[message],30).map(line=>[chatKey(line),line]));}
  focus(){if(this.input.disabled||!this.root.isConnected)return false;this.onFocus?.();this.input.focus();return true;}
  mount(host,room=this.room,me=this.me){if(!host)return;this.setContext(room,me);if(this.root.parentElement!==host)host.append(this.root);this.renderMessages();}
  renderMessages(){
    const rows=[...this.messages.values()].slice(-30);this.list.replaceChildren(...rows.map(message=>{const row=element('li');row.dataset.scope=message.scope||'all';const sender=element('strong',message.sender||message.name||'참가자'),text=element('span',message.text||'');row.append(sender,text);return row;}));this.list.scrollTop=this.list.scrollHeight;
  }
}
