// ============================================================
//  내 차 만들기 작업 지킴이 (MVP 3 · 2/12 작업 복구)
//  - 정본은 서버 DB. 브라우저 저장소에는 jobId 를 두지 않는다
//  - 차고를 열면 서버에 "이어서 볼 내 작업"을 묻고, 진행 중이면 같은 jobId 로 다시 지켜본다
//  - 창 닫기 = 지켜보기만 멈춤 (서버 작업은 계속). 생성 취소 = 서버 취소 API
//  - 계정이 바뀌면 이전 계정 작업과 늦게 도착한 응답을 모두 버린다 (gen 번호로 구분)
// ============================================================
import { JOB_LABEL, isDone } from '../api/generationApi.js';
import { nextPollDelay } from '../api/pollPolicy.js';

const blank = () => ({
  phase: 'idle',      // idle | uploading | working | ready | saving | saved | error | cancelled
  job: null,          // 서버 작업 상세 (GET /generation-jobs/{id} 응답 모양)
  note: '',           // 지금 단계의 안내·실패 이유
  notice: '',         // 재시도·취소 요청이 거절된 이유 (실패 이유와 따로 보여 준다)
  retryable: false,   // 실패 화면에 "다시 시도" 를 보여 줄지
  cancelling: false,  // 취소를 요청했고 서버가 끝내기를 기다리는 중
});

// 이 정도 오류는 서버 작업과 무관한 일시 장애라 계속 물어본다
const transient = (e) => !e?.status || e.status >= 500;
const MAX_TRANSIENT = 5;
// 미리보기 주소가 끝나기 조금 전에 새 주소를 받는다
const PREVIEW_MARGIN_MS = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param api { recover, getJob, cancel, retry } — 테스트에서 가짜로 바꿔 끼운다
 */
