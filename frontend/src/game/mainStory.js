import { storyApi } from '../api/storyApi.js';

const COPY = {
  ARRIVE_GWANGHWAMUN: '오랜만이야! 고향에서 같이 놀던 김싸피야. 내가 먼저 서울섬에 자리 잡았어. 이제부터 네 서울 생활을 도와줄게.',
  TOUR_GWANGHWAMUN: '우선 나랑 광화문광장을 한 바퀴 걸어 보자. 자유롭게 둘러본 뒤 다시 말을 걸어 줘.',
  RETURN_AFTER_TOUR: '광화문 산책을 마쳤어. 김싸피에게 돌아가 다음 안내를 들어 보자.',
  OPEN_MAP: '이제 큰 지도를 열어 봐. 아직 가 보지 않은 곳은 회색이고, 직접 방문하면 선명하게 열려.',
  RETURN_AFTER_MAP: '지도를 확인했어. 김싸피에게 돌아가 다음 안내를 들어 보자.',
  TALK_TO_LOCAL: '서울섬 주민 한 명에게 먼저 말을 걸어 봐. 대화를 마치고 내게 돌아오면 돼.',
  RETURN_AFTER_LOCAL: '첫 주민과 인사했어. 김싸피에게 돌아가 다음 안내를 들어 보자.',
  LEARN_CONTROLS: '먼저 걸어 보고, 나와 대화하고, 지도를 열어 보자. 준비되면 알려 줘.',
  DISCOVER_FIRST_PLACE: '광화문 밖을 직접 걸어 첫 장소를 찾아 봐. 목적지는 넓은 범위로만 알려 줄게.',
  RETURN_WITH_DISCOVERY: '새 장소를 발견했어! 김싸피에게 돌아가 첫 번째 보물을 받아 보자.',
  EARN_FIRST_BELL: '배달·미니게임·낚시·농사를 하나씩 직접 해 보고, 각 일거리로 벨을 버는 법을 익히자.',
  TRY_DELIVERY: '1/4 배달 · 경동시장 청과상 보리에게 과일 심부름을 받고, 과일 10개를 전달해 보상 벨을 받아 보자.',
  TRY_MINIGAME: '2/4 미니게임 · 노란 별 옆 주민에게 말을 걸어 게임을 한 판 끝내고 보상 벨을 받아 보자.',
  TRY_FISHING: '3/4 낚시 · 물가에서 물고기를 한 마리 잡은 뒤 노량진 수산시장 매입상에게 팔아 벨을 벌어 보자.',
  TRY_FARMING: '4/4 농사 · 생활 정착 지원금 520벨로 농장섬 텃밭과 상추 씨앗을 마련해 심고, 키운 작물을 농장 상점에 팔아 보자.',
  CREATE_FIRST_VEHICLE: '생활 체험을 모두 마쳤어! 이제 자동차 매장에서 직접 그린 그림으로 첫 AI 자동차를 만들어 저장해 보자.',
  EQUIP_FIRST_VEHICLE: '완성한 자동차를 내 차 목록에서 서울섬에서 탈 차로 장착해 보자.',
  GET_DRIVING_LICENSE: '운전면허시험장을 찾아가 면허를 발급받자.',
  COMPLETE_FIRST_RACE: '면허를 땄으니 서버가 판정하는 첫 레이스를 완주해 봐. 실패해도 잃는 건 없어.',
  RECEIVE_FIRST_VEHICLE: '첫 레이스 보상인 거래 불가 중고차를 확인해 보자.',
  BUY_FIRST_HOME: '이제 서울에 정착할 차례야. 작은 집을 직접 구매해 봐.',
  PLACE_FIRST_FURNITURE: '내 집에 들어가 가구를 하나 배치해 봐.',
  INVITE_NPC_HOME: '집에서 초대 코드를 만들어 친구를 초대할 준비를 해 봐.',
  BUILD_NPC_AFFECTION: '주민 부탁을 하나 완료해 친밀도를 쌓아 봐.',
  CREATE_2D_DESIGN: '자동차나 가구 그림을 올려 첫 창작을 시작해 봐.',
  USE_CREATION: 'AI가 3D로 만든 작품을 저장한 뒤 직접 장착하거나 집에 배치해 봐.',
  FULFILL_NPC_COMMISSION: '새 주민 부탁을 완료해 네 창작 경험을 증명해 봐.',
  COMBINE_CLUES: '다섯 보물의 단서를 조합하면 마지막 명소가 드러나.',
  EXPLORE_FINAL_LANDMARK: '서울 명소를 탐험하고 남산의 마지막 보물을 찾아 봐.',
  COMPLETED: '보물 여섯 개를 모두 모았어! 비밀 창작 작업실과 데모데이가 열렸어.',
};

