// ============================================================
//  🙋 주민 부탁 머리 위 표시 (1103)
//  - 부탁 미션(주민이랑 친해지기) 중에만, 할 일이 있는 걸어 다니는 주민 머리 위에만 띄운다 (평소 섬 화면엔 없음)
//    new 오늘 아직 안 받음 → 🙋 · ready 했음, 알리면 끝 → ✅ · 받고 아직 안 함 · 오늘 끝냄 → 없음
//  - 가까운 주민만 (REQUEST_MARK_RANGE) · 미니 놀이 입구 캐릭터에는 안 띄움 (걸어 다니는 쪽이 부탁 주는 주민)
//  - 상태는 서버 수첩(GET /npcs/notebook 의 residents[].requestState) 그대로
// ============================================================
import * as THREE from 'three';

export const REQUEST_MARK_STEP = 'FULFILL_NPC_COMMISSION';
export const REQUEST_MARK_RANGE = 28;
/** 머리 위 표시를 다시 물어보는 간격 (ms) */
export const REQUEST_MARK_REFRESH_MS = 30_000;
const SYMBOLS = { new: '🙋', ready: '✅' };
/** 부탁을 주지만 표시하지 않는 주민: 김싸피는 길잡이 (카드: "김싸피 말고 주민에게") */
const SKIP = new Set(['rangi']);

/** 지금 표시를 켤 때: 회원 · 메인 미션이 주민 부탁 단계일 때만 */
export function requestMarksActive(snapshot, member) {
  return !!member && snapshot?.status === 'ACTIVE' && snapshot.currentStep === REQUEST_MARK_STEP;
}

/** 주민 상태 → 머리 위 기호 (없으면 null) */
export function requestMarkSymbol(state) {
  return SYMBOLS[state] || null;
}

/** 수첩 residents → 표시할 주민 [{ code, name, state }] (김싸피 · 부탁 없는 주민 · 할 일 없는 주민 제외) */
export function requestMarkList(residents) {
  return (residents || []).filter((r) => !SKIP.has(r.code) && requestMarkSymbol(r.requestState))
    .map((r) => ({ code: r.code, name: r.name, state: r.requestState }));
}

/** 받은 퀘스트 칸에 넣는 주민 부탁 코드 (QuestTracker · 부탁 완료 카드 ui.questDone 과 같은 이름) */
export const npcRequestQuestCode = (code) => `npc-request:${code}`;

/**
 * 수첩 residents → 받은 퀘스트 칸의 주민 부탁 줄 (김싸피 포함 · 받은 부탁만: open 아직 · ready 했음, 알리면 끝)
 *  [{ code, npc, title, icon, repeatType: 'DAILY', current, target: 1, status, next }] — 끝낸 부탁 · 아직 안 받은 부탁은 없음
 */
export function npcRequestQuests(residents) {
  return (residents || []).filter((r) => r?.request?.label && (r.request.state === 'open' || r.request.state === 'ready'))
    .map((r) => {
      const ready = r.request.state === 'ready';
      const label = String(r.request.label);
      const title = label.replace(/^\P{L}+/u, '') || label;
      const icon = label.slice(0, label.length - title.length).trim() || '🙋';
      return { code: npcRequestQuestCode(r.code), npc: r.code, title: `${r.name} · ${title}`, icon, repeatType: 'DAILY',
        current: ready ? 1 : 0, target: 1, status: ready ? 'READY_TO_CLAIM' : 'IN_PROGRESS',
        next: ready ? `${r.name}에게 돌아가 알려 주기` : `다 하면 ${r.name}에게 다시 말 걸기` };
    });
}

/** 카드 한 줄: "레미 · 탕탕" (없으면 빈 문자열) */
export function requestMarkNames(list, state) {
  return (list || []).filter((r) => r.state === state).map((r) => r.name).join(' · ');
}

/** 주민마다 머리 위 스프라이트 하나 (기호 그림은 한 번만 만들어 같이 씀) */
export function createRequestMarks(scene) {
  const materials = Object.fromEntries(Object.values(SYMBOLS).map((symbol) => {
    const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.beginPath(); ctx.arc(64, 64, 58, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = '#e0a84a'; ctx.stroke();
    ctx.font = '72px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(symbol, 64, 70);
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    return [symbol, new THREE.SpriteMaterial({ map, depthTest: true, depthWrite: false, toneMapped: false })];
  }));
  const sprites = new Map();
  const sprite = (code) => {
    let s = sprites.get(code);
    if (!s) { s = new THREE.Sprite(materials['🙋']); s.scale.set(0.8, 0.8, 1); s.name = 'npc-request-mark'; s.visible = false; scene.add(s); sprites.set(code, s); }
    return s;
  };
  return {
    /** 주민 하나: symbol 이 없으면 숨김 */
    set(code, symbol, x, y, z) {
      if (!symbol || !materials[symbol]) { const s = sprites.get(code); if (s) s.visible = false; return; }
      const s = sprite(code);
      s.material = materials[symbol]; s.position.set(x, y, z); s.visible = true;
    },
    hideAll() { for (const s of sprites.values()) s.visible = false; },
    dispose() { for (const s of sprites.values()) s.removeFromParent(); Object.values(materials).forEach((m) => { m.map.dispose(); m.dispose(); }); },
  };
}
