// ============================================================
//  🚕 운전면허 시험장 노란 연습차 빌리기 · 반납 (engine.js 가 씀 · three.js 없이 node --test 로 확인)
//  - use(): 노란 연습차를 입히고(wear) 다른 주민에게 알림(announce true)
//  - giveBack(): 알림(announce false) 뒤 내 차로 되돌림(restore)
//  - keep(): 내 차 다시 끼우기(equipMyCar · 기본 차)가 끝날 때마다 부른다. 빌린 동안이면 노란 연습차를 다시 입힌다
//    1103: [다시 도전] = 반납(내 차 받기 시작 · 네트워크라 늦게 끝남) → 바로 다시 빌림 →
//          늦게 끝난 내 차 끼우기가 노란 차를 덮어써서 시험 차가 노랗지 않았다
// ============================================================
export function createLicenseRental({ wear, restore, announce = () => {} }) {
  let on = false;
  return {
    get active() { return on; },
    use() {
      if (on) return false;
      on = true; wear(); announce(true);
      return true;
    },
    giveBack() {
      if (!on) return false;
      on = false; announce(false); restore();
      return true;
    },
    /** 빌린 동안이면 노란 연습차를 다시 입히고 true (부른 쪽은 자기 차를 입히지 않는다) */
    keep() {
      if (on) wear();
      return on;
    },
  };
}
