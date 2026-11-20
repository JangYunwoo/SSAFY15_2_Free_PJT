import { i18n } from '../i18n.js';

/** How many of my words may wait for an answer at once (the server allows the same). */
export const MAX_AWAITING = 6;
/** If a reply never arrives (agent left, server restart), the typing line clears this long after it was due. */
const TYPING_GRACE_MS = 15000;
const SESSION_LOST = ['SESSION_EXPIRED','AGENT_NOT_NEAR','NOT_ON_ISLAND','AGENT_NOT_FOUND','CHAT_NOT_ALLOWED','SPACE_NOT_ALLOWED'];
/** Failures said in the resident's own voice (it is on its way). Every other failure is technical: developer log only, never a chat line. */
const IN_CHARACTER = ['AGENT_MOVING','AGENT_HANDOFF'];
const escapeName = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function isAgentAddress(text, names = []) {
  return /^\s*@?[가-힣]{2,5}(?:아|야|님|씨)(?=$|[\s,，!?？~.:])/u.test(text)
    || names.some(name => new RegExp(`^\\s*@?${escapeName(name)}(?:아|야|님|씨)?(?=$|[\\s,，!?？~.:])`, 'u').test(text));
}
/** Developer diagnostics for a failure the chat does not show (the real cause stays visible in the console). */
export function diagnose(where, e) { console.warn(`AI 대화 ${where} 실패`, e?.code || e?.status || '', e?.message || e); }

/**
 * Explicit target, request epoch and bounded transcript. No game actions are dispatched here.
 * The chat log itself comes from the server broadcast, so my line and the agent's reply appear for me
 * at the same moment as for everyone nearby. This client only tracks which of my words still await a reply
 * (the "입력 중…" line) and posts private notices into my own chat log, once each.
 */
