import { buildCircuit, cornerRuns, normalizeStroke } from './kartCircuit.js';
import { fitMap } from './kartPresentation.js';
import { HandPen } from './handPen.js';
import { sfx } from '../sfx.js';
import { creations } from '../creations.js';

// ============================================================
//  서킷 그리기 창 (DOM) — 한 붓으로 한 바퀴 그리면 kartCircuit 이 꼬임 검사 → 서킷 생성
//  - 다 그리면(손을 떼면) 바로 판정: 성공하면 f1 메뉴 서킷 맵처럼 도로 · 출발선 · 진행 방향 · 코너 번호 · 부스터 미리보기
//  - 실패하면 이유와 걸린 자리를 빨간 원으로 표시
//  - ✋ 손으로 그리기: 웹캠 검지 끝이 펜 (handPen.js). 검지만 펴면 그리고, 손을 펴면 멈춤.
//    한 바퀴 돌아 시작점 근처로 오면 손을 떼지 않아도 자동으로 마무리
//  - 저장은 회원이면 서버, 손님이면 이번 판 메모리: 그린 선(0~1 정규화)만 남기고 불러올 때 다시 만들고 다시 검증
// ============================================================

const W = 520, H = 360, MIN_MOVE = 2;
const CLOSE_RATIO = 0.12; // analyzeStroke 의 closeTol 과 같은 비율 (그린 선 대각선 기준)

// 내 서킷 보관: 회원은 서버(player_creations kind=kart-circuit), 손님은 이번 판 메모리에만 (creations.js)
const KIND = 'kart-circuit', SLOT = 'default';
export async function loadSavedCircuit(player) {
  const [it] = await creations.list(player, KIND);
  const v = it && { name: it.name, stroke: it.data?.stroke };
  return v && Array.isArray(v.stroke) && v.stroke.length > 2 ? v : null;
}
export function saveCircuit(player, stroke, name) { return creations.put(player, KIND, SLOT, String(name || '').slice(0, 30), { stroke }); }
export function clearSavedCircuit(player) { return creations.remove(player, KIND, SLOT); }

const el = (tag, cls, parent, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; parent?.appendChild(n); return n; };

export class CircuitEditor {
  // hasSaved: 지울 수 있는 내 서킷이 있는지 · hands: 공용 HandInput(없으면 손 그리기 버튼 없음)
  // onUse({ def, info }, stroke) · onCancel() · onDelete() · handOn: 처음부터 손 그리기로 열기
  constructor(parent, { hasSaved = false, hands = null, handOn = false, onUse, onCancel, onDelete }) {
    this.cb = { onUse, onCancel, onDelete };
    this.hands = hands; this.pen = new HandPen();
    const root = this.root = el('div', 'panel kart-draw', parent);
    el('h3', '', root, '🏁 서킷 그리기');
    el('p', 'kart-draw-hint', root, '초록 점에서 출발해 한 붓으로 한 바퀴 그리고 다시 초록 점으로 돌아오세요. 선이 꼬이지 않으면 서킷이 만들어져요. 그린 방향으로 달려요.');
    const c = this.canvas = el('canvas', 'kart-draw-canvas', root);
    c.width = W; c.height = H;
    this.g = c.getContext('2d');
    this.camSlot = el('div', 'kart-draw-cam', root);
    this.status = el('p', 'kart-draw-status', root);
    this.card = el('div', 'kart-draw-card', root);
    const row = el('div', 'btn-row', root);
    const btn = (label, cls, fn) => { const b = el('button', `btn ${cls}`, row, label); b.onclick = () => { sfx.click(); fn(); }; return b; };
    btn('다시 그리기', 'small', () => this.clear());
    this.useBtn = btn('이 서킷으로 달리기', 'small green', () => this.use());
    if (hands) this.handBtn = btn('✋ 손으로 그리기', 'small', () => this.setHand(!this.handMode));
    if (hasSaved) btn('내 서킷 지우기', 'small', () => this.cb.onDelete?.());
    btn('닫기', 'small', () => this.cb.onCancel?.());
    this.bindPointer();
    this.clear();
    if (hands && handOn) this.setHand(true);
  }

