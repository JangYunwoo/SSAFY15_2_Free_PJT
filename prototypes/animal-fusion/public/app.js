const $ = selector => document.querySelector(selector);
const state = { creatures: [], selected: ['rabbit', 'fox'], mode: 'demo', filter: 'all', query: '', busy: false, result: null, aiAvailable: false, maxGeneration: 6, loaded: false, primaryVisible: true };
const find = id => state.creatures.find(c => c.id === id);
const discovered = () => state.creatures.filter(c => c.source !== 'base').sort((a, b) => b.createdAt.localeCompare(a.createdAt));

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function picture(creature, className = '') {
  const img = el('img', className); img.src = creature.image; img.alt = creature.name; img.draggable = false;
  return img;
}
function announce(text) { $('#announcement').textContent = text; }
function sourceLabel(creature) { return creature.source === 'ai' ? 'AI 생성' : creature.source === 'demo' ? '데모' : '기본'; }
function showError(message) { $('#fusion-error').hidden = !message; $('#fusion-error').textContent = message || ''; }
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const scrollTo = node => node.scrollIntoView({ behavior: reducedMotion() ? 'instant' : 'smooth', block: 'nearest' });
function openDialog(id) { if (!$(id).open) { $(id).returnValue = ''; $(id).showModal(); } }
document.querySelectorAll('.close-dialog').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => { if (event.target === dialog) { const rect = dialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close(); } }));

