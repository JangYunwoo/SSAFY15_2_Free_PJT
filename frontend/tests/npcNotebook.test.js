import test from 'node:test';
import assert from 'node:assert/strict';
import { BOND_NAMES, NOTEBOOK_KEY, bondLine, careerLine, lifeLine, questLine, notebookCards, sortCards } from '../src/game/npcNotebook.js';

const book = {
  day: 5, minute: 600, residents: [
    { code: 'rangi', name: '김싸피', doing: '광장 아침 순찰 중', state: 'patrol', at: 'gwanghwamun.south', bond: { stage: 'new', next: 'known', progress: 0, met: 0 },
      facts: [{ id: 'rangi.name', label: '이름', known: false }, { id: 'rangi.age', label: '나이', known: false }] },
    { code: 'kart', name: '부릉', doing: '차고 옆에서 자는 중', state: 'sleep', at: 'license.garage', bond: { stage: 'known', next: 'friend', progress: 0.5, met: 3 },
      facts: [{ id: 'kart.age', label: '나이', known: true, text: '스물두 살! 한창 달릴 때야.' }, { id: 'kart.fear', label: '무서운 것', known: false }] },
    { code: 'fish', name: '첨벙', doing: '낚시 중', state: 'work', at: 'noryangjin.pier', bond: { stage: 'close', next: null, progress: 1, met: 40 }, facts: [] },
  ],
};

test('notebook key does not clash with world keys (I bag · Q quest · P phone · G garage · M map · T cab · V car · F · R · E)', () => {
  assert.equal(NOTEBOOK_KEY, 'KeyJ');
  assert.ok(!['KeyI', 'KeyQ', 'KeyP', 'KeyG', 'KeyM', 'KeyT', 'KeyV', 'KeyF', 'KeyR', 'KeyE', 'KeyB', 'KeyN', 'KeyY'].includes(NOTEBOOK_KEY));
});

test('bond line shows stage name and how far to the next one, no raw score', () => {
  assert.deepEqual(bondLine({ stage: 'known', next: 'friend', progress: 0.5 }), { stage: '아는 사이', next: '친구까지 반쯤 왔어요', pct: 50 });
  assert.deepEqual(bondLine({ stage: 'new', next: 'known', progress: 0 }), { stage: '처음 본 사이', next: '아는 사이까지 이제 시작', pct: 0 });
  assert.deepEqual(bondLine({ stage: 'close', next: null, progress: 1 }), { stage: '단짝', next: '', pct: 100 });
  assert.equal(bondLine(null).stage, BOND_NAMES.new);
  assert.equal(bondLine({ stage: 'friend', next: 'close', progress: 0.8 }).next, '단짝까지 거의 다 왔어요');
});

test('cards use the live position for [길 안내] and show only heard facts', () => {
  const cards = notebookCards(book, { kart: { x: 10, z: -4, area: '도봉', look: { type: 'dog' } } });
  assert.equal(cards.length, 3);
  const kart = cards.find((c) => c.code === 'kart');
  assert.equal(kart.where, '도봉');
  assert.ok(kart.canGuide);
  assert.equal(kart.sleeping, true);
  assert.deepEqual(kart.known.map((f) => f.text), ['스물두 살! 한창 달릴 때야.']);
  assert.deepEqual(kart.unknown, ['무서운 것']);
  assert.equal(kart.total, 2);
  const rangi = cards.find((c) => c.code === 'rangi');
  assert.equal(rangi.canGuide, false, '아직 섬에 안 보이면 길 안내를 못 함');
  assert.equal(rangi.doing, '광장 아침 순찰 중');
});

test('closer residents come first, then more facts, then server order', () => {
  const cards = sortCards(notebookCards(book), book);
  assert.deepEqual(cards.map((c) => c.code), ['fish', 'kart', 'rangi']);
});

test('stage rewards on cards: photo from known, secret from friend, open request line (11단계)', () => {
  const withRewards = { residents: [
    { ...book.residents[0], photo: false, secret: false, request: { label: '💬 몽실 사장에게 말 전하기', state: 'open' } },
    { ...book.residents[1], photo: true, secret: false, request: { label: '🚶 경복궁까지 같이 가기', state: 'ready' } },
    { ...book.residents[2], photo: true, secret: true, request: null },
  ] };
  const [rangi, kart, fish] = notebookCards(withRewards);
  assert.equal(rangi.photo, false, '처음 본 사이는 사진 없음');
  assert.equal(rangi.request, '📝 몽실 사장에게 말 전하기');
  assert.equal(kart.photo, true);
  assert.equal(kart.request, '✅ 경복궁까지 같이 가기 — 했어요! 알려 주세요');
  assert.equal(fish.secret, true);
  assert.equal(fish.request, '');
  assert.equal(notebookCards(book)[0].photo, false, '예전 서버 대답(칸 없음)은 사진 없음');
});

