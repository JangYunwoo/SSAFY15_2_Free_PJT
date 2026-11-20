// 발표 시연 NPC 종빈 · 현민 (서버 demo/DemoTrio.java, 2026-11-20)
//  서버가 자리 · 동작을 정해 섬 모두에게 { t:'demo-npc', list:[{ id:'npc-<code>', name, x, z, yaw, a, pl, ts, look? }] } 로 알린다.
//  화면은 이 둘을 다른 접속자(others)처럼 그린다 → 이름표 · 말풍선({t:'chat', id}) · 감정표현({t:'emote', id})이 다른 주민과 같은 길로 보인다.
export const DEMO_NPC_PREFIX = 'npc-';
export const isDemoNpc = id => typeof id === 'string' && id.startsWith(DEMO_NPC_PREFIX);

/** 서버 알림 하나를 others 에 반영. 처음 보는 NPC 는 외형(look)이 온 알림에서 만든다. groundY(x, z): 발밑 높이 */
export function applyDemoNpcs(others, m, groundY = () => 0) {
  for (const e of Array.isArray(m?.list) ? m.list : []) {
    if (!isDemoNpc(e?.id) || ![e.x, e.z].every(Number.isFinite)) continue;
    const indoor = typeof e.pl === 'string' && e.pl.startsWith('space:'); // 집 안: 방 바닥 (방 좌표라 섬 땅 높이를 쓰지 않음)
    const p = { id: e.id, x: e.x, y: indoor ? 0 : groundY(e.x, e.z), z: e.z, yaw: Number(e.yaw) || 0, a: e.a || 'idle', pl: e.pl || 'world', ts: e.ts,
      on: e.on ?? null, ...(Number.isInteger(e.st) ? { st: e.st } : {}) }; // on · st: 진행자 차에 탄 자리
    const r = others.list.get(e.id);
    if (!r) {
      if (e.look && typeof e.look === 'object') others.add({ ...p, name: e.name, look: e.look });
      continue;
    }
    if (e.look && typeof e.look === 'object' && JSON.stringify(e.look) !== JSON.stringify(r.look)) others.look(e.id, e.look);
    others.state([p]);
  }
}
