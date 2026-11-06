import { onboardingApi } from '../api/onboardingApi.js';
import { i18n } from '../i18n.js';

// 단계별 말풍선 · 버튼 (번역 키 · OnboardingCard 가 t 로 읽는다)
const COPY = {
  MEET_KIMSSAFY: ['onboardingSpeechMeet', [['onboarding_start', 'onboardingActionStart'], ['onboarding_skip', 'onboardingActionSkip']]],
  CREATE_VEHICLE: ['onboardingSpeechCreate', [['onboarding_open_garage', 'onboardingActionOpenGarage'], ['onboarding_skip', 'onboardingActionSkip']]],
  WAIT_GENERATION: ['onboardingSpeechWait', [['onboarding_open_garage', 'onboardingActionStatus'], ['onboarding_skip', 'onboardingActionSkip']]],
  RETRY_GENERATION: ['onboardingSpeechRetry', [['onboarding_retry_generation', 'onboardingActionRetry'], ['onboarding_open_garage', 'onboardingActionOpenGarage'], ['onboarding_skip', 'onboardingActionSkip']]],
  SAVE_VEHICLE: ['onboardingSpeechSave', [['onboarding_save_vehicle', 'onboardingActionResult']]],
  EQUIP_VEHICLE: ['onboardingSpeechEquip', [['onboarding_equip_vehicle', 'onboardingActionMyCar']]],
  COMPLETE_RACE: ['onboardingSpeechRace', [['onboarding_open_racing', 'onboardingActionRacing']]],
  COMPLETED: ['onboardingSpeechCompleted', [['onboarding_restart', 'onboardingActionRestart']]],
};

export const onboardingPresentation = (snapshot, t = i18n.t) => {
  if (!snapshot || snapshot.status === 'SKIPPED') return null;
  const [speech, raw] = COPY[snapshot.currentStep] || COPY.MEET_KIMSSAFY;
  return { speech: t(speech), buttons: raw.map(([action, label]) => ({ action, label: t(label) })) };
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
