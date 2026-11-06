// 공개 이야기 퀘스트를 받아 명소 체크포인트를 직접 찾아가고 보상을 받는다.
import { randomUUID } from 'node:crypto';

const ACTIVE = new Set(['ACCEPTED', 'IN_PROGRESS', 'READY_TO_CLAIM']);
const CHECK_MS = 12 * 60_000;

export class Questing {
  constructor({ api, life, card, log = () => {}, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), stopped = () => false, tracker = null }) {
    Object.assign(this, { api, life, card, log, sleep, stopped, tracker });
  }

  async start() {
    while (!this.stopped()) {
      await this.check().catch((error) => this.log(`퀘스트 확인 실패: ${error.message}`));
      await this.sleep(CHECK_MS);
    }
  }

  async check() {
    const [definitions, runs] = await Promise.all([
      this.api('GET', '/api/v1/quests'), this.api('GET', '/api/v1/me/quest-runs'),
    ]);
    if (!definitions?.ok || !runs?.ok) return null;
    const quests = Array.isArray(definitions.json) ? definitions.json : [];
    const allRuns = Array.isArray(runs.json) ? runs.json : [];
    const active = allRuns.find((run) => ACTIVE.has(run.status));
    if (active?.status === 'READY_TO_CLAIM') {
      const tracked = this.tracker?.begin('quest_claim', { source: 'quest', dedupeKey: `quest_claim:${active.questRunId}`, background: true }) ?? null;
      const claimed = await this.api('POST', `/api/v1/quest-runs/${active.questRunId}/claim`, undefined, { idem: true, key: randomUUID() });
      if (claimed?.ok) this.log(`퀘스트 보상 받음: ${active.questCode}`);
      if (tracked) {
        if (claimed?.ok) this.tracker.done(tracked, { coins: Number(claimed.json?.grantedCoins) || null, detail: active.questCode });
        else this.tracker.fail(tracked, claimed?.status === 409 ? 'ALREADY_CLAIMED' : 'CLAIM_FAILED', active.questCode);
      }
      return { action: 'claim', run: active };
    }
    if (active) {
      const quest = quests.find((item) => item.code === active.questCode);
      return this.queue(quest, active);
    }
    const completed = new Set(allRuns.filter((run) => run.status === 'CLAIMED').map((run) => run.questCode));
    const available = quests.filter((quest) => quest.dailyAvailable !== false && quest.checkpoints?.length
      && (!quest.prerequisiteCode || completed.has(quest.prerequisiteCode))
      && !(quest.repeatType !== 'UNLIMITED' && completed.has(quest.code)));
    if (!available.length) return null;
    const quest = available[Math.floor((Number(this.card.stats?.story) || 50) / 101 * available.length) % available.length];
    const accepted = await this.api('POST', `/api/v1/quests/${encodeURIComponent(quest.code)}/accept`, undefined,
      { idem: true, key: randomUUID() });
    if (!accepted?.ok) return null;
    return this.queue(quest, accepted.json);
  }

  queue(quest, run) {
    if (!quest || !run?.questRunId) return null;
    const reached = new Set(run.reachedCheckpoints ?? []);
    const checkpoints = (quest.checkpoints ?? []).filter((checkpoint) => !reached.has(checkpoint.code));
    if (!checkpoints.length) return null;
    const queued = this.life.forceQuest({ runId: run.questRunId, questCode: quest.code, title: quest.title, checkpoints });
    if (queued) this.log(`퀘스트 시작: ${quest.title}`);
    return queued ? { action: 'quest', quest: quest.code } : null;
  }
}