export class MainStory {
  constructor(api = storyApi) { this.api = api; this.owner = null; this.snapshot = null; this.flight = null; this.listeners = new Set(); }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  get = () => this.snapshot;
  emit() { for (const fn of this.listeners) fn(this.snapshot); }
  setOwner(owner) {
    if (owner === this.owner) return;
    this.owner = owner; this.snapshot = null; this.flight = null; this.emit();
  }
  async refresh() {
    if (!this.owner) return null;
    if (!this.flight) this.flight = this.api.progress().then((s) => { this.snapshot = s; this.emit(); return s; }).finally(() => { this.flight = null; });
    return this.flight;
  }
  async mutate(method) { this.snapshot = await this.api[method](); this.emit(); return this.snapshot; }
  meet() { return this.mutate('meetKimssafy'); }
  completeTour() { return this.mutate('completeGwanghwamunTour'); }
  mapOpened() { return this.mutate('mapOpened'); }
  localNpcTalked() { return this.mutate('localNpcTalked'); }
  optIn() { return this.mutate('optIn'); }
  tutorial() { return this.mutate('tutorialComplete'); }
  license() { return this.mutate('license'); }
  combineClues() { return this.mutate('combineClues'); }
  unlocked(code) { return !this.snapshot?.enrolled || this.snapshot.unlockedContent?.includes(code); }
  presentation() {
    const s = this.snapshot;
    if (!s?.enabled || !s.enrolled || !s.kimssafyTutorialEnabled) return null;
    const buttons = [];
    if (['TOUR_GWANGHWAMUN', 'OPEN_MAP', 'TALK_TO_LOCAL', 'DISCOVER_FIRST_PLACE'].includes(s.currentStep)) {
      buttons.push({ action: 'main_story_accept', label: '알겠어, 다녀올게' });
    }
    const jobs = { TRY_DELIVERY: ['delivery', '보리에게 길 안내'], TRY_MINIGAME: ['minigame', '가까운 미니게임 찾기'], TRY_FISHING: ['fishing', '노량진으로 길 안내'], TRY_FARMING: ['farming', '농장섬 가는 길 보기'] };
    if (jobs[s.currentStep]) buttons.push({ action: `main_story_job_${jobs[s.currentStep][0]}`, label: jobs[s.currentStep][1] });
    if (s.currentStep === 'CREATE_FIRST_VEHICLE') buttons.push({ action: 'main_story_create_vehicle', label: '자동차 그리기 시작' });
    if (s.currentStep === 'EQUIP_FIRST_VEHICLE') buttons.push({ action: 'main_story_equip_vehicle', label: '완성한 자동차 장착' });
    if (s.currentStep === 'GET_DRIVING_LICENSE') buttons.push({ action: 'main_story_license', label: '면허 발급받기' });
    if (s.currentStep === 'COMBINE_CLUES') buttons.push({ action: 'main_story_combine_clues', label: '보물 단서 조합하기' });
    const hint = s.assistLevel >= 2 ? '\n보조 옵션이 열렸어. 표시된 넓은 범위부터 천천히 확인해 봐.'
      : s.assistLevel >= 1 ? '\n힌트: 지도 안개 경계를 따라가면 다음 발견 지점을 찾기 쉬워.' : '';
    return { speech: `${COPY[s.currentStep] || COPY.ARRIVE_GWANGHWAMUN}${hint}`, buttons };
  }
  objective() { return COPY[this.snapshot?.currentStep] || COPY.ARRIVE_GWANGHWAMUN; }
}

export const mainStory = new MainStory();
