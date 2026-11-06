import { storyApi } from '../api/storyApi.js';

// ============================================================
//  옛 김싸피 메인 스토리 진행 스냅숏 (GET /me/main-story)
//  - 화면의 스토리 안내 · 미션 카드는 없앰 (할 일은 주민 편지 ❗ · letterQuest.js)
//  - 남은 쓰임: 스토리 검토 줄(StoryReviewBar) · 폰 엔딩 다시 보기(Phone · finaleEnding) · 면허 시험 합격 신고(licenseTestRun)
// ============================================================

/** 단계 코드 → 화면 제목 (스토리 검토 모드 라벨) */
const STEP_TITLES = {
  ARRIVE_GWANGHWAMUN: '김싸피와 다시 만나기',
  REUNION_TALK: '김싸피와 옛날 이야기',
  TOUR_GWANGHWAMUN: '경복궁 한 바퀴 나들이',
  OPEN_MAP: '지도 열어보기',
  WALK_TO_HONGDAE: '홍대까지 걸어가기',
  TALK_TO_LOCAL: '레미와 대화하기',
  RIDE_TO_BORI: '지하철 타고 보리에게 가기',
  SUBWAY_RIDE: '2호선 타고 홍대로 가기',
  LEARN_CONTROLS: '걷기·대화·지도 연습 끝내기',
  DISCOVER_FIRST_PLACE: '광화문 밖 첫 장소 직접 발견하기',
  CREATE_STARTER_VEHICLE: '첫 자동차 만들기',
  EARN_FIRST_BELL: '일거리로 첫 냥 벌기',
  TRY_DELIVERY: '먹고살기 1/2 과일배달',
  MEET_YUNA: '강남역 무대 유나 만나기',
  TRY_MINIGAME: '먹고살기 2/2 미니게임',
  TRY_FISHING: '먹고살기 3/4 · 낚시',
  TRY_FARMING: '먹고살기 4/4 · 농사',
  FARM_HARVEST: '보리와 첫 작물 수확하기',
  SELL_AT_BOOTH: '첫 작물을 농부의마켓에 팔기',
  EARN_ACT1_INCOME: '첫 생활비 2000냥 모으기',
  WALKING_CHALLENGE: '자동차보다 먼저, 두 발 레이스',
  GET_DRIVING_LICENSE: '면허 발급받기',
  COMPLETE_FIRST_RACE: '일반전 완주',
  COMPLETE_ITEM_RACE: '아이템전 한 판 완주하기',
  SAVE_FOR_FIRST_CAR: '첫 차값 2,000냥 직접 벌기',
  RECEIVE_FIRST_VEHICLE: '냥을 내고 첫 차 사기',
  CONSULT_REALTOR: '몽실 사장과 집 상담',
  BUY_FIRST_HOME: '첫 집 구매하기',
  PLACE_FIRST_FURNITURE: '내 집에 가구 배치하기',
  REPAY_STORY_LOAN: '집 대출 상환하기',
  DECORATE_FIRST_HOME: '집 꾸미기',
  SETTLE_UPKEEP: '집 · 차 유지비 내고 300냥 남기기',
  BUILD_NPC_AFFECTION: '주민 부탁을 완료해 친밀도 쌓기',
  TRY_TEAM_SPORT: '한강에서 오리배 한 판 완주하기',
  FULFILL_NPC_COMMISSION: '주민이랑 친해지기',
  CLUE_JAMSIL: '러버덕 구경',
  PLAY_HOMERUN_DERBY: '잠실야구장 홈런 더비',
  RETURN_HOME: '내 집으로 돌아가기',
  EXPLORE_FINAL_LANDMARK: '석촌호수 러버덕 바라보기',
  COMPLETED: '서울쥐 메인 스토리 완료',
};

/** 단계 코드 → 화면 제목 (스토리 검토 모드 라벨 등). 모르는 코드는 코드 그대로. */
export function stepTitle(step) { return STEP_TITLES[step] || step || ''; }

export class MainStory {
  constructor(api = storyApi) {
    this.api = api; this.owner = null; this.snapshot = null; this.flight = null; this.listeners = new Set();
    this.generation = 0; this.requestVersion = 0;
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  get = () => this.snapshot;
  emit() { for (const fn of this.listeners) fn(this.snapshot); }
  setOwner(owner) {
    if (owner === this.owner) return;
    this.generation += 1; this.requestVersion += 1;
    this.owner = owner; this.snapshot = null; this.flight = null; this.emit();
  }
  adopt(snapshot) {
    this.snapshot = snapshot || null;
    this.emit(); return this.snapshot;
  }
  async refresh() {
    if (!this.owner) return null;
    if (!this.flight) {
      const generation = this.generation; const version = ++this.requestVersion;
      const request = this.api.progress().then((s) => {
        if (generation !== this.generation || version !== this.requestVersion) return this.snapshot;
        return this.adopt(s);
      }).finally(() => { if (this.flight === request) this.flight = null; });
      this.flight = request;
    }
    return this.flight;
  }
  async mutate(method, ...args) {
    const generation = this.generation; const version = ++this.requestVersion;
    const snapshot = await this.api[method](...args);
    if (generation !== this.generation || version !== this.requestVersion) return this.snapshot;
    return this.adopt(snapshot);
  }
  /** 운전면허 장내기능시험 합격 신고 (licenseTestRun.js · 서버가 연 판 번호) */
  license(attemptId) { return this.mutate('license', attemptId); }
}

export const mainStory = new MainStory();