  // ---------- 손으로 그리기 ----------
  async setHand(on) {
    if (!this.hands || on === !!this.handMode) return;
    this.handMode = on; this.pen.reset(); this.cursor = null;
    this.handBtn.textContent = on ? '🖱️ 마우스로 그리기' : '✋ 손으로 그리기';
    this.root.classList.toggle('hand', on);
    if (!on) { this.stopHandLoop(); this.camSlot.replaceChildren(); this.render(); return; }
    this.setStatus('카메라를 켜는 중…', '');
    try {
      if (!this.hands.running) { this.ownCam = true; await this.hands.start(); }
    } catch (e) {
      this.handMode = false; this.handBtn.textContent = '✋ 손으로 그리기'; this.root.classList.remove('hand');
      this.setStatus(e?.name === 'NotAllowedError' ? '카메라를 허용하지 않아서 마우스로 그려요' : '카메라를 켜지 못했어요', 'bad');
      return;
    }
    if (!this.handMode || this.disposed) return;
    this.camSlot.replaceChildren(this.hands.canvas);
    if (!this.stroke.length) this.setStatus('☝️ 검지만 펴면 그려지고, ✋ 손을 펴면 멈춰요', '');
    const loop = () => { if (!this.handMode || this.disposed) return; this.handTick(); this.raf = requestAnimationFrame(loop); };
    loop();
  }
  stopHandLoop() { cancelAnimationFrame(this.raf); this.raf = null; if (this.hands) this.hands.label = ''; }

  // 새 감지가 있을 때만 펜에 넣음 (같은 감지를 여러 프레임 세지 않게)
  handTick() {
    const hs = this.hands.fresh, h = hs.find((x) => x.lm && x.seenT !== this.lastSeen) ?? null;
    let ev = null;
    if (h) { this.lastSeen = h.seenT; ev = this.pen.update(h.lm, h.seenT); }
    else if (!hs.length) ev = this.pen.update(null, performance.now());
    if (!ev) return;
    const p = [ev.x * W, ev.y * H];
    this.cursor = { x: p[0], y: p[1], down: this.pen.down };
    this.hands.label = this.pen.down ? '☝️ 그리는 중' : '✋ 멈춤 — 검지만 펴면 그려요';
    if (ev.type === 'start') this.beginStroke(p);
    else if (ev.type === 'move') { this.addPoint(p); if (this.backAtStart()) { this.pen.reset(); this.endStroke(); return; } }
    else if (ev.type === 'end') this.endStroke();
    this.render();
  }

  // 손 그리기: 시작점에서 충분히 멀리 갔다가 다시 시작점 근처로 오면 한 바퀴 끝
  backAtStart() {
    const s = this.stroke;
    if (s.length < 30) return false;
    const tol = this.closeTol(), [x0, y0] = s[0], [x, y] = s[s.length - 1];
    this.wentFar ||= Math.hypot(x - x0, y - y0) > tol * 2.5;
    return this.wentFar && Math.hypot(x - x0, y - y0) < tol * 0.6;
  }
  closeTol() {
    const xs = this.stroke.map((q) => q[0]), ys = this.stroke.map((q) => q[1]);
    return Math.max(Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * CLOSE_RATIO, 10);
  }

