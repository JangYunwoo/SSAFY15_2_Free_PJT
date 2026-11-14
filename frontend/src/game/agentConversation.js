import { i18n } from '../i18n.js';

/** Explicit target, request epoch and bounded transcript. No game actions are dispatched here. */
export class AgentConversationClient {
  constructor({ call, emit, id, account = () => null, notify = () => {} }) {
    Object.assign(this, { call, emit, id, account, notify }); this.epoch = 0; this.state = null;
  }
  update(value) { this.state = value; this.emit(value); }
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
  async close() {
    const s = this.state; this.epoch++; this.update(null);
    if (s?.sessionId) await this.mutate(() => this.call('POST', '/agent-conversations/close', { sessionId: s.sessionId }).catch(() => {}));
  }
  async open(targetId) {
    const token = ++this.epoch, owner = this.account(), previous = this.state;
    this.update({ pending: true, lines: [], name: i18n.t('chatFriendName') });
    return this.mutate(async () => { try {
      if (previous?.sessionId) await this.call('POST', '/agent-conversations/close', { sessionId: previous.sessionId }).catch(() => {});
      const s = await this.call('POST', '/agent-conversations/session', { targetId });
      if (token !== this.epoch || owner !== this.account()) {
        await this.call('POST', '/agent-conversations/close', { sessionId: s.sessionId }).catch(() => {}); return;
      }
      this.update({ ...s, lines: [], pending: false });
    } catch (e) { if (token === this.epoch && owner === this.account()){this.update(null);this.notify(e.message);} } });
  }
  async address(text) {
    const token = this.epoch, owner = this.account();
    if(this.addressing?.epoch===token && this.addressing.owner===owner)throw new Error('앞선 말을 확인하고 있어요. 잠시 뒤 보내 주세요.');
    const lookup={epoch:token,owner};this.addressing=lookup;
    try {
      const r = await this.mutate(() => this.call('POST', '/agent-conversations/address', { text }));
      if (!r.handled) return false;
      if (token !== this.epoch || owner !== this.account()) {
        await this.mutate(() => this.call('POST', '/agent-conversations/close', { sessionId: r.sessionId }).catch(() => {})); return true;
      }
      this.epoch++; this.update({ ...r, lines: [], pending: false }); await this.send(text); return true;
    } catch(e) {
      // A failed optional lookup must not take down the healthy public-chat WebSocket.
      if(owner===this.account() && token===this.epoch && (e.status===0 || e.status===404 || e.status>=500)) return false;
      throw e;
    } finally { if(this.addressing===lookup)this.addressing=null; }
  }
  // Once a target is selected, failures never fall through to public WebSocket chat.
  async say(text, publicSay) {
    if (this.state) return this.send(text);
    const token = this.epoch, owner = this.account();
    if (await this.address(text)) return true;
    if (token !== this.epoch || owner !== this.account()) return false;
    publicSay(text); return true;
  }
  async send(raw) {
    const token=this.epoch,owner=this.account();
    if(this.sendQueue?.epoch!==token)this.sendQueue={epoch:token,count:0,tail:null};
    const queue=this.sendQueue;
    if(queue.count>=4){this.update({...this.state,error:'보낸 말을 차례대로 확인하고 있어요. 잠시만 기다려 주세요.'});return false;}
    const run=()=>token===this.epoch && owner===this.account()?this.sendNow(raw):false;
    const next=queue.count?(queue.tail??Promise.resolve()).catch(()=>{}).then(run):run();
    queue.tail=next;queue.count++;
    try{return await next;}finally{queue.count--;}
  }
  async sendNow(raw) {
    const s = this.state, text = raw.trim();
    if (!s?.sessionId || !text || text.length > 300) return false;
    const token = this.epoch, owner = this.account(), old = this.failedTurn;
    const requestId = old?.token===token && old.owner===owner && old.sessionId===s.sessionId && old.text===text ? old.requestId : this.id();
    this.failedTurn={token,owner,sessionId:s.sessionId,requestId,text};
    const lines = [...s.lines.filter(line=>line.id!==requestId), { id: requestId, mine: true, text }].slice(-100);
    this.update({ ...s, lines, pending: true, error: null });
    try {
      const r = await this.call('POST', '/agent-conversations/turn', { sessionId: s.sessionId, requestId, text }, 75000);
      if (token !== this.epoch || owner !== this.account() || r.sessionId !== s.sessionId) return false;
      this.failedTurn=null;
      if(r.ended){this.epoch++;this.update(null);return true;}
      this.update({ ...s, interaction:this.mergeInteraction(r.interaction,s.interaction), lines: [...lines, { id: `${requestId}:reply`, mine: false, text: r.reply, by: r.by }].slice(-100), pending: false, error:null, retryText:null }); return true;
    } catch (e) {
      if(e.code==='REQUEST_EXPIRED' && token===this.epoch && owner===this.account())this.failedTurn=null;
      if(token===this.epoch && owner===this.account() && ['SESSION_EXPIRED','AGENT_NOT_NEAR','NOT_ON_ISLAND','AGENT_NOT_FOUND','CHAT_NOT_ALLOWED','SPACE_NOT_ALLOWED'].includes(e.code)){
        this.invalidate(e.message);return false;
      }
      if (token === this.epoch && owner === this.account()) this.update({ ...s, interaction:this.state?.interaction, lines, pending: false, error: e.message, retryText:text,
        ...(e.code==='REQUEST_EXPIRED'?{retryText:null}:{}),
        ...(['SESSION_EXPIRED','AGENT_NOT_NEAR','NOT_ON_ISLAND','AGENT_NOT_FOUND','CHAT_NOT_ALLOWED','SPACE_NOT_ALLOWED'].includes(e.code) ? { sessionId: null } : {}) });
      return false;
    }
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
      this.update({...this.state,interaction,pauseError:result.pauseError??null});
    } catch(e) {
      if(token===this.epoch && owner===this.account() && this.state?.sessionId===s.sessionId){
        if(['SESSION_EXPIRED','NOT_ON_ISLAND','AGENT_NOT_FOUND','CHAT_NOT_ALLOWED','SPACE_NOT_ALLOWED','AUTH_REQUIRED'].includes(e.code))this.invalidate(e.message);
        else this.update({...this.state,error:e.message});
      }
    } finally {if(this.keepingAlive===s.sessionId)this.keepingAlive=null;}
  }
  async refreshInteraction() {
    const s=this.state,id=s?.interaction?.id,token=this.epoch,owner=this.account();
    if(!id || this.pollingInteraction===id || !['PROPOSED','ACCEPTED','MEETING','ACTIVE','CANCEL_REQUESTED','CLEANUP_REQUIRED'].includes(s.interaction.state))return;
    this.pollingInteraction=id;
    try {
      const result=await this.call('GET',`/agent-conversations/interactions/${id}`);
      if(token===this.epoch && owner===this.account() && this.state?.interaction?.id===id && result.targetId===s.playerId && Number(result.revision??0)>=Number(this.state.interaction.revision??0))
        this.update({...this.state,interaction:result,interactionError:null});
    } catch(e){if(token===this.epoch && owner===this.account() && this.state?.interaction?.id===id)this.update({...this.state,interactionError:e.message});}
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
    } catch(e){if(token===this.epoch && owner===this.account() && this.state?.interaction?.id===id)this.update({...this.state,interactionError:e.message});}
    finally{if(this.cancellingInteraction===id)this.cancellingInteraction=null;}
  }
}
