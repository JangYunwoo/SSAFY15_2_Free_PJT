// ============================================================
//  6인방 브라우저 목소리 고르기 (4번 작업 2단계) — three 없는 순수 함수
//  프로필은 서버 npc/voices.json (GET /api/v1/npcs/voices) 의 voices[code]
//  - pickVoice: speechSynthesis 목소리 중 prefer 이름 일부와 맞는 첫 목소리 (prefer 순서대로)
//  - profileAt: 섬 시각(분)에 맞춘 { voice?, pitch, rate } — moods 구간이면 그 값, 맞는 목소리가 없으면 pitchIfNoMatch
// ============================================================

const DAY = 24 * 60;

/** "HH:mm" → 분 ("24:00" 은 1440) */
export function minuteOf(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + (m || 0);
}

/** 한국어 목소리 중 prefer 이름 일부와 맞는 첫 목소리. 없으면 null */
export function pickVoice(voices, prefer = []) {
  const ko = (voices || []).filter((v) => v?.lang?.toLowerCase().startsWith('ko'));
  for (const want of prefer) {
    const w = String(want).toLowerCase();
    const hit = ko.find((v) => String(v.name || '').toLowerCase().includes(w));
    if (hit) return hit;
  }
  return null;
}

/** 섬 시각(분)이 from~to 안인가 (from 이 to 보다 늦으면 자정을 넘음) */
export function inRange(minute, from, to) {
  const m = ((minute % DAY) + DAY) % DAY, a = minuteOf(from), b = minuteOf(to);
  return a <= b ? m >= a && m < b : m >= a || m < b;
}

/**
 * 프로필 → 이 시각의 브라우저 값. voices 를 주면 목소리도 고른다.
 * 맞는 목소리가 없으면 첫 한국어 목소리 + pitchIfNoMatch (남자 목소리가 없을 때 여성 목소리를 낮춤).
 * moods 는 맞는 목소리를 찾았을 때만 pitch 를 덮는다 (못 찾았으면 낮춘 pitch 유지) — rate 는 언제나 덮음
 */
export function profileAt(profile, islandMinutes, voices = null) {
  const b = profile?.browser || {};
  const voice = voices ? pickVoice(voices, b.prefer) : null;
  const matched = !voices || !!voice;
  let pitch = matched ? (b.pitch ?? 1) : (b.pitchIfNoMatch ?? b.pitch ?? 1);
  let rate = b.rate ?? 1;
  const mood = islandMinutes == null ? null : (profile?.moods || []).find((x) => inRange(islandMinutes, x.from, x.to));
  if (mood) {
    rate = mood.rate ?? rate;
    if (matched) pitch = mood.pitch ?? pitch;
  }
  const out = { pitch, rate };
  if (voice) out.voice = voice;
  return out;
}

// ── 게임 안 적용 (4번 작업 6단계) ──────────────────────────────

/** 계획표 people.{code}.voice (6인방만) → 화면 정의 def.voice 에 붙임. 붙인 수 */
export function adoptVoices(defs, people) {
  let n = 0;
  for (const def of defs || []) {
    const voice = people?.[def.code]?.voice;
    if (voice) { def.voice = voice; n++; }
  }
  return n;
}

/**
 * 주민이 말할 브라우저 목소리 값: 6인방(def.voice)은 섬 시각에 맞춘 { voice?, pitch, rate },
 * 나머지는 지금처럼 숫자 pitch (NpcSpeaker.browserSay 가 둘 다 받음). voices 가 비었으면 목소리 고르기 없이 값만
 */
export function speakingVoice(def, islandMinutes, voices = null) {
  if (!def?.voice) return def?.pitch ?? 1;
  return profileAt(def.voice, islandMinutes, voices?.length ? voices : null);
}
