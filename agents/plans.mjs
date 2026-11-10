// ============================================================
//  대화로 시작하는 사회 약속 (로드맵 14단계, docs/designs/agent-social-plans.md)
//  서버 원장: POST /api/v1/agent/social-plans (correlationId 로 한 번만) · /{id}/respond · /{id}/status · GET /mine
//  상태: PROPOSED → ACCEPTED → MEETING(도착) → ACTIVE(함께 하는 중) → DONE / DECLINED · CANCELLED · FAILED(안 옴)
//  서버가 안 되면(옛 서버 · 꺼짐) offline 을 돌려주고 예전처럼 실행기 안에서만 모인다 (규칙 모드로 계속 산다).
// ============================================================
import { randomUUID } from 'node:crypto';

export const WAIT_FOR_FRIENDS_MS = 90_000; // 약속 장소에서 친구를 이만큼만 기다린다 (안 오면 FAILED · 안 옴)
const POLL_MS = 5000;

export class SocialPlans {
  constructor({ api, log = () => {}, uuid = randomUUID }) {
    Object.assign(this, { api, log, uuid });
  }

  /** 약속 제안. { plan } · { conflict:true } (같은 시간 다른 약속) · { offline:true } */
  async propose({ activity, place, game = null, invitees, scheduledAt = null, expiresInMinutes = 20, replanCount = 0, correlationId = this.uuid() }) {
    const r = await this.api('POST', '/api/v1/agent/social-plans', {
      correlationId, activity, place, game, invitees, scheduledAt, expiresInMinutes, replanCount,
    }).catch(() => null);
    if (r?.status === 409) return { conflict: true };
    if (!r?.ok || !r.json?.id) return { offline: true };
    return { plan: r.json };
  }

  /** ACCEPTED · DECLINED · LEFT. 겹치는 약속이 있으면 { conflict:true } */
  async respond(planId, response) {
    if (!planId) return { offline: true };
    const r = await this.api('POST', `/api/v1/agent/social-plans/${planId}/respond`, { response }).catch(() => null);
    if (r?.status === 409) return { conflict: true, code: r.json?.code ?? null };
    return r?.ok ? { plan: r.json } : { offline: true };
  }

  async status(planId, status) {
    if (!planId) return null;
    const r = await this.api('POST', `/api/v1/agent/social-plans/${planId}/status`, { status }).catch(() => null);
    return r?.ok ? r.json : null;
  }

  async mine() {
    const r = await this.api('GET', '/api/v1/agent/social-plans/mine').catch(() => null);
    return r?.ok ? (r.json?.plans ?? []) : null;
  }

  /**
   * 약속 장소에 도착: MEETING 으로 알리고, 수락한 사람 중 나 말고 한 명이라도 오면 ACTIVE.
   * 정한 시간 안에 아무도 안 오면 FAILED (안 옴) — 무한정 서 있지 않는다. 서버가 안 되면 기다리지 않는다
   */
  async meet(planId, { sleep, now, stopped = () => false, timeoutMs = WAIT_FOR_FRIENDS_MS, onWait = () => {} }) {
    if (!planId) return 'OFFLINE';
    const first = await this.status(planId, 'MEETING');
    if (!first) return 'OFFLINE';
    const until = now() + timeoutMs;
    onWait(true);
    try {
      let view = first;
      while (!stopped()) {
        if (!['PROPOSED', 'ACCEPTED', 'MEETING', 'ACTIVE'].includes(view.status)) return view.status; // 누가 취소함
        const arrived = (view.members ?? []).filter((m) => m.response === 'ACCEPTED' && m.arrived).length;
        if (arrived >= 2) { await this.status(planId, 'ACTIVE'); return 'ACTIVE'; }
        if (now() >= until) { await this.status(planId, 'FAILED'); return 'NO_SHOW'; }
        await sleep(POLL_MS);
        view = (await this.mine())?.find((p) => p.id === planId) ?? { status: 'CANCELLED' };
      }
      return 'STOPPED';
    } finally { onWait(false); }
  }
}