export class AgentConversationClient {
  constructor({ call, emit, id, account = () => null, notify = () => {}, notice = () => {}, setTimer = (fn, ms) => setTimeout(fn, ms) }) {
    Object.assign(this, { call, emit, id, account, notify, notice, setTimer }); this.epoch = 0; this.state = null; this.announced = new Set();
  }
  update(value) { this.state = value; this.emit(value); }
  /**
   * A private line in my chat log, spoken as the agent. A status notice (polling, keepalive) is never posted twice in one
   * conversation; the answer to something I just did (again: a failed message or cancel) is posted every time, or a repeat
   * of the same failure would look like no answer at all.
   */
  announce(text, { again = false } = {}) {
    const s=this.state;
    if(!text || !s?.sessionId)return;
    const key=`${s.sessionId}\n${text}`;
    if(this.announced.has(key) && !again)return;
    this.announced.add(key);this.notice({ name: s.name, text, playerId: s.playerId, sessionId: s.sessionId });
  }
  announceStatus(s=this.state) {
    if(!s)return;
    if(s.pauseError)this.announce(s.pauseError);
    else if(s.interaction?.waiting && s.interaction.reply)this.announce(s.interaction.reply);
  }
  mergeInteraction(candidate, atRequest) {
    const current=this.state?.interaction;
    if(!candidate?.id)return current;
    if(candidate.id===current?.id)return Number(candidate.revision??0)>=Number(current.revision??0)?candidate:current;
    return current?.id===atRequest?.id?candidate:current;
  }
  invalidate(message) {
    const s=this.state;if(!s?.sessionId)return;
    this.epoch++;this.update(null);this.notify(message);
    void this.mutate(() => this.call('POST','/agent-conversations/close',{sessionId:s.sessionId}).catch(()=>{}));
  }
  mutate(fn) {
    const next = (this.mutations ?? Promise.resolve()).catch(() => {}).then(fn);
    this.mutations = next.catch(() => {}); return next;
  }
  async close(release = false, stay = false) {
    const s = this.state; this.epoch++; this.update(null);
    if (s?.sessionId) await this.mutate(() => this.call('POST', '/agent-conversations/close', { sessionId: s.sessionId, ...(release?{release:true}:{}), ...(release&&stay?{stay:true}:{}) }).catch(() => {}));
  }
  /** 시연: 같이 다니는 주민을 다시 더블클릭 → 동행을 끝내고 주민은 그 자리에 멈춰 선다. 화면에는 아무 알림도 띄우지 않는다. */
  async dismiss() {
    if (!this.state?.sessionId) return;
    await this.close(true, true);
  }
  /**
   * Double-click: talk to this resident (it starts coming along). The same resident again ends the companion and it
   * stops where it stands (dismiss); another resident switches the partner (the old one goes back to its work and its late replies are dropped).
   */
  async open(targetId, name = null) {
    const current = this.state;
    if (current?.sessionId && !current.pending && current.playerId === targetId) return this.dismiss();
    const token = ++this.epoch, owner = this.account(), previous = this.state;
    this.update({ pending: true, lines: [], awaiting: [], name: name || i18n.t('agentChatFallbackName') });
    return this.mutate(async () => { try {
      if (previous?.sessionId) await this.call('POST', '/agent-conversations/close', { sessionId: previous.sessionId }).catch(() => {});
      const s = await this.call('POST', '/agent-conversations/session', { targetId });
      if (token !== this.epoch || owner !== this.account()) {
        await this.call('POST', '/agent-conversations/close', { sessionId: s.sessionId }).catch(() => {}); return;
      }
      this.update({ ...s, lines: [], awaiting: [], pending: false });this.announceStatus();
    } catch (e) {
      if (token === this.epoch && owner === this.account()){
        this.update(null);this.notify(e.message);
        // "지금 다른 사람이랑 얘기 중이에요" is said in the chat, in that resident's name.
        if (e.code === 'AGENT_BUSY') this.notice({ name: name || i18n.t('agentChatFallbackName'), text: e.message, playerId: targetId, sessionId: null });
      }
    } });
  }
  /**
   * 시연용 고정 동행은 말풍선과 대화 모델을 열지 않는다. 서버가 발표자·나현 계정을
   * 다시 확인하고, 성공한 경우에만 기존 동행 상태를 그대로 보관한다.
   */
  async startScriptedFollow(targetId=null) {
    const token=++this.epoch,owner=this.account();
    const result=await this.mutate(()=>this.call('POST','/agent-conversations/scripted-follow',targetId?{targetId}:{}));
    if(token!==this.epoch || owner!==this.account()) return null;
    this.update({...result,lines:[],awaiting:[],pending:false,silent:true});
    return result;
  }
  async scriptedAction(path, body = {}) {
    const state=this.state;
    if(!state?.silent)return null;
    const result=await this.mutate(()=>this.call('POST',path,body));
    if(this.state?.sessionId===result?.sessionId)this.update({...this.state,interaction:result.interaction});
    return result;
  }
  startScriptedRide() { return this.scriptedAction('/agent-conversations/scripted-ride'); }
  startScriptedHome(spaceId) { return this.scriptedAction('/agent-conversations/scripted-home',{spaceId}); }
  startScriptedStairs() { return this.scriptedAction('/agent-conversations/scripted-stairs'); }
  startFollowingStairs() { return this.scriptedAction('/agent-conversations/follow-stairs'); }
  startScriptedRace() { return this.scriptedAction('/agent-conversations/scripted-race'); }
  async address(text) {
    this.lastAddressFailure=null;
    const token = this.epoch, owner = this.account();
    if(this.addressing?.epoch===token && this.addressing.owner===owner)throw new Error('앞선 말을 확인하고 있어요. 잠시 뒤 보내 주세요.');
    const lookup={epoch:token,owner};this.addressing=lookup;
    try {
      const r = await this.mutate(() => this.call('POST', '/agent-conversations/address', { text }));
      if (!r.handled) return false;
      // 시연 인터뷰: 나현과 이야기하다 다른 참가자를 부른 말 — 그 말만 보이고(서버가 이미 보냄) 나현과의 대화는 그대로
      if (r.spoken) return true;
      if (r.publicSay) { this.publicSay?.(text); return true; }
      if (token !== this.epoch || owner !== this.account()) {
        if(r.sessionId)await this.mutate(() => this.call('POST', '/agent-conversations/close', { sessionId: r.sessionId }).catch(() => {})); return true;
      }
      if(r.ended){this.epoch++;this.update(null);return true;}
      if(this.state?.sessionId!==r.sessionId){this.epoch++;this.update({ ...r, lines: [], awaiting: [], pending: false });this.announceStatus();}
      await this.send(text,true); return true;
    } catch(e) {
      // A failed optional lookup must not take down the healthy public-chat WebSocket.
      if(owner===this.account() && token===this.epoch && (e.status===0 || e.status===404 || e.status>=500)){this.lastAddressFailure={error:e,token};return false;}
      // Calling a busy resident by name: it says so in the chat in its own name, as a double-click does (the toast stays too).
      if(owner===this.account() && token===this.epoch && e.code==='AGENT_BUSY')
        this.notice({ name: e.details?.name || i18n.t('agentChatFallbackName'), text: e.message, playerId: e.details?.playerId ?? null, sessionId: null });
      throw e;
    } finally { if(this.addressing===lookup)this.addressing=null; }
  }
  // Once a target is selected, failures never fall through to public WebSocket chat.
  async say(text, publicSay) {
    this.publicSay = publicSay;
    // 더블클릭 동행(quiet): 주민은 대답하지 않는다. 말은 그냥 섬 전체 채팅으로.
    if (this.state?.quiet) { publicSay(text); return true; }
    if (this.state) return this.send(text);
    const token = this.epoch, owner = this.account();
    if (await this.address(text)) return true;
    if (token !== this.epoch || owner !== this.account()) return false;
    publicSay(text); return true;
  }
  /** Each message is sent at once (the server publishes my words immediately and answers in order). */
  async send(raw, addressed = false) {
    // A new vocative is resolved before the selected partner receives the words.
    if(!addressed && this.state?.sessionId && isAgentAddress(raw,this.state.addressNames)){
      const token=this.epoch;
      try{
        if(await this.address(raw))return true;
        if(this.lastAddressFailure?.token===token){diagnose('호명',this.lastAddressFailure.error);if(token===this.epoch)await this.close(true);return false;}
      }catch(e){diagnose('호명',e);if(token===this.epoch)await this.close(true);return false;}
    }
    const token=this.epoch;
    if(this.flight?.epoch!==token)this.flight={epoch:token,count:0};
    const flight=this.flight;
    if(flight.count>=MAX_AWAITING){this.announce('보낸 말을 차례대로 확인하고 있어요. 잠시만 기다려 주세요.');return false;}
    flight.count++;
    try{return await this.sendNow(raw);}finally{flight.count--;}
  }
  awaitingWithout(requestId, s=this.state) { return (s?.awaiting??[]).filter(id=>id!==requestId); }
  async sendNow(raw) {
    const s = this.state, text = raw.trim();
    if (!s?.sessionId || !text || text.length > 300) return false;
    const token = this.epoch, owner = this.account(), old = this.failedTurn, sessionId = s.sessionId;
    const requestId = old?.token===token && old.owner===owner && old.sessionId===sessionId && old.text===text ? old.requestId : this.id();
    this.failedTurn={token,owner,sessionId,requestId,text};
    const lines = [...s.lines.filter(line=>line.id!==requestId), { id: requestId, mine: true, text }].slice(-100);
    this.update({ ...s, lines, awaiting: [...this.awaitingWithout(requestId, s), requestId], error: null });
    const live = () => token === this.epoch && owner === this.account() && this.state?.sessionId === sessionId;
    try {
      const r = await this.call('POST', '/agent-conversations/turn', { sessionId, requestId, text }, 80000);
      if (!live() || r.sessionId !== sessionId) return false;
      if(this.failedTurn?.requestId===requestId)this.failedTurn=null;
      if(r.ended){this.epoch++;this.update(null);return true;}
      const current=this.state;
      this.update({ ...current, awaiting:r.silent?this.awaitingWithout(requestId,current):current.awaiting, interaction:this.mergeInteraction(r.interaction,s.interaction), error:null, retryText:null });
      // The reply itself arrives by broadcast (observe); this only guarantees the typing line cannot hang forever.
      if(!r.silent)this.setTimer(() => this.clearAwaiting(requestId, token), Math.max(0, Number(r.replyDelayMs ?? 10000)) + TYPING_GRACE_MS)?.unref?.();
      return true;
    } catch (e) {
      if(e.code==='REQUEST_EXPIRED' && token===this.epoch && owner===this.account())this.failedTurn=null;
      if(token===this.epoch && owner===this.account() && SESSION_LOST.includes(e.code)){this.invalidate(e.message);return false;}
      if (!live()) return false;
      if (e.code==='REQUEST_PENDING') return true; // the same words are already being answered
      const current=this.state;
      this.update({ ...current, awaiting:this.awaitingWithout(requestId,current), error: e.message, retryText: e.code==='REQUEST_EXPIRED'?null:text });
      if(IN_CHARACTER.includes(e.code))this.announce(e.message);else diagnose('말', e);
      return false;
    }
  }
  clearAwaiting(requestId, token=this.epoch) {
    const s=this.state;
    if(token!==this.epoch || !s?.awaiting?.includes(requestId))return;
    this.update({ ...s, awaiting:this.awaitingWithout(requestId,s) });
  }
  /** A broadcast agent-chat line. The reply to my words ends its typing line and joins the transcript. */
  observe(message) {
    const s=this.state,replyTo=message?.replyTo;
    if(!replyTo || !s?.awaiting?.includes(replyTo))return false;
    this.update({ ...s, awaiting:this.awaitingWithout(replyTo,s), lines:[...s.lines,{ id:`${replyTo}:reply`, mine:false, text:message.text }].slice(-100) });
    return true;
  }
  async keepalive() {
    const s=this.state, token=this.epoch, owner=this.account();
    if(!s?.sessionId || this.keepingAlive===s.sessionId)return;
    this.keepingAlive=s.sessionId;
    try {
      const result=await this.call('POST','/agent-conversations/keepalive',{sessionId:s.sessionId});
      if(token!==this.epoch || owner!==this.account() || this.state?.sessionId!==s.sessionId || result.sessionId!==s.sessionId)return;
      const next=result.interaction;
      const interaction=next?.targetId===s.playerId?this.mergeInteraction(next,s.interaction):this.state.interaction;
      this.update({...this.state,interaction,pauseError:result.pauseError??null});this.announceStatus();
    } catch(e) {
      if(token===this.epoch && owner===this.account() && this.state?.sessionId===s.sessionId){
        // 시연: 미니게임이 끝나 나현이 인사하고 돌아감 (서버가 동행을 닫음) → 안내 없이 끝
        if(e.code==='DEMO_ENDED'){this.epoch++;this.update(null);return;}
        if(['SESSION_EXPIRED','NOT_ON_ISLAND','AGENT_NOT_FOUND','CHAT_NOT_ALLOWED','SPACE_NOT_ALLOWED','AUTH_REQUIRED'].includes(e.code))this.invalidate(e.message);
        else {this.update({...this.state,error:e.message});diagnose('연결 확인', e);}
      }
    } finally {if(this.keepingAlive===s.sessionId)this.keepingAlive=null;}
  }
  async refreshInteraction() {
    const s=this.state,id=s?.interaction?.id,token=this.epoch,owner=this.account();
    if(!id || this.pollingInteraction===id || !['PROPOSED','ACCEPTED','MEETING','ACTIVE','CANCEL_REQUESTED','CLEANUP_REQUIRED'].includes(s.interaction.state))return;
    this.pollingInteraction=id;
    try {
      const result=await this.call('GET',`/agent-conversations/interactions/${id}`);
      if(token===this.epoch && owner===this.account() && this.state?.interaction?.id===id && result.targetId===s.playerId && Number(result.revision??0)>=Number(this.state.interaction.revision??0)){
        this.update({...this.state,interaction:result,interactionError:null});this.announceStatus();
      }
    } catch(e){if(token===this.epoch && owner===this.account() && this.state?.interaction?.id===id){this.update({...this.state,interactionError:e.message});diagnose('동행 확인', e);}}
    finally{if(this.pollingInteraction===id)this.pollingInteraction=null;}
  }
  async cancelInteraction() {
    const s=this.state,id=s?.interaction?.id,token=this.epoch,owner=this.account();
    if(!id || this.cancellingInteraction===id)return;
    this.cancellingInteraction=id;
    try {
      const result=await this.call('POST',`/agent-conversations/interactions/${id}/cancel`,{});
      if(token===this.epoch && owner===this.account() && this.state?.interaction?.id===id && result.targetId===s.playerId && Number(result.revision??0)>=Number(this.state.interaction.revision??0))
        this.update({...this.state,interaction:result,interactionError:null});
    } catch(e){if(token===this.epoch && owner===this.account() && this.state?.interaction?.id===id){this.update({...this.state,interactionError:e.message});this.announce(e.message,{again:true});}}
    finally{if(this.cancellingInteraction===id)this.cancellingInteraction=null;}
  }
}
