#!/usr/bin/env node
// 7번 작업 9장 CI — 물고기 도감 데이터 검사 (DB 없이 돈다)
//
//   node scripts/check-fish-catalog.mjs           # 문제가 있으면 exit 1
//
// 1. 카탈로그 스키마 (backend/src/main/resources/fishing/fish-catalog.v2.json): 필드 · 형 · 범위 · 200종 · 기존 6종 code
//    · 구분(kind: 물고기 · 갑각류 · 두족류, 두족류는 바다만)
// 2. 중복 code · 이름
// 3. 확률 합: 접근 방식별 등급 확률 합 100, 구역 × 접근 방식마다 (그 접근 방식 전용 어종) 추첨 풀이 비지 않고 합 1, 비싼 순(순위) = 기준가 내림차순 (같은 값은 허용)
// 4. 공개 어종은 2D 가 있다 (frontend/src/fishdex/fishSilhouette.js 체형) + 특징 글 · 출처
// 5. 저장소에 들어온 물고기 GLB (frontend/public/models/fish/**, assets/fish/**) 파싱 · 크기 예산 (상세 1.5MB · LOD 500KB)
//    — 승인된 생성 결과는 서버 저장소에 있고 서버 GlbValidator 가 검사한다. 지금 저장소에는 물고기 GLB 가 없다.

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const GRADES = ['S+', 'S', 'A', 'B', 'C'];
export const ACCESS = ['SHORE', 'COASTAL_BOAT', 'OFFSHORE_BOAT'];
export const LEGACY = ['MINNOW', 'ANCHOVY', 'JACK_MACKEREL', 'MACKEREL', 'ROCKFISH', 'SEA_BREAM'];
export const SPECIES_COUNT = 200;
export const KINDS = ['FISH', 'CRUSTACEAN', 'CEPHALOPOD'];
export const GLB_BUDGET = { detail: 1.5 * 1024 * 1024, lod: 500 * 1024 };
export const FISH_GLB_DIRS = ['frontend/public/models/fish', 'assets/fish'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;

/** 카탈로그 · 구역 · 2D 체형 목록 → 오류 목록 (빈 목록 = 통과) */
export function checkCatalog(catalog, zones, shapes) {
  const errors = [];
  const species = Array.isArray(catalog?.species) ? catalog.species : [];
  if (!isStr(catalog?.ruleVersion)) errors.push('ruleVersion 없음');
  if (species.length !== SPECIES_COUNT) errors.push(`어종 수 ${species.length} ≠ ${SPECIES_COUNT}`);
  const zoneCodes = new Set((zones?.zones || []).map((z) => z.code));
  const codes = new Map(), names = new Map();
  for (const [i, s] of species.entries()) {
    const at = `species[${i}] ${s?.code ?? '?'}`;
    if (!/^[A-Z][A-Z0-9_]{1,31}$/.test(s?.code || '')) errors.push(`${at}: code 형식`);
    if (!isStr(s?.name) || s.name.length > 40) errors.push(`${at}: name`);
    if (!Number.isInteger(s?.rank) || s.rank < 1) errors.push(`${at}: rank`);
    if (!GRADES.includes(s?.grade)) errors.push(`${at}: grade ${s?.grade}`);
    if (!['SEA', 'FRESH'].includes(s?.water)) errors.push(`${at}: water`);
    if (!KINDS.includes(s?.kind)) errors.push(`${at}: kind ${s?.kind}`);
    else if (s.kind === 'CEPHALOPOD' && s.water !== 'SEA') errors.push(`${at}: 두족류는 바다에만 산다`);
    if (!Array.isArray(s?.zones) || !s.zones.length) errors.push(`${at}: zones 없음`);
    else for (const z of s.zones) if (!zoneCodes.has(z)) errors.push(`${at}: 모르는 구역 ${z}`);
    if (!ACCESS.includes(s?.minAccess)) errors.push(`${at}: minAccess`);
    if (!Array.isArray(s?.cm) || s.cm.length !== 2 || !(s.cm[0] > 0) || !(s.cm[1] >= s.cm[0])) errors.push(`${at}: cm 범위`);
    if (!Number.isInteger(s?.weight) || s.weight < 0) errors.push(`${at}: weight`);
    if (!isNum(s?.difficulty) || s.difficulty < 0 || s.difficulty > 1) errors.push(`${at}: difficulty`);
    if (!Number.isInteger(s?.basePrice) || s.basePrice < 1) errors.push(`${at}: basePrice`);
    if (!/^#[0-9a-fA-F]{6}$/.test(s?.color || '')) errors.push(`${at}: color`);
    // 공개 어종의 2D: 저장소 안 코드 실루엣 체형 + 특징 글 + 출처
    if (s?.visible !== false) {
      if (!shapes.includes(s?.shape)) errors.push(`${at}: 2D 체형(shape) 없음 · ${s?.shape}`);
      if (!isStr(s?.traits)) errors.push(`${at}: 2D 특징 글(traits) 없음`);
      if (!Array.isArray(s?.sources) || !s.sources.length) errors.push(`${at}: 출처(sources) 없음`);
    }
    if (s?.code) { if (codes.has(s.code)) errors.push(`code 중복 ${s.code}`); codes.set(s.code, s); }
    if (s?.name) { if (names.has(s.name)) errors.push(`이름 중복 ${s.name}`); names.set(s.name, s); }
  }
  for (const c of LEGACY) if (!codes.has(c)) errors.push(`기존 code 없음: ${c}`);
  const ranks = species.map((s) => s.rank);
  if (new Set(ranks).size !== ranks.length) errors.push('rank 중복');
  const sorted = [...species].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < sorted.length; i++) {
    const [hi, lo] = [sorted[i - 1], sorted[i]];
    if (GRADES.indexOf(hi.grade) > GRADES.indexOf(lo.grade)) errors.push(`등급 순서: ${hi.code} < ${lo.code}`);
    if (!(hi.basePrice >= lo.basePrice)) errors.push(`비싼 순서: ${hi.code} ${hi.basePrice} < ${lo.code} ${lo.basePrice}`);
  }
  for (const a of ACCESS) {
    const mix = catalog?.accessGradeMix?.[a];
    if (!mix) { errors.push(`${a} 등급 확률 없음`); continue; }
    const keys = Object.keys(mix).sort();
    if (keys.join() !== [...GRADES].sort().join()) errors.push(`${a} 등급 확률 칸: ${keys.join(',')}`);
    if (Object.values(mix).some((v) => !isNum(v) || v < 0 || v > 100)) errors.push(`${a} 등급 확률 범위`);
    const sum = Object.values(mix).reduce((x, y) => x + y, 0);
    if (Math.abs(sum - 100) > 1e-9) errors.push(`${a} 등급 확률 합 ${sum} ≠ 100`);
  }
  const share = (catalog?.sizeClasses || []).reduce((x, c) => x + (c.share || 0), 0);
  if (Math.abs(share - 100) > 1e-9) errors.push(`크기 비율 합 ${share} ≠ 100`);
  // 구역 × 접근 방식: 구역이 허용하는 접근 방식마다 추첨 풀이 비지 않고, 다시 나눈 등급 확률 합이 1
  //  (물가 · 배 구분 없이 같은 어종 — 강 · 바다는 구역이 가른다. 서버 FishingRules.Access#catches)
  for (const z of zones?.zones || []) {
    for (const a of z.access || []) {
      const here = species.filter((s) => s.visible !== false && s.weight > 0 && s.zones?.includes(z.code));
      const mix = catalog?.accessGradeMix?.[a] || {};
      const grades = GRADES.filter((g) => mix[g] > 0 && here.some((s) => s.grade === g));
      if (!grades.length) { errors.push(`${z.code}/${a}: 낚을 어종이 없음`); continue; }
      const total = grades.reduce((x, g) => x + mix[g], 0);
      const p = grades.reduce((x, g) => x + mix[g] / total, 0);
      if (Math.abs(p - 1) > 1e-9) errors.push(`${z.code}/${a}: 풀 확률 합 ${p}`);
    }
  }
  return errors;
}

/** GLB 한 개: 머리(glTF · 버전 2 · 전체 길이) · 첫 청크 JSON 파싱 · 크기 예산 */
export function checkGlb(buf, budget, name = 'glb') {
  const errors = [];
  if (buf.length > budget) errors.push(`${name}: ${buf.length}B > 예산 ${budget}B`);
  if (buf.length < 20) return [...errors, `${name}: 너무 짧음`];
  if (buf.toString('ascii', 0, 4) !== 'glTF') errors.push(`${name}: glTF 머리 없음`);
  if (buf.readUInt32LE(4) !== 2) errors.push(`${name}: glTF 버전 ${buf.readUInt32LE(4)} ≠ 2`);
  if (buf.readUInt32LE(8) !== buf.length) errors.push(`${name}: 길이 ${buf.readUInt32LE(8)} ≠ 파일 ${buf.length}`);
  const jsonLen = buf.readUInt32LE(12);
  if (buf.toString('ascii', 16, 20) !== 'JSON') errors.push(`${name}: 첫 청크가 JSON 이 아님`);
  else {
    try {
      const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
      if (!json.asset || String(json.asset.version) !== '2.0') errors.push(`${name}: asset.version ≠ 2.0`);
      if (!Array.isArray(json.meshes) || !json.meshes.length) errors.push(`${name}: 메시 없음`);
    } catch { errors.push(`${name}: JSON 청크 파싱 실패`); }
  }
  return errors;
}

/** 이름이 -lod.glb · .lod.glb 면 LOD 예산, 아니면 상세 예산 */
export const glbBudget = (file) => (/[.-]lod\.glb$/i.test(file) ? GLB_BUDGET.lod : GLB_BUDGET.detail);

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out); else if (p.toLowerCase().endsWith('.glb')) out.push(p);
  }
  return out;
}

export async function main(root = ROOT) {
  const catalog = JSON.parse(readFileSync(join(root, 'backend/src/main/resources/fishing/fish-catalog.v2.json'), 'utf8'));
  const zones = JSON.parse(readFileSync(join(root, 'backend/src/main/resources/fishing/zones.v1.json'), 'utf8'));
  const { FISH_SHAPES } = await import(pathToFileURL(join(root, 'frontend/src/fishdex/fishSilhouette.js')).href);
  const errors = checkCatalog(catalog, zones, FISH_SHAPES);
  const glbs = FISH_GLB_DIRS.flatMap((d) => walk(join(root, d)));
  for (const f of glbs) errors.push(...checkGlb(readFileSync(f), glbBudget(f), relative(root, f)));
  console.log(`물고기 카탈로그 ${catalog.species?.length ?? 0}종 · GLB ${glbs.length}개 검사`);
  if (errors.length) {
    console.error('검사 실패:\n- ' + errors.join('\n- '));
    return 1;
  }
  console.log('검사 통과');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exit(await main());
