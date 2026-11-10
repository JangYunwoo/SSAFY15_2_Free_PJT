// ============================================================
//  AI 에이전트 카드 (설계 docs/designs/ai-agent-users.md)
//
//  카드 = 에이전트 한 명의 설정표 (cards/*.json). 사람이 쓰고 실행기가 읽는다.
//  여기는 읽고 검사하고, 섬에 보낼 외모(look)를 만드는 일만 한다. 네트워크는 runner.mjs.
// ============================================================
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { STAT_KEYS, withPersonality } from './personality.mjs';

// 회원가입 규칙과 같다 (backend identity/auth/AuthService: 닉네임 1~8자)
const NICKNAME_MAX = 8;
const LOGIN_ID = /^[a-z0-9]{4,20}$/;
const COLOR = /^#[0-9a-f]{6}$/;

// 브라우저 기본 외모 (frontend/src/game/character.js defaultLook) 중 에이전트가 쓰는 칸
const BASE_LOOK = {
  type: 'human', fur: '#ffffff', ribbon: '#ff8fa3',
  top: 'tee', bottom: 'pants', belt: 'none', onepiece: 'none', knit: 'none', outer: 'none', neckAcc: 'none',
  hat: 'none', acc: 'none', faceAcc: 'none', faceDeco: 'none', backAcc: 'none', handAcc: 'none', hairItem: 'none',
  browItem: 'none', eyeItem: 'none', noseItem: 'none', mouthItem: 'none', cheekItem: 'none',
  eyes: 'dot', nose: 'base', mouth: 'small', brows: 'none', cheek: 'blush',
};

/** 카드 검사. 문제가 있으면 이유 목록, 없으면 빈 배열 */
export function cardProblems(card) {
  const p = [];
  if (!card || typeof card !== 'object') return ['카드가 객체가 아님'];
  if (!LOGIN_ID.test(card.loginId ?? '')) p.push('loginId 는 영문 소문자 · 숫자 4~20자');
  if (typeof card.nickname !== 'string' || card.nickname.length < 1 || card.nickname.length > NICKNAME_MAX) p.push(`nickname 은 1~${NICKNAME_MAX}자`);
  if (!['m', 'f'].includes(card.gender)) p.push('gender 는 m 또는 f');
  for (const k of ['skin', 'hair', 'shirt', 'pants']) if (!COLOR.test(card.look?.[k] ?? '')) p.push(`look.${k} 는 #rrggbb`);
  if (!Number.isFinite(card.spot?.x) || !Number.isFinite(card.spot?.z)) p.push('spot 은 { x, z } 숫자');
  if (card.stats !== undefined) for (const key of STAT_KEYS) {
    if (!Number.isFinite(card.stats[key]) || card.stats[key] < 0 || card.stats[key] > 100) p.push(`stats.${key} 는 0~100 숫자`);
  }
  // 15단계 언어 프로필 (없으면 한국어권)
  const LANGS = ['ko', 'en', 'ja', 'zh'];
  if (card.primaryLanguage !== undefined && !LANGS.includes(card.primaryLanguage)) p.push('primaryLanguage 는 ko · en · ja · zh');
  if (card.chatLanguages !== undefined && (!Array.isArray(card.chatLanguages) || !card.chatLanguages.length || card.chatLanguages.some((l) => !LANGS.includes(l))))
    p.push('chatLanguages 는 ko · en · ja · zh 목록');
  else if (card.primaryLanguage && card.chatLanguages && !card.chatLanguages.includes(card.primaryLanguage)) p.push('기본 언어는 chatLanguages 안에');
  if (card.koreanLevel !== undefined && !['none', 'basic', 'conversational', 'fluent'].includes(card.koreanLevel)) p.push('koreanLevel 은 none · basic · conversational · fluent');
  if (card.commute !== undefined) {
    const m = card.commute?.minute, b = card.commute?.backMinutes ?? 1;
    if (!Number.isInteger(m) || m < 0 || m > 59) p.push('commute.minute 는 0~59 정수');
    if (!Number.isFinite(b) || b <= 0 || b > 600) p.push('commute.backMinutes 는 0보다 큰 숫자 (최대 600)');
  }
  return p;
}

/** cards 폴더의 카드를 모두 읽는다. 하나라도 틀리면 멈춘다 (틀린 에이전트가 섞여 들어가지 않게) */
export function loadCards(dir) {
  const cards = readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ file: f, card: JSON.parse(readFileSync(join(dir, f), 'utf8')) }));
  return validateCards(cards);
}

/** 서버에서 받은 카드도 파일 카드와 같은 규칙으로 검사한다. */
export function validateCards(items) {
  const cards = items.map((item, i) => item?.card ? item : { file: `server-${i + 1}`, card: item });
  const bad = cards.flatMap(({ file, card }) => cardProblems(card).map((m) => `${file}: ${m}`));
  for (const key of ['loginId', 'nickname']) {
    const seen = new Set();
    for (const { file, card } of cards) {
      if (seen.has(card[key])) bad.push(`${file}: ${key} 겹침 (${card[key]})`);
      seen.add(card[key]);
    }
  }
  if (bad.length) throw new Error(`카드 오류\n  ${bad.join('\n  ')}`);
  return cards.map((c) => withPersonality(c.card));
}

/** 섬 · 프로필에 보낼 외모. 성별로 기본 머리 모양을 정한다 (남자 짧은 머리 · 여자 단발, character.js baseHair) */
export function lookOf(card) {
  return {
    ...BASE_LOOK,
    gender: card.gender,
    hairStyle: card.gender === 'f' ? 'bob' : 'short',
    skin: card.look.skin, hair: card.look.hair, shirt: card.look.shirt, pants: card.look.pants,
  };
}
