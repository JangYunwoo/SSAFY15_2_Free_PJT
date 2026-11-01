#!/usr/bin/env node
// MR 파이프라인의 "CI 선택 보고" (10번 I-1). 같은 파이프라인 잡들이 남긴 ci-report/ 를 모아 ci-report/summary.md 를 쓴다.
//   node scripts/ci-report.mjs [<ci-report dir>] [--changed <바뀐 파일 수>]
// 입력: ci-report/jobs/<잡>/job.json ({job, status}, .test after_script 가 씀) 과 그 잡의 보고 JSON
//   (backend.json · backend-postgres.json · frontend.json · frontend-build.json · migration.json · migration-upgrade.json)
//   그리고 backend-plan.txt (선택기가 고른 이유 줄). 정해 둔 필드만 옮긴다 — 환경 변수 · 알 수 없는 필드는 보고에 들어가지 않는다.
// 토큰 · API 호출 없음.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 보고에 옮기는 필드 (이 밖의 값은 버린다).
const FIELDS = ['plan', 'shard', 'mode', 'suite', 'selection', 'reason', 'result', 'selected', 'buildOnly',
  'executed', 'skipped', 'failed', 'changes', 'seconds'];
const LISTS = ['patterns', 'deferredPostgres', 'added', 'changed', 'violations', 'contractWarnings'];
const LIST_LIMIT = 15;
const TEXT_LIMIT = 200;

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};

// 마크다운 표를 깨는 문자와 너무 긴 값을 정리한다.
export function clean(value) {
  const text = String(value ?? '').replace(/[\r\n|`<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text;
}

function pick(report) {
  const out = {};
  if (!report || typeof report !== 'object') return out;
  for (const field of FIELDS) {
    const value = report[field];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') out[field] = value;
  }
  for (const field of LISTS) {
    if (Array.isArray(report[field])) out[field] = report[field].filter((item) => typeof item === 'string');
  }
  return out;
}

export function collect(dir) {
  const jobsDir = join(dir, 'jobs');
  if (!existsSync(jobsDir)) return [];
  return readdirSync(jobsDir)
    .filter((name) => statSync(join(jobsDir, name)).isDirectory())
    .sort()
    .map((name) => {
      const folder = join(jobsDir, name);
      const meta = readJson(join(folder, 'job.json')) || {};
      const reports = {};
      for (const file of readdirSync(folder).sort()) {
        if (file === 'job.json' || !file.endsWith('.json')) continue;
        reports[file.replace(/\.json$/, '')] = pick(readJson(join(folder, file)));
      }
      const planFile = join(folder, 'backend-plan.txt');
      const planLines = existsSync(planFile)
        ? readFileSync(planFile, 'utf8').split('\n').filter((line) => line.startsWith('backend-test-plan:')).slice(0, 5)
        : [];
      return { job: typeof meta.job === 'string' ? meta.job : name, status: typeof meta.status === 'string' ? meta.status : 'unknown', reports, planLines };
    });
}

const STATUS = { success: '성공', failed: '실패', canceled: '취소', unknown: '?' };

function counts(report) {
  const parts = [];
  if (report.executed !== undefined) parts.push(`실행 ${report.executed}`);
  if (report.failed !== undefined) parts.push(`실패 ${report.failed}`);
  if (report.skipped !== undefined) parts.push(`건너뜀 ${report.skipped}`);
  if (report.selected !== undefined) parts.push(`고른 파일 ${report.selected}`);
  return parts.join(' · ') || '-';
}

function selection(name, report) {
  if (report.plan) return `\`${clean(report.plan)}\`${report.shard ? ` (shard ${clean(report.shard)})` : ''}${report.selection ? ` · ${clean(report.selection)}` : ''}`;
  if (report.mode) return `\`${clean(report.mode)}\` ${clean(report.suite || '')}${report.buildOnly ? ' · build-only' : ''}`;
  if (report.result) return clean(report.result);
  if (name === 'migration') return `새 파일 ${(report.added || []).length} · 위반 ${(report.violations || []).length} · 경고 ${(report.contractWarnings || []).length}`;
  if (report.changes !== undefined) return `마이그레이션 변경 ${report.changes}`;
  return '-';
}

export function render(jobs, { changed } = {}) {
  const lines = ['# CI 선택 보고', ''];
  if (changed !== undefined && changed !== null) lines.push(`- 바뀐 파일: ${changed}개`);
  lines.push(`- 보고한 잡: ${jobs.length}개`, '');
  if (!jobs.length) {
    lines.push('잡 보고가 없다 (테스트 잡이 돌지 않은 파이프라인).', '');
    return `${lines.join('\n')}\n`;
  }
  lines.push('| 잡 | 결과 | 보고 | 선택 | 이유 | 실행 수 | 초 |', '|---|---|---|---|---|---|---|');
  const details = [];
  for (const { job, status, reports, planLines } of jobs) {
    const names = Object.keys(reports);
    if (!names.length) {
      const note = status === 'success' ? '보고 없음 — 통과 캐시로 건너뜀(같은 입력이 이미 통과) 또는 보고를 쓰지 않는 잡' : '보고 없음';
      lines.push(`| ${clean(job)} | ${STATUS[status] || clean(status)} | - | - | ${note} | - | - |`);
      continue;
    }
    for (const name of names) {
      const report = reports[name];
      lines.push(`| ${clean(job)} | ${STATUS[status] || clean(status)} | ${clean(name)} | ${selection(name, report)} | ${clean(report.reason || '-')} | ${counts(report)} | ${report.seconds ?? '-'} |`);
      for (const list of LISTS) {
        const items = report[list] || [];
        if (!items.length) continue;
        const shown = items.slice(0, LIST_LIMIT).map((item) => `\`${clean(item)}\``).join(', ');
        details.push(`- ${clean(job)} · ${clean(name)} · ${list}: ${shown}${items.length > LIST_LIMIT ? ` 외 ${items.length - LIST_LIMIT}개` : ''}`);
      }
    }
    for (const line of planLines) details.push(`- ${clean(job)} · 선택 이유: ${clean(line)}`);
  }
  if (details.length) lines.push('', '## 자세히', '', ...details);
  lines.push('', '테스트 수 · 실패 목록은 MR 의 테스트 요약(JUnit) 위젯에 있다.');
  return `${lines.join('\n')}\n`;
}

export function main(argv = process.argv.slice(2)) {
  let dir = 'ci-report';
  let changed;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--changed') {
      const value = Number.parseInt(argv[i + 1], 10);
      changed = Number.isFinite(value) ? value : undefined;
      i += 1;
    } else {
      dir = argv[i];
    }
  }
  mkdirSync(resolve(dir), { recursive: true });
  const markdown = render(collect(resolve(dir)), { changed });
  writeFileSync(join(resolve(dir), 'summary.md'), markdown);
  process.stdout.write(markdown);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
