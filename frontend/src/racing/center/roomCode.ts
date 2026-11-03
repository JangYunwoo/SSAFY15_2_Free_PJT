/** 멀티 방 코드: 서버가 만드는 6자리 (I · O · 0 · 1 없이, RacingRoomService.CODE_CHARS). */
const CODE = /[A-HJ-NP-Z2-9]{6}/;

/** 붙여 넣은 글(복사한 초대 문구 통째 · 소문자 · 띄어쓰기)에서 방 코드만. 없으면 ''. */
export function roomCodeFrom(text: string): string {
  const up = text.toUpperCase();
  const labelled = up.match(/코드\s*[:：]?\s*([A-HJ-NP-Z2-9]{6})(?![A-Z0-9])/);
  if (labelled) return labelled[1];
  for (const token of up.split(/[^A-Z0-9]+/)) if (token.length === 6 && CODE.test(token)) return token;
  return '';
}

/** 친구에게 보낼 초대 문구 (코드 복사 버튼). */
export function roomInvite(code: string, tierName: string, mapName: string): string {
  return `동글서울 레이싱 방에 들어와요! 🏁 코드: ${code} (${tierName} · ${mapName}) — 레이싱 센터 → 멀티 → 코드로 참가에 붙여 넣기`;
}

/** 클립보드에 (권한 · https 가 아니면 숨은 글상자로). 성공 여부. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }
}