  // ---------- 선 (마우스 · 손 공통) ----------
  beginStroke(p) { this.drawing = true; this.result = null; this.wentFar = false; this.stroke = [p]; this.card.replaceChildren(); this.useBtn.disabled = true; this.setStatus(this.handMode ? '한 바퀴 돌아 초록 원으로 오면 자동으로 끝나요' : '', ''); this.render(); }
  addPoint(p) {
    if (!this.drawing) return;
    const q = this.stroke[this.stroke.length - 1];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) < MIN_MOVE) return;
    this.stroke.push(p); this.render();
  }
  endStroke() { if (!this.drawing) return; this.drawing = false; this.evaluate(); }

  bindPointer() {
    const c = this.canvas;
    const at = (e) => { const r = c.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
    c.onpointerdown = (e) => { e.preventDefault(); c.setPointerCapture?.(e.pointerId); this.beginStroke(at(e)); };
    c.onpointermove = (e) => this.addPoint(at(e));
    c.onpointerup = c.onpointercancel = () => this.endStroke();
  }

  clear() {
    this.stroke = []; this.result = null; this.drawing = false; this.pen.reset();
    this.setStatus(this.handMode ? '☝️ 검지만 펴면 그려지고, ✋ 손을 펴면 멈춰요' : '', '');
    this.card.replaceChildren();
    this.useBtn.disabled = true;
    this.render();
  }

  // 저장 형식(0~1)으로 바꾼 선으로 만든다 → 다음에 불러와도 똑같은 서킷
  evaluate() {
    if (this.stroke.length < 3) { this.clear(); return; }
    this.norm = normalizeStroke(this.stroke);
    this.result = buildCircuit(this.norm);
    this.useBtn.disabled = !this.result.ok;
    this.card.replaceChildren();
    if (this.result.ok) {
      sfx.gold?.();
      const i = this.result.info;
      this.setStatus(`서킷 완성! ${i.character}`, 'good');
      const chips = [`길이 ${i.length}m`, `코너 ${i.corners}개`, `가장 긴 직선 ${i.longestStraight}m`, `난이도 ${i.level} ${i.difficulty}/5`, ...i.tags];
      for (const t of chips) el('span', '', this.card, t);
    } else {
      sfx.miss?.();
      this.setStatus(this.result.message, 'bad');
    }
    this.render();
  }

  use() { if (this.result?.ok) this.cb.onUse?.({ def: this.result.def, info: this.result.info }, this.norm); }

  setStatus(text, cls) { this.status.textContent = text; this.status.className = `kart-draw-status ${cls}`; }

  // 정규화(0~1) 좌표 → 화면 좌표 (normalizeStroke 와 같은 기준)
  toCanvas(p) {
    const xs = this.stroke.map((q) => q[0]), ys = this.stroke.map((q) => q[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), k = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1;
    return [x0 + p.x * k, y0 + p.z * k];
  }

  render() {
    const g = this.g;
    g.fillStyle = '#26402c'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1;
    for (let x = 20; x < W; x += 20) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 20; y < H; y += 20) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    if (this.result?.ok) { this.renderTrack(this.result.track); this.renderCursor(); return; }
    const s = this.stroke;
    if (!s.length) {
      g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = '18px Jua, sans-serif'; g.textAlign = 'center';
      g.fillText(this.handMode ? '☝️ 검지만 펴고 허공에 서킷을 그려 보세요' : '여기에 마우스나 손가락으로 서킷을 그려 보세요', W / 2, H / 2);
      this.renderCursor();
      return;
    }
    // 시작점 + 돌아올 자리 (analyzeStroke 의 closeTol 과 같은 비율)
    const tol = this.closeTol();
    g.fillStyle = 'rgba(95,192,74,0.25)'; g.beginPath(); g.arc(s[0][0], s[0][1], tol, 0, Math.PI * 2); g.fill();
    g.strokeStyle = this.result && !this.result.ok ? '#ff9b8f' : '#f4f4f4'; g.lineWidth = 5; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.moveTo(s[0][0], s[0][1]); for (const q of s) g.lineTo(q[0], q[1]); g.stroke();
    g.fillStyle = '#5fc04a'; g.beginPath(); g.arc(s[0][0], s[0][1], 7, 0, Math.PI * 2); g.fill();
    const hit = this.result && !this.result.ok ? this.result.hit : null;
    if (hit) {
      const [hx, hy] = this.toCanvas(hit);
      g.strokeStyle = '#ff4d3d'; g.lineWidth = 3; g.beginPath(); g.arc(hx, hy, 14, 0, Math.PI * 2); g.stroke();
    }
    this.renderCursor();
  }

  // 손 커서: 그리는 중이면 채운 점, 멈춘 상태면 빈 원
  renderCursor() {
    const c = this.handMode && this.cursor;
    if (!c) return;
    const g = this.g;
    g.lineWidth = 3; g.strokeStyle = '#ffffff'; g.fillStyle = '#ffd23f';
    g.beginPath(); g.arc(c.x, c.y, c.down ? 7 : 10, 0, Math.PI * 2);
    if (c.down) g.fill(); else g.stroke();
  }

  // 완성된 서킷: 연석 · 도로 · 출발선 · 진행 방향 화살표 · 부스터 · 코너 번호 (f1 서킷 맵)
  renderTrack(track) {
    const g = this.g, f = fitMap(track, W, H, 30), xy = (p) => [f.ox + p.x * f.k, f.oy + p.z * f.k], sh = track.shape;
    const path = () => { g.beginPath(); track.pts.forEach((p, i) => { const [x, y] = xy(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); };
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = '#e8413a'; g.lineWidth = (sh.halfRoad + sh.curb) * 2 * f.k; path(); g.stroke();
    g.strokeStyle = '#5d6066'; g.lineWidth = sh.halfRoad * 2 * f.k; path(); g.stroke();
    g.strokeStyle = 'rgba(255,210,63,0.8)'; g.lineWidth = 1.5; g.setLineDash([6, 8]); path(); g.stroke(); g.setLineDash([]);
    // 출발선 (도로를 가로지르는 체크무늬 띠)
    const p0 = track.pts[0], n0 = track.nrm[0], t0 = track.tan[0];
    for (let i = -3; i < 3; i++) {
      const a = xy({ x: p0.x + n0.x * (i * sh.halfRoad / 3), z: p0.z + n0.z * (i * sh.halfRoad / 3) }), b = xy({ x: p0.x + n0.x * ((i + 1) * sh.halfRoad / 3), z: p0.z + n0.z * ((i + 1) * sh.halfRoad / 3) });
      g.strokeStyle = (i & 1) ? '#222' : '#fff'; g.lineWidth = 5; g.lineCap = 'butt'; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    }
    // 진행 방향 화살표 (출발선 조금 앞)
    const ahead = track.pts[Math.round(track.N * 0.04)], [ax, ay] = xy(ahead), ang = Math.atan2(t0.z, t0.x);
    g.save(); g.translate(ax, ay); g.rotate(Math.atan2(track.tan[Math.round(track.N * 0.04)].z, track.tan[Math.round(track.N * 0.04)].x) || ang);
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(9, 0); g.lineTo(-6, -6); g.lineTo(-3, 0); g.lineTo(-6, 6); g.closePath(); g.fill(); g.restore();
    // 부스터
    g.fillStyle = '#ffd23f';
    for (const pad of track.pads) { const [x, y] = xy(pad.p); g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill(); }
    // 코너 번호: 코너 가운데에서 안쪽(돌아가는 쪽)으로 — 바깥쪽은 큰 코너에서 화면 밖으로 나감
    const corners = cornerRuns(track).filter((r) => r.length >= 2).sort((a, b) => a.start - b.start);
    g.font = '13px Jua, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    corners.forEach((r, i) => {
      const k = r.mid, p = track.pts[k], n = track.nrm[k], turn = track.dTheta[k] >= 0 ? 1 : -1, off = sh.halfRoad + sh.curb + 12 / f.k;
      let [x, y] = xy({ x: p.x + n.x * off * turn, z: p.z + n.z * off * turn });
      x = Math.min(W - 12, Math.max(12, x)); y = Math.min(H - 12, Math.max(12, y));
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.fillText(String(i + 1), x, y + 1);
    });
    g.textBaseline = 'alphabetic';
  }

  // 이 창이 켠 카메라만 끔 (원래 손 조작으로 켜져 있던 카메라는 그대로 · 미리보기 자리는 CamControl.mount 가 되돌림)
  dispose() {
    this.disposed = true; this.stopHandLoop();
    if (this.ownCam) { this.hands.stop(); this.hands.canvas.remove(); }
    this.root.remove();
  }
}