test('crew cards show level and yesterday mission, others show nothing (4번 작업 4단계)', () => {
  assert.equal(careerLine({ level: 12, recent: [{ line: '카트 레이싱 3등' }] }), '🏅 Lv 12 · 어제 카트 레이싱 3등');
  assert.equal(careerLine({ level: 1, recent: [] }), '🏅 Lv 1');
  assert.equal(careerLine(null), '');
  const [crew, other] = notebookCards({ residents: [
    { code: 'dohyun', name: '강도현', career: { level: 3, recent: [{ line: '카트 레이싱 1등' }] } },
    { code: 'rangi', name: '랑이', career: null },
  ] });
  assert.equal(crew.career, '🏅 Lv 3 · 어제 카트 레이싱 1등');
  assert.equal(other.career, '');
});

test('life line: chapter + home progress, moved-in after buying, nothing for residents without a life', () => {
  assert.equal(lifeLine({ level: 3, life: { home: '홍대 옥탑방', percent: 64, owned: false, chapter: 3, chapterTitle: '내 집 마련' } }), '📖 3장 내 집 마련 · 🏠 홍대 옥탑방 64%');
  assert.equal(lifeLine({ life: { home: '한강 보이는 작은 집', percent: 100, owned: true, chapter: 4, chapterTitle: '집들이' } }), '📖 4장 집들이 · 🏠 한강 보이는 작은 집 입주');
  // 인생 목표 (설계 ai-npc-world S5)
  assert.equal(questLine({ quest: { title: '닭 100마리 농장', unit: '마리', target: 100, count: 37, stageTitle: '병아리 들이기', done: false } }), '🎯 닭 100마리 농장 37/100마리 · 병아리 들이기');
  assert.equal(questLine({ quest: { title: '닭 100마리 농장', unit: '마리', target: 100, count: 100, done: true } }), '🎯 닭 100마리 농장 이룸!');
  assert.equal(questLine({ level: 3 }), '');
  assert.equal(questLine(null), '');
  assert.equal(lifeLine({ life: { home: '여의도 오피스텔', percent: 140, owned: false, chapter: 3, chapterTitle: '내 집 마련' } }), '📖 3장 내 집 마련 · 🏠 여의도 오피스텔 99%');
  assert.equal(lifeLine({ level: 2, life: null }), '');
  assert.equal(lifeLine(null), '');
  const [card] = notebookCards({ residents: [{ code: 'seoa', name: '윤서아', facts: [], career: { level: 2, recent: [], life: { home: '여의도 오피스텔', percent: 10, owned: false, chapter: 1, chapterTitle: '섬 적응' } } }] });
  assert.equal(card.life, '📖 1장 섬 적응 · 🏠 여의도 오피스텔 10%');
});

test('card layout helpers: bond badge key, short bar label, career chips (2026-11-02 card cleanup)', async () => {
  const { bondShort, cardChips } = await import('../src/game/npcNotebook.js');
  assert.equal(bondShort({ stage: 'new', next: 'known', progress: 0 }), '아는 사이까지');
  assert.equal(bondShort({ stage: 'known', next: 'friend', progress: 0.5 }), '친구까지 50%');
  assert.equal(bondShort({ stage: 'close', next: null, progress: 1 }), '', '단짝은 막대 옆 말 없음');
  assert.equal(bondShort(null), '');
  assert.deepEqual(cardChips('🏅 Lv 12 · 어제 카트 레이싱 3등', '📖 3장 내 집 마련 · 🏠 홍대 옥탑방 64%'),
    ['🏅 Lv 12', '어제 카트 레이싱 3등', '📖 3장 내 집 마련', '🏠 홍대 옥탑방 64%']);
  assert.deepEqual(cardChips('', ''), []);
  const [rangi] = notebookCards(book);
  assert.ok(['new', 'known', 'friend', 'close'].includes(rangi.bondKey));
  assert.equal(notebookCards({ residents: [{ code: 'x', bond: { stage: 'weird' } }] })[0].bondKey, 'new', '모르는 단계는 처음 본 사이 색');
});
