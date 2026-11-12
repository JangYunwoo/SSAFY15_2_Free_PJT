// 레이싱 센터 혼자 하기: 서버가 AI 자리에 앉힌 에이전트(이름 · 섬 옷)를 앞 자리부터 넣는다. 모자란 자리는 섬 주민 AI 그대로.
// 에이전트는 자기 섬 옷 그대로 (주민 AI 처럼 레이싱 슈트로 바꾸지 않음). 이름은 innerHTML 에도 쓰이니 꺾쇠 · 따옴표를 뺀다 (agentDrivers.safeName 과 같음).
const safeName = (name: unknown): string => String(name ?? '').replace(/[<>&"'`]/g, '').trim().slice(0, 12);

export interface SeatDriver {
  name: string;
  look?: unknown;
}

export function withAgentDrivers<T extends { aiDrivers?: SeatDriver[] }>(people: T, agents: readonly { name: string; look?: unknown }[] | null | undefined): T {
  if (!agents?.length) return people;
  const base = people.aiDrivers ?? [];
  const n = Math.max(base.length, agents.length);
  const aiDrivers: SeatDriver[] = [];
  for (let i = 0; i < n; i++) {
    const a = agents[i];
    const name = a ? safeName(a.name) : '';
    aiDrivers.push(a && name ? { name, look: a.look ?? undefined } : (base[i] ?? { name: 'AI' }));
  }
  return { ...people, aiDrivers };
}
