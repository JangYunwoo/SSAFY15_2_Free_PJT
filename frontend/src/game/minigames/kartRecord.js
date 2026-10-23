import { DEFAULT_MODE, DEFAULT_TRACK_ID, MODES, isCustomTrack, modeReward } from './kartTracks.js';
import { randomId } from '../../lib/secureCrypto.js';

// ============================================================
//  카트 경기 결과 저장 (한 경기 = raceId 하나 · 한 번만 finalize)
//  - 회원: 상세 API 하나만 (일반 미니게임 submit 은 부르지 않음 → 보상 이중 지급 없음)
//    성공하면 서버 result·reward·records 가 기준. 실패해도 결과 화면은 바로 띄우고 같은 raceId·key·body 로 재시도
//  - 손님: 서버를 부르지 않음. 같은 보상 공식으로 이번 브라우저 세션의 결과·최고 기록·벨만 한 번 갱신
//  - 연습 모드 · 내가 그린 서킷은 저장하지 않음 (기록·보상 없음)
// ============================================================

const uuid = () => randomId();
export const REQUEST_FIELDS = ['raceId', 'vehicleId', 'trackId', 'mode', 'difficulty', 'inputMode', 'finishRank', 'finishTime', 'bestLapTime', 'completedLaps', 'checkpointCount', 'driftCount', 'boostCount', 'offroadTime', 'dnf'];

// 경기 시작 때: raceId 와 Idempotency-Key 를 같이 만들어 끝까지 씀
export function startRecord({ vehicleId = null, difficulty, trackId = DEFAULT_TRACK_ID, mode = DEFAULT_MODE }) {
  return { raceId: uuid(), key: uuid(), vehicleId, trackId, mode, difficulty, finalized: false, body: null, state: 'racing', response: null, error: null };
}

// 서버가 받는 15개 필드만 (createdAt·rewardEligible·coins 는 보내지 않음)
export function requestBody(rec, summary, inputMode) {
  const body = {
    raceId: rec.raceId, vehicleId: rec.vehicleId, trackId: rec.trackId ?? DEFAULT_TRACK_ID, mode: rec.mode ?? DEFAULT_MODE,
    difficulty: rec.difficulty, inputMode,
    finishRank: summary.dnf ? null : summary.finishRank, finishTime: summary.dnf ? null : summary.finishTime,
    bestLapTime: summary.completedLaps >= 1 ? summary.bestLapTime : null,
    completedLaps: summary.completedLaps, checkpointCount: summary.checkpointCount,
    driftCount: Math.min(1000, summary.driftCount), boostCount: Math.min(1000, summary.boostCount), offroadTime: Math.min(300, summary.offroadTime),
    dnf: summary.dnf,
  };
  return Object.fromEntries(REQUEST_FIELDS.map((k) => [k, body[k]]));
}

const retryable = (e) => !e?.status || e.status >= 500 || e.status === 408 || e.status === 429 || e.code === 'RACE_SAVE_UNAVAILABLE';

export class KartRecorder {
  // api.submit(body, key) · guest: { apply({ reward, summary }) } · onChange(rec)
  constructor({ api, member, guest = null, onChange = null }) { this.api = api; this.member = member; this.guest = guest; this.onChange = onChange; }

  // finish · timeout · quit 모두 여기로. 같은 경기는 두 번째부터 무시하고 처음 것을 돌려줌
  finalize(rec, summary, inputMode) {
    if (rec.finalized) return rec;
    rec.finalized = true; rec.summary = summary; rec.inputMode = inputMode;
    rec.body = requestBody(rec, summary, inputMode);
    rec.localReward = modeReward(rec.body.mode, rec.body);
    if (rec.debug) { // 개발 도구(순간이동 · 바퀴 점프 · AI 멈춤 · 자동 주행)를 쓴 판: 어디에도 기록 · 보상 없음
      rec.state = 'debug'; this.onChange?.(rec);
      return rec;
    }
    if (isCustomTrack(rec.body.trackId)) { // 내가 그린 서킷: 서버 카탈로그에 없으므로 기록·보상 없이 끝
      rec.state = 'custom'; this.onChange?.(rec);
      return rec;
    }
    if (MODES[rec.body.mode] && !MODES[rec.body.mode].saved) { // 연습 · 멀티(서버 방이 기록·보상): 상세 기록 API 도 손님 기록도 건드리지 않음
      rec.state = MODES[rec.body.mode].multi ? 'multi' : 'practice'; this.onChange?.(rec);
      return rec;
    }
    if (!this.member) {
      rec.state = 'guest';
      rec.guestResult = this.guest?.apply({ reward: rec.localReward, summary: rec.body }) ?? null;
      this.onChange?.(rec);
      return rec;
    }
    rec.state = 'saving'; this.onChange?.(rec);
    rec.pending = this.send(rec);
    return rec;
  }

  // 경기 시작 때 (회원 · 저장하는 모드만): 서버에 출발을 남김. 결과는 이 출발 기록이 있어야 저장·보상됨
  start(rec) {
    if (!this.member || !this.api?.start || isCustomTrack(rec.trackId) || (MODES[rec.mode] && !MODES[rec.mode].saved)) return null; // 내 서킷은 서버가 모르는 트랙
    rec.started = this.api.start({ raceId: rec.raceId, trackId: rec.trackId ?? DEFAULT_TRACK_ID, mode: rec.mode ?? DEFAULT_MODE }).catch(() => null);
    return rec.started;
  }

  async send(rec) {
    try {
      // 출발 기록이 아직 안 끝났으면 기다림 · 못 남겼으면(네트워크) 지금 한 번 더 (늦게 남기면 서버가 시간이 안 맞는다고 거절할 수 있음)
      if (rec.started && !(await rec.started) && this.api?.start) await this.api.start({ raceId: rec.raceId, trackId: rec.trackId ?? DEFAULT_TRACK_ID, mode: rec.mode ?? DEFAULT_MODE }).catch(() => null);
      const res = await this.api.submit(rec.body, rec.key);
      rec.state = 'saved'; rec.response = res; rec.error = null;
    } catch (e) {
      rec.error = { status: e?.status ?? 0, code: e?.code || 'NETWORK', message: e?.message || '' };
      rec.state = retryable(e) ? 'failed' : 'rejected';
    }
    this.onChange?.(rec);
    return rec;
  }

  // 같은 raceId · 같은 key · 같은 body 로만 다시 보냄
  retry(rec) {
    if (!this.member || rec.state !== 'failed') return rec.pending ?? Promise.resolve(rec);
    rec.state = 'saving'; this.onChange?.(rec);
    rec.pending = this.send(rec);
    return rec.pending;
  }
}
