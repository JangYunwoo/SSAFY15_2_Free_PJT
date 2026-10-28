// ============================================================
//  입장 · 퇴장 알림 묶기 (서버 다듬기 S1, docs/designs/server-scale-and-admin.md A-4)
//  - 처음 하나는 바로 "도윤님이 동글스울에 놀러 왔어요"
//  - 그 뒤 3초 안에 더 오면 모아 두었다가 3초가 끝날 때 한 번에 "도윤님 외 2명이 동글스울에 놀러 왔어요"
//  - 입장과 퇴장은 따로 묶는다. 다시 붙기 · 배포 전환(q) 은 여기까지 오지 않는다 (engine.js 에서 거름)
//  화면 · 타이머와 무관한 작은 클래스라 node --test 로 확인한다 (tests/peopleToasts.test.js)
// ============================================================
export const BATCH_MS = 3000;

export function peopleText(names, verb) {
  if (names.length <= 1) return `${names[0]}님이 ${verb}`;
  return `${names[0]}님 외 ${names.length - 1}명이 ${verb}`;
}

const VERB = { join: '동글스울에 놀러 왔어요', leave: '집에 갔어요' };

export class PeopleToasts {
  // show(text): 알림 띄우기 · timer(fn, ms): setTimeout 과 같은 모양 (테스트에서 바꿔 끼움)
  constructor(show, { wait = BATCH_MS, timer = (fn, ms) => setTimeout(fn, ms) } = {}) {
    this.show = show; this.wait = wait; this.timer = timer;
    this.kinds = { join: { open: false, names: [] }, leave: { open: false, names: [] } };
  }

  join(name) { this.add('join', name); }
  leave(name) { this.add('leave', name); }

  add(kind, name) {
    const k = this.kinds[kind];
    if (!k.open) {
      k.open = true;
      this.show(peopleText([name], VERB[kind]));
      this.timer(() => this.flush(kind), this.wait);
      return;
    }
    k.names.push(name);
  }

  flush(kind) {
    const k = this.kinds[kind];
    if (!k.names.length) { k.open = false; return; }
    const names = k.names; k.names = [];
    this.show(peopleText(names, VERB[kind]));
    this.timer(() => this.flush(kind), this.wait); // 계속 몰려오면 3초마다 한 번씩
  }
}
