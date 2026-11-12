// 레이싱 "AI로 채우기" = 쉬고 있는 에이전트 (실제 플레이어 계정, backend RacingAgentDrivers).
// 운전은 화면 AI 그대로, 에이전트는 이름 · 생김새(섬 옷)만 준다. 받은 에이전트는 잠시 나에게 묶이고, 판을 만들 때 id 를 실어 보내면
// 서버가 그 판 결과를 에이전트 기록 · 경험치로 남긴다. 손님 · 서버 실패 · 쉬는 에이전트가 없으면 빈 목록 (예전 AI 이름 그대로).
import { call } from '../api/v1.js';

export interface AgentDriver {
  id: string;
  name: string;
  /** 섬 생김새 (캐릭터를 안 만들었으면 null) */
  look: unknown;
}

/** 한 번에 받는 상한 (서버와 같음) */
export const MAX_AGENT_DRIVERS = 21;

/** 화면에 그대로 넣어도 되는 이름 (innerHTML 쓰는 곳이 있어 꺾쇠 · 따옴표를 뺀다) */
export function safeName(name: unknown): string {
  return String(name ?? '').replace(/[<>&"'`]/g, '').trim().slice(0, 12);
}

export async function fetchAgentDrivers(count: number): Promise<AgentDriver[]> {
  const n = Math.max(0, Math.min(MAX_AGENT_DRIVERS, Math.round(count) || 0));
  if (n === 0) return [];
  try {
    const r = (await call('GET', `/racing/agent-drivers?count=${n}`, null, null, 5000)) as { drivers?: { id?: unknown; name?: unknown; look?: unknown }[] };
    return (r?.drivers ?? [])
      .map((d) => ({ id: String(d.id ?? ''), name: safeName(d.name), look: d.look ?? null }))
      .filter((d) => d.id && d.name)
      .slice(0, n);
  } catch {
    return [];
  }
}

/** 내 섬 생김새 (회원만, 실패 · 손님이면 null) */
export async function fetchMyLook(): Promise<unknown> {
  try {
    const r = (await call('GET', '/me/customization', null, null, 5000)) as { look?: unknown };
    return r?.look ?? null;
  } catch {
    return null;
  }
}