function select(id, targetSlot) {
  const creature = find(id);
  if (state.busy || !creature || creature.generation >= state.maxGeneration) return;
  showError('');
  if (targetSlot !== undefined) {
    const other = 1 - targetSlot;
    if (state.selected[other] === id) state.selected[other] = null;
    state.selected[targetSlot] = id;
  } else if (state.selected.includes(id)) state.selected[state.selected.indexOf(id)] = null;
  else { const empty = state.selected.findIndex(value => !value); state.selected[empty < 0 ? 1 : empty] = id; }
  announce(`${state.selected.filter(Boolean).length}마리 선택됨`);
  const removingFromSlot = document.activeElement?.classList.contains('remove-animal');
  renderSelection(); renderLibrary();
  if (removingFromSlot) $(`#slot-${state.selected.indexOf(null)} .empty-slot`)?.focus({ preventScroll: true });
}
function renderDock() {
  const count = state.selected.filter(Boolean).length;
  $('#mobile-dock').hidden = !state.loaded || state.primaryVisible || window.innerWidth >= 850;
  $('#mobile-selection').textContent = `친구 ${count} / 2`;
  $('#fuse-mobile').disabled = state.busy || count !== 2;
  $('#fuse-mobile').textContent = state.busy ? '만드는 중…' : count < 2 ? '친구를 더 골라요' : state.mode === 'ai' ? 'AI로 만나기 ✦' : '새 친구 만나기 ✦';
}
function renderSelection() {
  for (let i = 0; i < 2; i++) {
    const slot = $(`#slot-${i}`); slot.replaceChildren();
    const creature = find(state.selected[i]);
    slot.classList.toggle('filled', Boolean(creature));
    if (creature) {
      const remove = el('button', 'remove-animal', '×'); remove.setAttribute('aria-label', `${creature.name} 선택 해제`); remove.disabled = state.busy;
      remove.addEventListener('click', () => select(creature.id));
      slot.append(el('span', 'slot-number', `친구 ${i + 1}`), remove, picture(creature, 'parent-image'), el('strong', 'parent-name', creature.name), el('span', 'parent-meta', creature.generation ? `${creature.generation}세대 · ${sourceLabel(creature)}` : '기본 동물'));
    } else {
      const empty = el('button', 'empty-slot'); empty.disabled = state.busy;
      empty.setAttribute('aria-label', `${i + 1}번 친구 선택: 동물 목록으로 이동`);
      empty.append(el('span', '', '+'), el('strong', '', '친구를 골라 주세요'));
      empty.addEventListener('click', () => { $('#animal-grid button:not(:disabled)')?.focus(); });
      slot.append(empty);
    }
  }
  $('#fuse').disabled = state.busy || !state.loaded || state.selected.filter(Boolean).length !== 2;
  const count = state.selected.filter(Boolean).length;
  $('#fuse').textContent = state.busy ? '친구를 만드는 중…' : count < 2 ? '두 친구를 골라 주세요' : state.mode === 'ai' ? 'AI로 새 친구 만나기 ✦' : '새로운 친구 만나기 ✦';
  $('#selection-count').textContent = `${count} / 2`;
  $('#selection-hint').textContent = state.busy ? '새로운 만남을 기다리고 있어요.' : count === 2 ? '두 친구의 만남을 준비했어요!' : count === 1 ? '함께할 친구를 한 마리 더 골라요.' : '아래 목록에서 두 친구를 골라요.';
  $('#stage').setAttribute('aria-busy', String(state.busy));
  $('#random').disabled = state.busy || !state.loaded;
  $('#clear').disabled = state.busy || !state.selected.some(Boolean);
  $('#mode-demo').disabled = state.busy; $('#mode-ai').disabled = state.busy;
  $('#stage').classList.toggle('is-busy', state.busy);
  $('#busy-overlay').hidden = !state.busy;
  $('#mode-demo').setAttribute('aria-pressed', String(state.mode === 'demo'));
  $('#mode-ai').setAttribute('aria-pressed', String(state.mode === 'ai'));
  $('#mode-info').textContent = state.mode === 'demo' ? '무료로 놀기 ⓘ' : '새 조합은 유료 ⓘ';
  $('#cost-note').textContent = state.mode === 'demo' ? '친구들은 사라지지 않아요. 마음껏 섞어 보세요.' : '새 AI 이미지는 사용료가 발생해요. 같은 조합은 무료로 불러와요.';
  renderDock();
}
function animalButton(creature, onClick, collection = false) {
  const button = el('button', 'animal-card');
  button.dataset.creatureId = creature.id;
  const selectedIndex = state.selected.indexOf(creature.id);
  button.append(picture(creature), el('strong', '', creature.name), el('span', 'animal-meta', creature.source === 'base' ? '기본 동물' : `${creature.generation}세대 · ${sourceLabel(creature)}`));
  button.querySelector('img').alt = '';
  if (!collection) {
    button.disabled = state.busy || creature.generation >= state.maxGeneration;
    button.setAttribute('aria-pressed', String(selectedIndex >= 0));
    if (selectedIndex >= 0) button.append(el('span', 'selected-marker', String(selectedIndex + 1)));
    if (creature.generation >= state.maxGeneration) { button.title = '최대 세대에 도달한 친구예요. 도감에서 볼 수 있어요.'; button.append(el('span', 'max-marker', '최대 세대')); }
    button.draggable = !button.disabled;
    button.addEventListener('dragstart', event => { event.dataTransfer.setData('text/plain', creature.id); event.dataTransfer.effectAllowed = 'copy'; });
  }
  button.addEventListener('click', () => onClick(creature.id));
  return button;
}
function renderLibrary() {
  const focusedId = $('#animal-grid').contains(document.activeElement) ? document.activeElement.dataset.creatureId : null;
  const visible = state.creatures.filter(c => (state.filter === 'all' || (state.filter === 'base' ? c.source === 'base' : c.source !== 'base')) && c.name.includes(state.query.trim()));
  $('#animal-grid').replaceChildren(...visible.map(c => animalButton(c, select)));
  if (focusedId) [...$('#animal-grid').children].find(button => button.dataset.creatureId === focusedId)?.focus({ preventScroll: true });
  $('#library-count').textContent = state.creatures.length;
  $('#empty-library').hidden = visible.length > 0;
  document.querySelectorAll('[data-filter]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === state.filter)));
}
function displayResult(id, cached = false) {
  const creature = find(id); if (!creature) return;
  state.result = id;
  const area = $('#result'); area.replaceChildren();
  const label = el('div', 'result-badges');
  label.append(el('span', 'rarity', creature.rarity), el('span', 'source-badge', sourceLabel(creature)));
  const portrait = el('div', 'result-portrait'); portrait.append(el('span', 'portrait-spark spark-one', '✦'), picture(creature), el('span', 'portrait-spark spark-two', '✧'));
  portrait.querySelectorAll('.portrait-spark').forEach(spark => spark.setAttribute('aria-hidden', 'true'));
  const parentNames = creature.parents.map(id => find(id)?.name || '이전 친구');
  area.append(label, portrait, el('p', 'result-kicker', cached ? '다시 만난 친구' : 'HELLO, NEW FRIEND!'), el('h3', 'result-name', creature.name), el('p', 'result-description', creature.description), el('p', 'parent-recipe', parentNames.join(' + ')), el('p', 'result-generation', `${creature.generation}세대 · ${creature.source === 'ai' ? 'AI가 생성한 이미지' : '데모 일러스트 조합'}`));
  const actions = el('div', 'result-actions');
  const reuse = el('button', 'secondary', '다시 합성 ↗'); reuse.disabled = state.busy || creature.generation >= state.maxGeneration;
  if (creature.generation >= state.maxGeneration) reuse.textContent = '최대 세대';
  reuse.addEventListener('click', () => useForFusion(creature));
  const download = el('a', 'download-link', '저장 ↓'); download.setAttribute('aria-label', `${creature.name} 이미지 저장`); download.href = creature.image; download.download = `${creature.name}-${creature.id}.${creature.source === 'ai' ? 'png' : 'svg'}`;
  actions.append(reuse, download); area.append(actions);
}
function useForFusion(creature) {
  if (state.busy || creature.generation >= state.maxGeneration) return;
  state.selected = [creature.id, null]; state.filter = 'all'; state.query = ''; $('#search').value = '';
  renderSelection(); renderLibrary();
  if (window.innerWidth < 1171) scrollTo($('.library'));
  $('#animal-grid button:not(:disabled)')?.focus({ preventScroll: true });
  announce('함께할 친구 한 마리를 더 골라 주세요.');
}
function revealDiscovery(creature) {
  $('#reveal-art').src = creature.image; $('#reveal-art').alt = creature.name;
  $('#reveal-name').textContent = creature.name;
  $('#reveal-rarity').textContent = `${creature.rarity} · ${sourceLabel(creature)}`;
  $('#reveal-description').textContent = creature.description;
  $('#reveal-recipe').textContent = `${creature.parents.map(id => find(id)?.name || '이전 친구').join(' + ')} · ${creature.generation}세대`;
  $('#reveal-reuse').disabled = creature.generation >= state.maxGeneration;
  $('#reveal-reuse').textContent = creature.generation >= state.maxGeneration ? '최대 세대의 친구예요' : '이 친구와 다시 합성하기 →';
  openDialog('#discovery-dialog');
}
function renderDiscoveries() {
  const animals = discovered();
  $('#discovery-count').textContent = animals.length; $('#recent-count').textContent = animals.length;
  $('#open-dex').setAttribute('aria-label', `발견 도감 열기, ${animals.length}마리`);
  $('#recent').replaceChildren();
  if (!animals.length) $('#recent').append(el('p', 'recent-empty', '아직 비어 있는 발견 노트.\n첫 번째 친구를 기다리고 있어요.'));
  else for (const creature of animals.slice(0, 2)) {
    const button = el('button', 'recent-item');
    const label = el('span'); label.append(el('strong', '', creature.name), el('small', '', `${creature.generation}세대 · ${sourceLabel(creature)}`));
    button.append(picture(creature), label, el('span', '', '↗'));
    button.querySelector('img').alt = '';
    button.addEventListener('click', () => { displayResult(creature.id, true); $('#result').scrollIntoView({ block: 'nearest' }); }); $('#recent').append(button);
  }
}
async function load() {
  try {
    const response = await fetch('/api/catalog'); if (!response.ok) throw Error('연구소에 연결하지 못했어요. 서버가 켜져 있는지 확인해 주세요.');
    const data = await response.json(); state.creatures = data.creatures; state.aiAvailable = data.aiAvailable; state.maxGeneration = data.maxGeneration; state.loaded = true;
    $('#connection-error').hidden = true;
    $('#ai-availability').textContent = data.aiAvailable ? `연결 준비 완료 · ${data.model}` : '현재 API 키가 설정되지 않았어요. 무료 데모는 바로 사용할 수 있어요.';
    renderSelection(); renderLibrary(); renderDiscoveries();
    const latest = discovered()[0];
    if (latest) displayResult(latest.id, true);
  } catch (error) { $('#connection-error').hidden = false; $('#connection-error span').textContent = error.message; }
}

async function fuse() {
  if (state.busy || state.selected.filter(Boolean).length !== 2) return;
  state.busy = true; showError('');
  $('#busy-title').textContent = '새 친구가 깨어나는 중';
  $('#busy-copy').textContent = state.mode === 'ai' ? 'AI가 두 친구의 특징을 그리고 있어요. 최대 2분 정도 걸릴 수 있어요.' : '두 친구의 귀, 꼬리, 표정을 섞고 있어요.';
  const started = Date.now(); $('#elapsed').textContent = '';
  const timer = setInterval(() => { $('#elapsed').textContent = `${Math.floor((Date.now() - started) / 1000)}초 기다리는 중`; }, 1000);
  renderSelection(); renderLibrary(); if (state.result) displayResult(state.result, true);
  announce('합성을 시작했어요.');
  try {
    const response = await fetch('/api/fuse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parents: state.selected, mode: state.mode }), signal: AbortSignal.timeout(135_000) });
    const data = await response.json();
    if (!response.ok) throw Error(data.message || '합성에 실패했어요. 다시 시도해 주세요.');
    if (state.mode === 'demo' && !data.cached && !reducedMotion()) await new Promise(resolve => setTimeout(resolve, Math.max(0, 650 - (Date.now() - started))));
    if (!find(data.creature.id)) state.creatures.push(data.creature);
    state.busy = false;
    displayResult(data.creature.id, data.cached); renderDiscoveries();
    announce(`${data.creature.name}${data.cached ? ' 친구를 다시 만났어요.' : ', 새로운 친구를 발견했어요!'}`);
    if (!data.cached) revealDiscovery(data.creature);
    else if (window.innerWidth < 1171) scrollTo($('.journal'));
  } catch (error) {
    const message = error.name === 'TimeoutError' ? '응답을 기다리는 시간이 길어졌어요. 서버에 합성 결과가 저장됐을 수 있어요. 같은 조합으로 다시 시도해 주세요.' : error.message === 'Failed to fetch' ? '연구소 연결이 끊겼어요. 서버를 확인한 뒤 다시 시도해 주세요.' : error.message;
    showError(message); announce(message);
  } finally {
    clearInterval(timer); state.busy = false; renderSelection(); renderLibrary();
    if (state.result) $('#result .secondary').disabled = find(state.result).generation >= state.maxGeneration;
  }
}

$('#fuse').addEventListener('click', fuse);
$('#fuse-mobile').addEventListener('click', fuse);
$('#reveal-reuse').addEventListener('click', () => {
  $('#discovery-dialog').close('reuse');
  const creature = find(state.result);
  if (creature) useForFusion(creature);
});
$('#discovery-dialog').addEventListener('close', () => {
  if ($('#discovery-dialog').returnValue === 'reuse') return;
  // The initiating action was disabled while waiting. Restore a usable focus target.
  $('#fuse-mobile').offsetParent && !$('#mobile-dock').hidden ? $('#fuse-mobile').focus({ preventScroll: true }) : $('#fuse').focus({ preventScroll: true });
});
$('#random').addEventListener('click', () => {
  const available = state.creatures.filter(c => c.generation < state.maxGeneration);
  if (available.length < 2) return;
  const first = available[Math.floor(Math.random() * available.length)];
  const rest = available.filter(c => c.id !== first.id);
  state.selected = [first.id, rest[Math.floor(Math.random() * rest.length)].id]; showError(''); renderSelection(); renderLibrary(); announce('새로운 두 친구를 골랐어요.');
});
$('#clear').addEventListener('click', () => { state.selected = [null, null]; showError(''); renderSelection(); renderLibrary(); });
$('#mode-demo').addEventListener('click', () => { state.mode = 'demo'; showError(''); renderSelection(); });
$('#mode-ai').addEventListener('click', () => { if (!state.aiAvailable) return openDialog('#setup-dialog'); state.mode = 'ai'; showError(''); renderSelection(); });
$('#mode-info').addEventListener('click', () => openDialog(state.mode === 'ai' ? '#setup-dialog' : '#help-dialog'));
$('#search').addEventListener('input', event => { state.query = event.target.value; renderLibrary(); });
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => { state.filter = button.dataset.filter; renderLibrary(); }));
for (let i = 0; i < 2; i++) {
  const slot = $(`#slot-${i}`);
  slot.addEventListener('dragover', event => { if (!state.busy) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; slot.classList.add('drag-over'); } });
  slot.addEventListener('dragleave', () => slot.classList.remove('drag-over'));
  slot.addEventListener('drop', event => { event.preventDefault(); slot.classList.remove('drag-over'); select(event.dataTransfer.getData('text/plain'), i); });
}
$('#help').addEventListener('click', () => openDialog('#help-dialog'));
$('#open-dex').addEventListener('click', () => {
  const animals = discovered(); $('#dex-empty').hidden = animals.length > 0;
  $('#dex-grid').replaceChildren(...animals.map(c => animalButton(c, id => { $('#dex-dialog').close(); displayResult(id, true); scrollTo($('.journal')); }, true)));
  openDialog('#dex-dialog');
});
$('#reload').addEventListener('click', load);

// Keyboard navigation follows the actual number of columns at each breakpoint.
for (const grid of [$('#animal-grid'), $('#dex-grid')]) grid.addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  const buttons = [...grid.querySelectorAll('button:not(:disabled)')];
  const current = buttons.indexOf(document.activeElement); if (current < 0) return;
  const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + offsets[event.key] + buttons.length) % buttons.length;
  event.preventDefault(); buttons[next].focus();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Tab' || event.key.startsWith('Arrow')) {
    $('#input-hint').textContent = '방향키로 이동 · Enter로 선택 · Esc로 닫기';
    $('#library-tip').textContent = '방향키로 이동하고 Enter로 골라요.';
  }
});
document.addEventListener('pointerdown', event => {
  $('#input-hint').textContent = event.pointerType === 'touch' ? '친구를 눌러서 골라 주세요.' : '눌러서 선택 · 끌어서 놓기';
  $('#library-tip').textContent = '친구를 누르면 무대에 올라와요.';
}, { passive: true });
new IntersectionObserver(([entry]) => { state.primaryVisible = entry.isIntersecting; renderDock(); }, { threshold: .5 }).observe($('#fuse'));
window.addEventListener('resize', renderDock, { passive: true });
renderSelection(); load();
