// ============================================================
//  AI 시민 6단계 시험 시나리오 도구: 격리 일회용 DB 의 집값 바꾸기 · 되돌리기 (docs/agents/ai-citizen-home-price-replan.md)
//
//  node agents/ai-citizen/experiments/price-scenario.mjs set --container <일회용 postgres 컨테이너> --parcel GARDEN-HOME --price 2600 \
//       --reason "6단계 사례 A" --log <로그 파일>
//  node agents/ai-citizen/experiments/price-scenario.mjs restore --container <…> --log <로그 파일>   # 로그의 마지막 변경을 되돌림
//
//  - 서버가 읽는 실제 값(property_parcels.base_price)을 바꾼다: 매물 목록 · precheck · 구매 API 가 모두 같은 값을 본다.
//    가격 이력(property_price_history)은 DB 트리거가 한 줄 남긴다 (가격 버전).
//  - 운영 관리자 가격 변경 기능이 아니다. Docker 컨테이너 안 psql 로만 닿고, 컨테이너 포트가 127.0.0.1 에만 열려 있어야 하며
//    이름에 ai-citizen 이 있어야 한다 (일회용 시험 DB 표시). 그 밖이면 거절.
//  - 로그(JSON 한 줄씩): 시각 · parcel · 이전/새 가격 · 판매 상태 · 가격 버전 · 이유 · 변경 주체(scenario-tool).
// ============================================================
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CODE = /^[A-Z0-9-]{2,40}$/;

/** 일회용 시험 DB 인가: 이름에 ai-citizen · 포트가 127.0.0.1 에만 */
export function assertIsolatedContainer(name, portOf = (n) => execFileSync('docker', ['port', n], { encoding: 'utf8' })) {
  if (!/^ai-citizen-[a-z0-9-]+$/.test(String(name))) throw new Error(`일회용 시험 DB 컨테이너가 아닙니다: ${name}`);
  const ports = String(portOf(name)).trim().split(/\r?\n/).filter(Boolean);
  if (!ports.length || ports.some((l) => !/-> 127\.0\.0\.1:\d+$/.test(l.trim()))) throw new Error(`컨테이너 포트가 127.0.0.1 에만 열려 있지 않습니다: ${ports.join(' | ')}`);
  return true;
}

function psql(container, sql) {
  return execFileSync('docker', ['exec', '-i', container, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-t', '-A', '-F', '|', '-v', 'ON_ERROR_STOP=1'],
    { input: sql, encoding: 'utf8' }).trim();
}

function factsOf(container, parcel) {
  const row = psql(container, `SELECT p.id, p.base_price, p.sale_status, (SELECT id FROM property_price_history h WHERE h.parcel_id=p.id ORDER BY recorded_at DESC, id DESC LIMIT 1)
    FROM property_parcels p WHERE p.parcel_code='${parcel}';`);
  if (!row) throw new Error(`매물 없음: ${parcel}`);
  const [id, price, status, revision] = row.split('|');
  return { parcelId: id, price: Number(price), status, priceRevision: revision ? Number(revision) : null };
}

/** 가격 바꾸기 (base_price). 같은 가격이면 바꾸지 않음 */
export function setPrice({ container, parcel, price, reason, log, now = () => new Date().toISOString() }) {
  if (!CODE.test(String(parcel))) throw new Error(`parcel 코드 형식: ${parcel}`);
  if (!(Number.isInteger(price) && price > 0)) throw new Error(`가격은 양의 정수: ${price}`);
  if (!reason) throw new Error('--reason 이 필요합니다');
  assertIsolatedContainer(container);
  const before = factsOf(container, parcel);
  if (before.price !== price) psql(container, `UPDATE property_parcels SET base_price=${price} WHERE parcel_code='${parcel}';`);
  const after = factsOf(container, parcel);
  const entry = { at: now(), by: 'scenario-tool', action: 'set', container, parcel, parcelId: after.parcelId, reason: String(reason).slice(0, 200),
    before: { price: before.price, status: before.status, priceRevision: before.priceRevision }, after: { price: after.price, status: after.status, priceRevision: after.priceRevision } };
  if (log) appendFileSync(log, JSON.stringify(entry) + '\n');
  return entry;
}

/** 로그의 마지막 set 을 되돌림 (이전 가격으로) */
export function restoreLast({ container, log, now = () => new Date().toISOString() }) {
  if (!log || !existsSync(log)) throw new Error('되돌릴 로그가 없습니다');
  const last = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.action === 'set').at(-1);
  if (!last) throw new Error('로그에 set 이 없습니다');
  const entry = setPrice({ container, parcel: last.parcel, price: last.before.price, reason: `restore: ${last.reason}`, log: null, now });
  const out = { ...entry, action: 'restore', restoresAt: last.at };
  appendFileSync(log, JSON.stringify(out) + '\n');
  return out;
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const opt = (k) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : null; };
  const container = opt('container'), log = opt('log');
  const out = cmd === 'set' ? setPrice({ container, parcel: opt('parcel'), price: Number(opt('price')), reason: opt('reason'), log })
    : cmd === 'restore' ? restoreLast({ container, log })
    : (() => { throw new Error('사용: set | restore'); })();
  console.log(JSON.stringify(out));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(); } catch (e) { console.error(e.message); process.exit(1); }
}
