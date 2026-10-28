import { onboardingApi } from '../api/onboardingApi.js';

const COPY = {
  MEET_KIMSSAFY: ['동글스울에 왔으면 네 차부터 하나 만들어 보자. 그림 한 장이면 AI가 3D 자동차로 만들어 줘.', [['onboarding_start', '자동차 만들기 시작'], ['onboarding_skip', '나중에 할게']]],
  CREATE_VEHICLE: ['차고에서 자동차 그림을 올려 봐. 생성에는 시간이 좀 걸릴 수 있어.', [['onboarding_open_garage', '차고 열기'], ['onboarding_skip', '나중에 할게']]],
  WAIT_GENERATION: ['아직 만드는 중이야. 창을 닫아도 작업은 계속되니까 나중에 다시 와도 돼.', [['onboarding_open_garage', '생성 현황 보기'], ['onboarding_skip', '나중에 할게']]],
  RETRY_GENERATION: ['이번 생성은 잘 안 됐어. 같은 작업을 다시 시도하거나 새 그림으로 시작할 수 있어.', [['onboarding_retry_generation', '다시 시도하기'], ['onboarding_open_garage', '차고 열기'], ['onboarding_skip', '나중에 할게']]],
  SAVE_VEHICLE: ['차가 완성됐어. 마음에 들면 저장해서 네 차로 만들어.', [['onboarding_save_vehicle', '결과 확인하기']]],
  EQUIP_VEHICLE: ['저장한 차를 동글스울에서 탈 차로 장착해 봐.', [['onboarding_equip_vehicle', '내 차 열기']]],
  COMPLETE_RACE: ['네 차 준비는 끝났어. 이번에는 레이싱 센터에서 첫 경기를 완주해 보자. 레이싱 센터는 별도 경기용 차량을 사용해.', [['onboarding_open_racing', '레이싱 센터 가기']]],
  COMPLETED: ['차도 만들고 첫 레이스도 끝냈네. 이제 동글스울을 네 방식대로 즐겨 봐.', [['onboarding_restart', '다시 보기']]],
};

export const onboardingPresentation = (snapshot) => {
  if (!snapshot || snapshot.status === 'SKIPPED') return null;
  const [speech, raw] = COPY[snapshot.currentStep] || COPY.MEET_KIMSSAFY;
  return { speech, buttons: raw.map(([action, label]) => ({ action, label })) };
};

export class NpcOnboarding {
  constructor(api = onboardingApi) { this.api = api; this.snapshot = null; this.owner = null; this.flight = null; this.listeners = new Set(); }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  get = () => this.snapshot;
  setOwner(owner) { if (owner === this.owner) return; this.owner = owner; this.snapshot = null; this.flight = null; this.emit(); }
  emit() { for (const fn of this.listeners) fn(this.snapshot); }
  refresh() {
    if (!this.owner) return Promise.resolve(null);
    if (!this.flight) this.flight = this.api.get().then((s) => { this.snapshot = s; this.emit(); return s; }).finally(() => { this.flight = null; });
    return this.flight;
  }
  async mutate(name) { const s = await this.api[name](); this.snapshot = s; this.emit(); return s; }
  start() { return this.mutate('start'); }
  skip() { return this.mutate('skip'); }
  restart() { return this.mutate('restart'); }
  presentation(code) { return code === 'rangi' ? onboardingPresentation(this.snapshot) : null; }
}

export const npcOnboarding = new NpcOnboarding();
