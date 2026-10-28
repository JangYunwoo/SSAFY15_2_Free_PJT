// 농부의마켓 노점 진열품 검사: 뜬 물건 · 파고든 물건 · 끈 · 고리 없이 매달린 물건 · 그릇 밖 · 꽃줄기
//  실행: node scripts/check-market-wares.mjs [--json]   (문제가 있으면 종료 코드 1)
import { stallWares, WARE_STALLS } from '../src/game/gyeongdongWares.js';
import { checkStall } from '../src/game/wareChecks.js';

const all = [];
let count = 0;
for (const id of WARE_STALLS) {
  const w = stallWares(id), probs = checkStall(w);
  count += w.items.filter((it) => it.shape && !it.fixed).length;
  all.push(...probs);
  console.log(`${id.padEnd(10)} 물건 ${String(w.items.filter((it) => !it.fixed).length).padStart(3)} · 문제 ${probs.length}`);
}
const KIND = { float: '뜸', unstable: '받침 밖 무게중심', penetrate: '파고듦', outside: '그릇 밖', hang: '매달림', stem: '꽃줄기' };
if (process.argv.includes('--json')) console.log(JSON.stringify(all, null, 1));
else for (const p of all) console.log(`  [${KIND[p.kind]}] ${p.id}${p.with ? ` ↔ ${p.with}` : ''} — ${p.detail}`);
console.log(`검사한 몸통 ${count} · 문제 ${all.length}`);
process.exit(all.length ? 1 : 0);