// 조회 간격: intervalMs 를 주면 고정, 아니면 상태·변화·탭 표시에 따라 늘림 (9/12 폴링 줄이기)
const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export function createGarageJob(api, { intervalMs, wait = sleep, now = Date.now } = {}) {
  const delay = (status, same, retryAfterSeconds) => intervalMs
    ?? nextPollDelay(status, same, { hidden: hidden(), retryAfterSeconds });
  let state = blank();
  let owner = null;        // 로그인한 회원 id. 손님·로그아웃이면 null
  let gen = 0;             // 계정 변경·화면 초기화마다 올린다. 이전 번호로 시작한 응답은 버린다
  let attached = false;    // 차고 창이 열려 있는가
  let watcher = null;      // { jobId, stopped, promise } — 한 번에 하나만
  const dismissed = new Set(); // 이번 접속에서 "다시 그리기" 로 치운 종료 작업 (메모리에만)
  const subs = new Set();

  const set = (patch) => { state = { ...state, ...patch }; for (const fn of subs) fn(); };
  const reset = () => { state = blank(); for (const fn of subs) fn(); };
  const fresh = (g) => g === gen;

  function stopWatch() {
    if (watcher) watcher.stopped = true;
    watcher = null;
  }

  // 서버 작업 상태 하나를 화면 상태로 옮긴다
  function adopt(job) {
    if (!isDone(job.status)) {
      set({ phase: 'working', job, note: '', notice: '', retryable: false, cancelling: !!job.cancelRequested });
      if (attached) watch(job.jobId);
      return;
    }
    stopWatch();
    if (job.status === 'SUCCEEDED') set({ phase: 'ready', job, note: '', notice: '', retryable: false, cancelling: false });
    else if (job.status === 'CANCELLED') set({ phase: 'cancelled', job, note: JOB_LABEL.CANCELLED, notice: '', retryable: false, cancelling: false });
    else set({ phase: 'error', job, note: job.errorMessage || JOB_LABEL[job.status] || '만들지 못했어요', notice: '', retryable: true, cancelling: false });
  }

  /** 끝날 때까지 지켜본다. 같은 작업을 이미 지켜보고 있으면 새로 띄우지 않는다. */
  function watch(jobId) {
    if (watcher && watcher.jobId === jobId && !watcher.stopped) return watcher.promise;
    stopWatch();
    const w = { jobId, stopped: false, promise: null };
    const g = gen;
    const alive = () => !w.stopped && fresh(g);
    watcher = w;
    w.promise = (async () => {
      let failures = 0, last = null, same = 0;
      while (alive()) {
        let job;
        try {
          job = await api.getJob(jobId);
          failures = 0;
        } catch (e) {
          if (!alive()) return null;
          if (transient(e) && ++failures < MAX_TRANSIENT) {
            await wait(delay(null, 0, Number(e?.details?.retryAfterSeconds) || 2 * failures));
            continue;
          }
          if (watcher === w) watcher = null;
          set({ phase: 'error', note: e?.message || '작업 상태를 확인하지 못했어요', retryable: false, cancelling: false });
          return null;
        }
        if (!alive()) return null;
        if (isDone(job.status)) {
          if (watcher === w) watcher = null;
          adopt(job);
          return job;
        }
        set({ job, cancelling: state.cancelling || !!job.cancelRequested });
        const key = `${job.status}:${job.progressPercent ?? ''}`;
        same = key === last ? same + 1 : 0;
        last = key;
        await wait(delay(job.status, same));
      }
      return null;
    })();
    return w.promise;
  }

  /** 서버에 "이어서 볼 내 작업"을 묻는다. 손님은 묻지 않는다. */
  async function recover() {
    if (!owner) return null;
    // 그림을 올리는 중이거나 저장 중이면 화면이 이미 정본보다 앞서 있다
    if (state.phase === 'uploading' || state.phase === 'saving') return null;
    const g = gen;
    let job;
    try { job = await api.recover(); } catch { return null; }
    if (!fresh(g) || !attached) return null;
    if (!job) {
      // 진행 중이라고 알고 있었는데 서버에 없으면 (다른 탭에서 취소 등) 화면을 비운다
      if (state.phase === 'working') reset();
      return null;
    }
    if (isDone(job.status) && dismissed.has(job.jobId)) return null;
    adopt(job);
    return job;
  }

  return {
    get: () => state,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    /** 지금 지켜보는 작업 id (테스트·디버그용) */
    watching: () => (watcher && !watcher.stopped ? watcher.jobId : null),

    /** 로그인 회원이 바뀌면 이전 회원 작업을 즉시 지운다. 손님·로그아웃은 null. */
    setAccount(id) {
      const next = id ?? null;
      if (next === owner) return;
      owner = next; gen++;
      stopWatch(); dismissed.clear(); reset();
      if (attached && owner) recover();
    },

    /** 차고 창을 열었다 */
    attach() { attached = true; return recover(); },
    /** 차고 창을 닫았다 — 지켜보기만 멈추고 서버 작업은 그대로 둔다 */
    detach() { attached = false; stopWatch(); },

    // --- 새 작업 ----------------------------------------------------------
    /** 그림 올리기 시작. 돌려준 번호로 이후 단계를 알린다 */
    begin(note = '') { stopWatch(); gen++; set({ ...blank(), phase: 'uploading', note }); return gen; },
    uploadNote(g, note) { if (fresh(g) && state.phase === 'uploading') set({ note }); },
    start(g, created) {
      if (!fresh(g)) return;
      adopt({ jobId: created.jobId, status: created.status, progressPercent: 0, userRetryCount: created.userRetryCount ?? 0 });
    },
    fail(g, message) { if (fresh(g)) set({ phase: 'error', note: message, retryable: false, cancelling: false }); },

    // --- 생성 취소 · 다시 시도 ---------------------------------------------
    /**
     * 서버에 취소를 요청하고 상태를 다시 확인한다.
     * QUEUED 는 서버가 바로 CANCELLED 로 끝내고, 실행 중이면 worker 가 멈출 때까지 지켜본다.
     */
    async cancel() {
      const jobId = state.job?.jobId;
      if (!jobId || state.phase !== 'working') return;
      const g = gen;
      set({ cancelling: true, notice: '' });
      try {
        await api.cancel(jobId);
      } catch (e) {
        if (!fresh(g)) return;
        // 이미 끝난 작업이면 아래에서 최종 상태를 받아 온다
        if (e?.code !== 'INVALID_STATE_TRANSITION') { set({ cancelling: false, notice: e?.message || '취소하지 못했어요' }); return; }
      }
      if (!fresh(g)) return;
      let latest;
      try { latest = await api.getJob(jobId); } catch { return; }
      if (!fresh(g) || state.job?.jobId !== jobId) return;
      if (isDone(latest.status)) adopt(latest);
      else { set({ job: latest, cancelling: true }); if (attached) watch(jobId); }
    },

    /** 실패·timeout 작업을 같은 jobId 로 다시 돌린다 */
    async retry() {
      const jobId = state.job?.jobId;
      if (!jobId || state.phase !== 'error' || !state.retryable) return;
      const g = gen;
      set({ notice: '' });
      let res;
      try {
        res = await api.retry(jobId);
      } catch (e) {
        if (!fresh(g)) return;
        // 취소된 작업·횟수 소진은 다시 눌러도 소용없으니 버튼을 거둔다
        const exhausted = e?.code === 'JOB_NOT_RETRYABLE' || e?.details?.maxUserRetries != null;
        set({ notice: e?.message || '다시 시도하지 못했어요', retryable: !exhausted });
        return;
      }
      if (!fresh(g)) return;
      adopt({ ...state.job, jobId: res.jobId, status: res.status, progressPercent: 0,
        errorCode: null, errorMessage: null, cancelRequested: false, artifact: null, userRetryCount: res.userRetryCount });
    },

    // --- 미리보기 · 저장 ---------------------------------------------------
    /** 미리보기 주소가 곧 끝나면 작업을 다시 조회해 새 주소를 받는다 */
    previewRefreshIn() {
      const at = state.job?.artifact?.previewUrlExpiresAt;
      if (!at || (state.phase !== 'ready' && state.phase !== 'saving')) return null;
      return Math.max(0, Date.parse(at) - now() - PREVIEW_MARGIN_MS);
    },
    async refreshPreview() {
      const jobId = state.job?.jobId;
      if (!jobId) return;
      const g = gen;
      let latest;
      try { latest = await api.getJob(jobId); } catch { return; }
      if (fresh(g) && state.job?.jobId === jobId && (state.phase === 'ready' || state.phase === 'saving')) set({ job: latest });
    },
    markSaving() { if (state.phase === 'ready') set({ phase: 'saving', note: '' }); },
    markSaved(note) { set({ phase: 'saved', note }); },
    saveFailed(note) { set({ phase: 'ready', note }); },

    /** "다시 그리기" — 지금 결과를 치우고 빈 판으로. 끝난 작업은 이번 접속에서 다시 띄우지 않는다 */
    dismiss() {
      const job = state.job;
      if (job && isDone(job.status)) dismissed.add(job.jobId);
      stopWatch(); gen++; reset();
    },
  };
}
