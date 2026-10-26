/** Keep one click's aim until the next simulation update; never queue a burst. */
export class BattleFireIntent {
  constructor(){this.clear();}
  capture(yaw,pitch,aim){if(!this.pending)this.pending={yaw,pitch,aim:!!aim};}
  consume(allowed){const intent=allowed?this.pending:null;this.clear();return intent;}
  clear(){this.pending=null;}
}

/** Carry sub-frame remainder, but discard missed shots after a stall or idle. */
export function nextBattleFireAt(previous,now,interval){
  return previous>0&&previous+interval>now+1e-9?previous+interval:now+interval;
}
