// 발표 시연 2단계: 게임에 들어가면 지금 동행 주민도 같이 들어와 한 판 같이 하고, 나오면 다시 따라온다.
//  - 미니게임(27종): 장면 안 주민 모습 + 카드(진행) + 결과 화면 한 줄 (companionPlay.js 가상 참가자)
//  - 레이싱 센터 · 서울아레나 건설 · 카지노: 카드(진행) + 나올 때 결과 한 줄
//  - 배틀로얄: 엔진이 기존 "주민과 같이 배틀" 연습 경기(첫 봇 = 그 주민)로 연다 (engine.js, 봇 재사용)
// 동행이 바뀌거나 끝나면(version) 하던 연출은 바로 치운다 — 늦게 끝난 판 결과가 다음 동행에 붙지 않는다.
import { CompanionPlay, supports, seeded } from './companionPlay.js';

/** 미니게임이 아닌 활동의 한 판 길이(초, 진행 연출용) */
const OTHER_SEC = { racing: 150, construction: 240, coopbuild: 240, casino: 120 };

export class CompanionGames {
  constructor({ companion, card, figure = () => null, look = () => null, seed = () => Date.now(), toast = () => {} }) {
    Object.assign(this, { companion, card, figure, look, seed, toast });
    this.session = null;
  }
  /** 지금 판의 동행 연출 (없으면 null) */
  get active() { return this.session; }
  start(id, mini = null) {
    this.stop(false);
    const c = this.companion.current();
    if (!c || !supports(id)) return null;
    const make = () => new CompanionPlay({ game: id, name: c.name, duration: mini?.duration || OTHER_SEC[id] || 0, rng: seeded(this.seed()) });
    this.session = { id, version: c.version, name: c.name, make, play: make(), figure: mini ? this.figure(mini, this.look(c)) : null, mini };
    this.companion.activity('game', mini ? `mini:${id}` : id);
    this.card.show({ title: `🤝 ${c.name} 님도 같이 들어왔어요`, line: '시작하면 같이 해요 · 중간 실력' });
    return this.session;
  }
  /** 섬 미니게임에 들어옴 (setMode('mini') 뒤) */
  enterMini(mini) { return mini?.meta?.id ? this.start(mini.meta.id, mini) : null; }
  /** 레이싱 센터 · 건설 · 카지노 */
  enterOther(kind) { return this.session?.id === kind ? this.session : this.start(kind); }
  /** 매 프레임. state: 미니게임 상태 (choose · lobby · countdown · play · done …), 다른 활동은 'play' */
  tick(dt, t = 0, state = 'play') {
    const s = this.session;
    if (!s) return;
    if (!this.companion.same(s.version)) { this.stop(false); return; } // 끝인사 · 다른 주민으로 바뀜 · 스위치 꺼짐
    if (['choose', 'lobby', 'countdown'].includes(state) && s.play.done) s.play = s.make(); // 다시 하기 → 새 판 (결과도 새로)
    if (state === 'play') {
      for (const e of s.play.step(dt)) if (e.type === 'mistake') this.card.flash(`${s.name}: 앗, 실수!`);
      this.card.show({ title: `🤝 ${s.name} · 같이 하는 중`, line: s.play.progressText() });
    } else if (state === 'done') {
      this.card.show({ title: `🤝 ${s.name} · 끝!`, line: s.play.final().text });
    }
    s.figure?.update(dt, t, state === 'done');
  }
  /** 결과 화면 줄에 동행 주민 결과 한 줄 (유저 점수 · 보상 · 랭킹은 그대로) */
  resultRows(id, score, rows = []) {
    const s = this.session;
    if (!s || s.id !== id || !this.companion.same(s.version)) return rows;
    return [...(rows ?? []), s.play.resultRow(score)];
  }
  /** 나옴: 연출을 치우고 같은 주민이 다시 따라온다고 알림 */
  stop(back = true) {
    const s = this.session;
    if (!s) return null;
    this.session = null;
    s.figure?.dispose?.();
    this.card.hide();
    if (back && this.companion.same(s.version)) {
      const mini = !!s.mini, f = s.play.final();
      if (!mini) this.toast(`🤝 ${s.name}: ${f.text}`);
      this.companion.activity('walk', 'world');
      this.toast(`${s.name} 님이 다시 따라와요`);
    }
    return s;
  }
}
