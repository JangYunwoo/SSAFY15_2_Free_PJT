import { ART_W, ART_H, SCOPE_W, SCOPE_H, scopeDimensions, validateBlaster } from './drawnBlaster.js';
import { combineScopeDrawing } from './drawnScope.js';

export function openBlasterEditor(host, { saved, onPreview, onStart, startLabel }) {
  const panel = document.createElement('section'); panel.className = 'panel blaster-editor'; panel.setAttribute('aria-label', '그림 총 만들기');
  panel.innerHTML = `<header><span class="blaster-eyebrow">DRAW & SURVIVE</span><h2>내가 그린 총으로 살아남기</h2><p>총과 스코프를 한 그림에 함께 그려주세요.</p></header>
    <div class="blaster-tools" role="group" aria-label="그림 선택"><button type="button" data-edit="gun" aria-pressed="true">총 + 스코프 함께 그리기</button><button type="button" data-edit="reticle" aria-pressed="false">조준선</button><label><input type="checkbox" data-scope-enabled> 스코프 확대 사용</label></div>
    <p class="blaster-drawing-help">오른쪽을 향한 총과 스코프를 함께 그린 뒤 손잡이·총구·스코프 위치를 찍어주세요.</p>
    <div class="blaster-tools" role="group" aria-label="그리기 도구">
      <button type="button" data-tool="draw" aria-pressed="true">✏️ 그리기</button><button type="button" data-tool="erase">지우개</button><button type="button" data-tool="grip">🟢 손잡이</button><button type="button" data-tool="muzzle">🟠 총구</button><button type="button" data-tool="scope">🟣 스코프 위치</button>
      <label>색 <input type="color" aria-label="그림 색상" value="#4e9bfa"></label><label>굵기 <input type="range" aria-label="붓 굵기" min="8" max="38" value="18"></label>
    </div><div class="blaster-paper"><canvas width="480" height="300" aria-label="총과 스코프 함께 그리기"></canvas><span class="blaster-anchor grip">손잡이</span><span class="blaster-anchor muzzle">총구 →</span><span class="blaster-anchor scope" hidden>스코프</span></div>
    <div class="blaster-tools"><button type="button" data-action="undo">되돌리기</button><button type="button" data-action="clear">모두 지우기</button><button type="button" data-action="sample">예시 총</button><span class="blaster-gun-direction">총구 방향 →</span></div>
    <p class="blaster-start-rule">모두 단발 1발로 시작해요. 레벨업으로 연사 수·동시 탄환·공격력을 키워보세요.<br>시간 제한 없이 체력이 다할 때까지 생존해요. 30초마다 위험도가 올라가요.</p>
    <p class="blaster-editor-message" role="status"></p><button type="button" class="btn green big" data-action="start">무제한 생존 시작하기 →</button><small>WASD 이동 · 마우스로 둘러보기 · 클릭 발사 · Space 회피<br>우클릭 / Q: 스코프 켜기·끄기<br>게임 중 Esc는 일시정지, 편집 중 Esc는 나가기예요.<br>그림은 이 브라우저에 저장돼요. 테스트 버전 · 냥 보상 없음.</small>`;
  if (startLabel) panel.querySelector('[data-action="start"]').textContent = startLabel;
  host.replaceChildren(panel);
  const canvas = panel.querySelector('canvas'), g = canvas.getContext('2d', { willReadFrequently: true });
  const surfaces = {}, histories = { gun: [], reticle: [] };
  for (const name of ['gun', 'reticle']) { surfaces[name] = document.createElement('canvas'); surfaces[name].width = 480; surfaces[name].height = 300; }
  let editing = 'gun', tool = 'draw', drawing = false, last, disposed = false, touched = false;
  const scopeEnabled = panel.querySelector('[data-scope-enabled]');
  const persistCanvas = () => { const ctx = surfaces[editing].getContext('2d'); ctx.clearRect(0, 0, 480, 300); ctx.drawImage(canvas, 0, 0); };
  let grip = { x: 0.32, y: 0.68 }, muzzle = { x: 0.86, y: 0.38 }, scopeAnchor = null;
  const message = panel.querySelector('[role="status"]');
  const snapshot = () => { const history = histories[editing]; history.push({ pixels: g.getImageData(0, 0, 480, 300), grip: { ...grip }, muzzle: { ...muzzle }, scopeAnchor: scopeAnchor && { ...scopeAnchor }, enabled: scopeEnabled.checked }); if (history.length > 10) history.shift(); };
  const mark = () => {
    for (const [name, point] of [['grip', grip], ['muzzle', muzzle]]) {
      const el = panel.querySelector(`.blaster-anchor.${name}`); el.style.left = `${point.x * 100}%`; el.style.top = `${point.y * 100}%`;
    }
    const marker = panel.querySelector('.blaster-anchor.scope'); marker.hidden = !scopeEnabled.checked || !scopeAnchor;
    if (scopeAnchor) { marker.style.left = `${scopeAnchor.x * 100}%`; marker.style.top = `${scopeAnchor.y * 100}%`; }
  };
  const art = () => {
    persistCanvas();
    const samplePixels = (surface, w = ART_W, h = ART_H) => { const small = document.createElement('canvas'); small.width = w; small.height = h; const ctx = small.getContext('2d'); ctx.drawImage(surface, 0, 0, w, h); return Array.from(ctx.getImageData(0, 0, w, h).data); };
    return { pixels: samplePixels(surfaces.gun), grip: { ...grip }, muzzle: { ...muzzle }, weapon: 'single', scope: { integrated: true, anchor: scopeAnchor && { ...scopeAnchor }, enabled: scopeEnabled.checked, pixels: samplePixels(surfaces.reticle, SCOPE_W, SCOPE_H) } };
  };
  const preview = () => { if (disposed) return; mark(); const value = art(), error = validateBlaster(value); message.textContent = error || '✓ 그림이 입체 총에 반영됐어요. 오른쪽 캐릭터를 확인해 보세요.'; if (!error) onPreview(value); };
  const sample = () => {
    if (editing === 'reticle') {
      g.clearRect(0, 0, 480, 300);
      g.strokeStyle = '#59e8b1'; g.lineWidth = 6;
      for (const [ax, ay, bx, by] of [[240, 36, 240, 125], [240, 175, 240, 264], [58, 150, 200, 150], [280, 150, 422, 150]]) { g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); }
      g.fillStyle = '#ffcb54'; g.beginPath(); g.ellipse(240, 150, 4, 2.5, 0, 0, Math.PI * 2); g.fill(); preview(); return;
    }
    g.clearRect(0, 0, 480, 300); g.fillStyle = '#397ce9'; g.fillRect(90, 86, 270, 80);
    g.fillStyle = '#ffd05a'; g.fillRect(325, 100, 90, 30); g.fillRect(105, 66, 160, 22);
    g.fillStyle = '#253956'; g.beginPath(); g.moveTo(120, 155); g.lineTo(185, 155); g.lineTo(165, 246); g.lineTo(109, 246); g.closePath(); g.fill();
    g.fillStyle = '#c7f3ff'; g.fillRect(200, 106, 90, 34);
    g.fillStyle = '#66539b'; g.fillRect(170, 22, 140, 34); g.fillRect(195, 54, 12, 13); g.fillRect(275, 54, 12, 13);
    g.fillStyle = '#79dfeb'; g.fillRect(300, 28, 10, 22);
    grip = { x: 0.30, y: 0.68 }; muzzle = { x: 0.86, y: 0.38 }; scopeAnchor = { x: 0.49, y: 0.12 }; scopeEnabled.checked = true; preview();
  };
  panel.onclick = (e) => {
    touched = true; // 탭·도구를 바꾸면 늦게 온 저장 그림으로 덮지 않음
    const button = e.target.closest('button'); if (!button) return;
    if (button.dataset.edit) {
      drawing = false; persistCanvas(); editing = button.dataset.edit;
      g.clearRect(0, 0, 480, 300); g.drawImage(surfaces[editing], 0, 0);
      panel.classList.toggle('editing-scope', editing !== 'gun'); panel.classList.toggle('editing-reticle', editing === 'reticle');
      canvas.setAttribute('aria-label', editing === 'reticle' ? '스코프 정면과 조준선 그리기' : '총과 스코프 함께 그리기');
      panel.querySelectorAll('[data-edit]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      panel.querySelectorAll('[data-tool="grip"], [data-tool="muzzle"], [data-tool="scope"]').forEach((b) => b.hidden = editing !== 'gun');
      panel.querySelector('[data-action="sample"]').textContent = editing === 'reticle' ? '예시 조준선' : '예시 총';
      panel.querySelector('.blaster-drawing-help').textContent = editing === 'reticle' ? '가운데 보일 조준선을 그려주세요. 빈 곳은 투명하며 가운데가 실제 명중 위치예요. 확대 테두리는 총 그림의 스코프 색과 윤곽에서 자동으로 가져와요.' : '오른쪽을 향한 총과 스코프를 함께 그린 뒤 손잡이·총구·스코프 위치를 찍어주세요.';
      tool = 'draw'; panel.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool))); preview(); return;
    }
    if (button.dataset.tool) { tool = button.dataset.tool; panel.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b === button))); }
    const action = button.dataset.action;
    if (action === 'sample') { snapshot(); sample(); }
    if (action === 'clear') { snapshot(); g.clearRect(0, 0, 480, 300); preview(); }
    if (action === 'undo' && histories[editing].length) { const previous = histories[editing].pop(); g.putImageData(previous.pixels, 0, 0); if (editing === 'gun') { grip = previous.grip; muzzle = previous.muzzle; scopeAnchor = previous.scopeAnchor; scopeEnabled.checked = previous.enabled; } preview(); }
    if (action === 'start') { const value = art(), error = validateBlaster(value); if (error) message.textContent = error; else onStart(value); }
  };
  panel.onchange = () => { touched = true; preview(); };
  const point = (e) => { const r = canvas.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; };
  const stroke = (a, b) => {
    g.globalCompositeOperation = tool === 'erase' ? 'destination-out' : 'source-over';
    g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = Number(panel.querySelector('input[type="range"]').value); g.strokeStyle = panel.querySelector('input[type="color"]').value;
    g.beginPath(); g.moveTo(a.x * 480, a.y * 300); g.lineTo(b.x * 480 + 0.01, b.y * 300); g.stroke(); g.globalCompositeOperation = 'source-over';
  };
  canvas.onpointerdown = (e) => {
    touched = true; e.preventDefault(); e.stopPropagation(); if (e.button !== 0) return;
    snapshot(); const p = point(e);
    if (['grip', 'muzzle', 'scope'].includes(tool)) { if (tool === 'grip') grip = p; else if (tool === 'muzzle') muzzle = p; else { scopeAnchor = p; scopeEnabled.checked = true; } preview(); return; }
    drawing = true; last = p; canvas.setPointerCapture(e.pointerId); stroke(p, p);
  };
  canvas.onpointermove = (e) => { e.stopPropagation(); if (drawing) { const next = point(e); stroke(last, next); last = next; } };
  canvas.onpointerup = canvas.onpointercancel = (e) => { e.stopPropagation(); if (drawing) { drawing = false; preview(); } };
  editing = 'reticle'; sample(); editing = 'gun'; g.clearRect(0, 0, 480, 300);
  // 저장해 둔 그림 채우기 (서버에서 늦게 오면 아직 손대지 않았을 때만 load 로 다시 채움)
  const load = (value) => {
    if (!value || validateBlaster(value)) return false;
    saved = combineScopeDrawing(value);
    g.clearRect(0, 0, 480, 300);
    const small = document.createElement('canvas'); small.width = ART_W; small.height = ART_H;
    const ctx = small.getContext('2d'), data = ctx.createImageData(ART_W, ART_H); data.data.set(saved.pixels); ctx.putImageData(data, 0, 0);
    g.imageSmoothingEnabled = false; g.drawImage(small, 0, 0, 480, 300); grip = saved.grip; muzzle = saved.muzzle;
    if (saved.scope) {
      const scopeImage = document.createElement('canvas'); [scopeImage.width, scopeImage.height] = scopeDimensions(saved.scope);
      const imageContext = scopeImage.getContext('2d'), imageData = imageContext.createImageData(scopeImage.width, scopeImage.height); imageData.data.set(saved.scope.pixels); imageContext.putImageData(imageData, 0, 0);
      const scopeContext = surfaces.reticle.getContext('2d'); scopeContext.imageSmoothingEnabled = false; scopeContext.clearRect(0, 0, 480, 300); scopeContext.drawImage(scopeImage, 0, 0, 480, 300); scopeEnabled.checked = saved.scope.enabled;
      scopeAnchor = saved.scope.anchor || null;
    }
    preview(); return true;
  };
  if (!load(saved)) sample();
  return { dispose() { disposed = true; drawing = false; panel.remove(); }, load(value) { if (!disposed && !touched) load(value); } };
}
