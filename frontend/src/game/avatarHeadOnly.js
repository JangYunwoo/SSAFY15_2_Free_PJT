// 캐릭터를 "머리통만" 보이게 (그린 차 몸통에 묻힌 운전자 등 · 레이싱 · 섬 공용)
//  머리 관절(joints.head) 아래(얼굴 · 머리카락 · 모자 · 안경)만 남기고, 머리로 가는 길 옆의 몸 · 팔 · 손 · 다리 · 등 소품은 visible=false
//  감추기 전 보이던 것만 기억했다가 showWholeAvatar 가 그대로 되돌림 (원래 숨어 있던 것은 계속 숨김). 여러 번 불러도 됨
const KEY = 'shownBeforeHeadOnly';

/** 머리 관절: 넘겨준 head → root.userData.head → Avatar 처럼 joints.head */
function headOf(root, head) {
  return head ?? root?.userData?.head ?? root?.joints?.head ?? null;
}

/** root 에서 머리(head) 갈래만 남기고 나머지는 숨긴다. 머리를 못 찾으면 아무것도 안 함 · 숨겼는지 돌려줌 */
export function keepHeadOnly(root, head) {
  const obj = root?.isObject3D ? root : root?.root;
  head = headOf(root, head);
  if (!obj || !head) return false;
  showWholeAvatar(obj);
  // 머리 → root 로 올라가며 길에 없는 옆 갈래를 숨김 (자식이 visible=true 로 바뀌어도 부모가 숨어 있으면 안 그려짐)
  let found = false;
  for (let o = head; o && o.parent; o = o.parent) {
    for (const c of o.parent.children) {
      if (c === o) continue;
      c.userData[KEY] = c.visible;
      c.visible = false;
    }
    if (o.parent === obj) { found = true; break; }
  }
  if (!found) { showWholeAvatar(obj); return false; }
  obj.userData.headOnly = true;
  return true;
}

/** keepHeadOnly 로 숨긴 것을 되돌림 (자리에서 내릴 때 · 같은 캐릭터를 다시 쓸 때) */
export function showWholeAvatar(root) {
  const obj = root?.isObject3D ? root : root?.root;
  if (!obj) return;
  obj.traverse((c) => {
    if (KEY in c.userData) { c.visible = c.userData[KEY]; delete c.userData[KEY]; }
  });
  delete obj.userData.headOnly;
}

