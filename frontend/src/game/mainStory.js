import { storyApi } from '../api/storyApi.js';

const COPY = {
  ARRIVE_GWANGHWAMUN: '서울섬에 온 걸 환영해! 고향 친구 김싸피가 기다리고 있었어.',
  LEARN_CONTROLS: '먼저 걸어 보고, 나와 대화하고, 지도를 열어 보자. 준비되면 알려 줘.',
  DISCOVER_FIRST_PLACE: '광화문 밖을 직접 걸어 새 장소를 찾아 봐. 목적지는 넓은 범위로만 알려 줄게.',
  EARN_FIRST_BELL: '낚시·농사·배달·미니게임 중 마음에 드는 일로 첫 벨을 벌고, 다른 새 지역도 찾아보자.',
  GET_DRIVING_LICENSE: '이제 운전면허시험장을 찾아가 면허를 발급받자.',
  COMPLETE_FIRST_RACE: '면허를 땄으니 서버가 판정하는 레이스를 완주해 봐. 실패해도 잃는 건 없어.',
  RECEIVE_FIRST_VEHICLE: '해냈다! 거래할 수 없는 중고차와 세 번째 보물을 받았어.',
  BUY_FIRST_HOME: '여기까지가 첫 여정이야. 다음에는 작은 집을 마련해 보자.',
};

class MainStory {
  constructor() { this.owner = null; this.snapshot = null; this.flight = null; }
  setOwner(owner) { if (owner !== this.owner) { this.owner = owner; this.snapshot = null; this.flight = null; } }
  async refresh() { if (!this.owner) return null; if (!this.flight) this.flight = storyApi.progress().then((s) => (this.snapshot = s)).finally(() => { this.flight = null; }); return this.flight; }
  async mutate(method) { this.snapshot = await storyApi[method](); return this.snapshot; }
  meet() { return this.mutate('meetKimssafy'); }
  tutorial() { return this.mutate('tutorialComplete'); }
  license() { return this.mutate('license'); }
  presentation() {
    const s = this.snapshot;
    if (!s?.enabled || !s.enrolled || !s.kimssafyTutorialEnabled) return null;
    const buttons = [];
    if (s.currentStep === 'LEARN_CONTROLS') buttons.push({ action: 'main_story_tutorial', label: '이동·대화·지도 연습 완료' });
    if (s.currentStep === 'GET_DRIVING_LICENSE') buttons.push({ action: 'main_story_license', label: '면허 발급받기' });
    const hint = s.assistLevel >= 2 ? '보조 옵션이 열렸어. 표시된 넓은 범위부터 천천히 확인해 봐.' : s.assistLevel >= 1 ? '힌트: 지도에서 안개가 걷힌 경계를 따라가 봐.' : '';
    return { speech: `${COPY[s.currentStep] || COPY.ARRIVE_GWANGHWAMUN}${hint ? `\n${hint}` : ''}`, buttons };
  }
}

export const mainStory = new MainStory();
