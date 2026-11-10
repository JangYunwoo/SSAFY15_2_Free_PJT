import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { call } from '../src/api/v1.js';
import { Logout } from './Login.jsx';
import { MENU, NAV_KEYS, routeHash, tabLabelIn } from './adminNav.js';
import { NAV_WIDTH, arrangeMenu, clearLocalPrefs, moveGroup, moveTab, normalizePrefs, placeGroup, prefsBody, readLocalPrefs, resize, togglePin, writeLocalPrefs } from './adminNavPrefs.js';
import { LANGUAGES, useI18n } from '../src/i18n.js';

// ============================================================
//  관리자 왼쪽 메뉴 (작업지시 6번 내비게이션 개인화)
//  접기 · 펼치기 · 묶음 순서(제목을 꾹 눌러 끌기 · 편집의 ▲▼) · 항목 순서(편집에서 끌기 · ▲▼) · 자주 쓰는 항목 고정 · 좌우 위치 · 너비 · 초기화 · 모바일 서랍.
//  설정은 관리자별로 서버(/admin/me/preferences)에 자동 저장 (순수 함수는 adminNavPrefs.js).
// ============================================================

/**
 * 관리자 메뉴 개인 설정 (작업지시 6번): 로컬 캐시로 먼저 그리고 서버(/admin/me/preferences)로 맞춘다.
 * 바꾸면 0.8초 뒤 자동 저장(끌기 · 연타는 한 번에), 초기화는 서버 · 로컬 모두 지운다.
 */
export function useNavPrefs(enabled) {
  const [prefs, setPrefs] = useState(() => readLocalPrefs());
  const [saveState, setSaveState] = useState('');
  const timer = useRef(null);
  useEffect(() => {
    if (!enabled) return;
    call('GET', '/admin/me/preferences').then((r) => {
      if (r?.updatedAt) { const p = normalizePrefs(r.prefs); setPrefs(p); writeLocalPrefs(p); }
    }).catch(() => {});
  }, [enabled]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const update = useCallback((fn) => {
    setPrefs((old) => {
      const next = normalizePrefs(typeof fn === 'function' ? fn(old) : fn);
      writeLocalPrefs(next);
      clearTimeout(timer.current);
      setSaveState('adminNavSaving');
      timer.current = setTimeout(() => {
        call('PUT', '/admin/me/preferences', prefsBody(next)).then(() => setSaveState('adminNavSaved')).catch(() => setSaveState('adminNavSaveFailed'));
      }, 800);
      return next;
    });
  }, []);
  const reset = useCallback(() => {
    clearTimeout(timer.current);
    clearLocalPrefs();
    setPrefs(normalizePrefs(null));
    call('DELETE', '/admin/me/preferences').then(() => setSaveState('adminNavResetDone')).catch(() => setSaveState('adminNavResetFailed'));
  }, []);
  return [prefs, update, reset, saveState];
}

/** 사이드바 너비 끌기 손잡이 (마우스 · 터치 · 키보드 ← →) */
function ResizeHandle({ prefs, update, label }) {
  const start = (e) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = prefs.width, sign = prefs.side === 'right' ? -1 : 1;
    const move = (ev) => update((p) => resize(p, w0 + sign * (ev.clientX - x0)));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const key = (e) => {
    const step = e.key === 'ArrowRight' ? 10 : e.key === 'ArrowLeft' ? -10 : 0;
    if (step) { e.preventDefault(); update((p) => resize(p, p.width + (p.side === 'right' ? -step : step))); }
  };
  return <div className="side-resize" role="separator" aria-orientation="vertical" aria-label={label} aria-valuemin={NAV_WIDTH.min} aria-valuemax={NAV_WIDTH.max}
    aria-valuenow={prefs.width} tabIndex={0} onPointerDown={start} onKeyDown={key} />;
}

/** 묶음 제목을 꾹 누르고(0.28초) 끌면 묶음 통째로 위아래로 옮긴다. 마우스는 누른 채 움직여도 바로 시작, 터치는 오래 눌러야 시작(그 전에 움직이면 스크롤).
 *  끄는 동안 메뉴 위 · 아래 끝에 가까우면 저절로 스크롤, Esc 는 취소. 놓으면 onDrop(묶음 id, 앞에 놓을 묶음 id | null=맨 끝) */
const HOLD_MS = 280;
function useGroupDrag(navRef, onDrop) {
  const [drag, setDrag] = useState(null); // { id, before } — before: 앞에 놓을 묶음 id · null 이면 맨 끝 · undefined 면 아직 안 움직임
  const live = useRef(null);
  useEffect(() => () => live.current?.stop(false), []);
  const start = useCallback((e, id) => {
    if (e.button !== 0 || live.current || e.target.closest('button')) return; // 편집의 ▲▼ 버튼은 그냥 누르기
    const x0 = e.clientX, y0 = e.clientY, touch = e.pointerType !== 'mouse', handle = e.currentTarget, pointerId = e.pointerId;
    const s = { active: false, y: y0, before: undefined, raf: 0 };
    const place = () => {
      const nav = navRef.current;
      if (!nav) return;
      let before = null;
      for (const el of nav.querySelectorAll('[data-group-id]')) {
        if (el.dataset.groupId === id) continue;
        const r = el.getBoundingClientRect();
        if (s.y < r.top + r.height / 2) { before = el.dataset.groupId; break; }
      }
      if (before !== s.before) { s.before = before; setDrag({ id, before }); }
    };
    const tick = () => {
      const nav = navRef.current;
      if (!s.active || !nav) return;
      const r = nav.getBoundingClientRect(), edge = 56;
      const dy = s.y < r.top + edge ? -Math.ceil((r.top + edge - s.y) / 4) : s.y > r.bottom - edge ? Math.ceil((s.y - (r.bottom - edge)) / 4) : 0;
      if (dy) { nav.scrollTop += dy; place(); }
      s.raf = requestAnimationFrame(tick);
    };
    const activate = () => {
      s.active = true;
      try { handle.setPointerCapture(pointerId); } catch { /* 이미 놓음 */ }
      navigator.vibrate?.(8);
      setDrag({ id, before: undefined });
      s.raf = requestAnimationFrame(tick);
    };
    const move = (ev) => {
      s.y = ev.clientY;
      if (!s.active) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        if (touch) { stop(false); return; } // 터치: 오래 누르기 전에 움직이면 스크롤로 본다
        clearTimeout(s.timer); activate();
      }
      ev.preventDefault();
      place();
    };
    const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); stop(false); } };
    const stop = (commit) => {
      clearTimeout(s.timer); cancelAnimationFrame(s.raf);
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('keydown', key);
      if (commit && s.active && s.before !== undefined) onDrop(id, s.before);
      live.current = null;
      setDrag(null);
    };
    const up = () => stop(true);
    const cancel = () => stop(false);
    s.timer = setTimeout(activate, HOLD_MS);
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
    live.current = { stop };
  }, [navRef, onDrop]);
  return [drag, start];
}

export default function AdminSideNav({ tab, prefs, updatePrefs, resetPrefs, saveState, onLogout }) {
  const { t, language, setLanguage } = useI18n();
  const [editing, setEditing] = useState(false);
  const [drawer, setDrawer] = useState(false); // 모바일 서랍 열림
  const [drag, setDrag] = useState(null);      // 끌고 있는 { group, id }
  const menu = useMemo(() => arrangeMenu(MENU, prefs), [prefs]);
  const navRef = useRef(null);
  const dropGroup = useCallback((id, before) => updatePrefs((p) => placeGroup(MENU, p, id, before)), [updatePrefs]);
  const [groupDrag, startGroupDrag] = useGroupDrag(navRef, dropGroup);
  // 놓아도 순서가 그대로인 자리(자기 바로 뒤)에는 선을 안 그린다
  const movable = menu.filter((g) => !g.pinned).map((g) => g.id);
  const dropBefore = (() => {
    if (!groupDrag || groupDrag.before === undefined) return undefined;
    const next = movable[movable.indexOf(groupDrag.id) + 1] ?? null;
    return groupDrag.before === next ? undefined : groupDrag.before;
  })();
  const groupName = (group) => (NAV_KEYS[group.id] ? t(NAV_KEYS[group.id]) : group.id);
  useEffect(() => { setDrawer(false); }, [tab]);
  return (
    <>
      <button type="button" className="side-drawer-open" aria-label={t('adminNavOpen')} aria-expanded={drawer} onClick={() => setDrawer(true)}>{t('adminNavMenuButton')}</button>
      {drawer && <div className="side-scrim" onClick={() => setDrawer(false)} aria-hidden="true" />}
      <nav ref={navRef} className={`side${prefs.collapsed ? ' collapsed' : ''}${drawer ? ' open' : ''}${editing ? ' editing' : ''}${groupDrag ? ' group-dragging' : ''}`} aria-label={t('adminMenuAria')}
        style={{ '--nav-w': `${prefs.collapsed ? 52 : prefs.width}px` }}>
        <div className="side-top">
          {!prefs.collapsed && <h1>{t('adminTitle')}</h1>}
          <button type="button" className="ghost side-icon side-collapse" aria-label={prefs.collapsed ? t('adminNavExpand') : t('adminNavCollapse')} aria-pressed={prefs.collapsed}
            onClick={() => { updatePrefs((p) => ({ ...p, collapsed: !p.collapsed })); setEditing(false); }}>{prefs.collapsed ? '»' : '«'}</button>
          <button type="button" className="ghost side-icon side-drawer-close" aria-label={t('adminNavClose')} onClick={() => setDrawer(false)}>✕</button>
        </div>
        {!prefs.collapsed && menu.map((group, gi) => (<Fragment key={group.id}>
          {dropBefore === group.id && <div className="side-drop-line" aria-hidden="true" />}
          <div className={`side-group${group.pinned ? ' pinned' : ''}${groupDrag?.id === group.id ? ' lifted' : ''}`} data-group-id={group.pinned ? undefined : group.id}>
            <h2 className={group.pinned ? undefined : 'side-group-handle'} title={group.pinned ? undefined : t('adminNavGroupDragHint')}
              onPointerDown={group.pinned ? undefined : (e) => startGroupDrag(e, group.id)} onContextMenu={group.pinned ? undefined : (e) => e.preventDefault()}>
              {!group.pinned && <span className="side-grip" aria-hidden="true">⠿</span>}
              <span className="side-group-name">{group.pinned ? t('adminNavPinned') : NAV_KEYS[group.id] ? t(NAV_KEYS[group.id]) : group.label}</span>
              {editing && !group.pinned && <span className="side-move">
                <button type="button" className="ghost" aria-label={t('adminNavGroupUp', { name: groupName(group) })} disabled={gi === (menu[0]?.pinned ? 1 : 0)} onClick={() => updatePrefs((p) => moveGroup(MENU, p, group.id, -1))}>▲</button>
                <button type="button" className="ghost" aria-label={t('adminNavGroupDown', { name: groupName(group) })} disabled={gi === menu.length - 1} onClick={() => updatePrefs((p) => moveGroup(MENU, p, group.id, 1))}>▼</button>
              </span>}
            </h2>
            {group.tabs.map(([id], ti) => (
              <div key={id} className={`side-item${drag?.id === id && drag.group === group.id ? ' dragging' : ''}`}
                draggable={editing} onDragStart={() => setDrag({ group: group.id, id })} onDragEnd={() => setDrag(null)}
                onDragOver={(e) => { if (editing && drag?.group === group.id) e.preventDefault(); }}
                onDrop={(e) => { e.preventDefault(); if (drag?.group === group.id && drag.id !== id) updatePrefs((p) => moveTab(MENU, p, group.id, drag.id, id)); setDrag(null); }}>
                <a href={routeHash({ tab: id })} className={tab === id ? 'on' : ''} aria-current={tab === id ? 'page' : undefined}>{tabLabelIn(id, t)}</a>
                {editing && <span className="side-move">
                  <button type="button" className="ghost" aria-label={t('adminNavItemUp', { name: tabLabelIn(id, t) })} disabled={ti === 0} onClick={() => updatePrefs((p) => moveTab(MENU, p, group.id, id, -1))}>▲</button>
                  <button type="button" className="ghost" aria-label={t('adminNavItemDown', { name: tabLabelIn(id, t) })} disabled={ti === group.tabs.length - 1} onClick={() => updatePrefs((p) => moveTab(MENU, p, group.id, id, 1))}>▼</button>
                  <button type="button" className="ghost" aria-label={t(prefs.pinned.includes(id) ? 'adminNavUnpin' : 'adminNavPin', { name: tabLabelIn(id, t) })} aria-pressed={prefs.pinned.includes(id)}
                    onClick={() => updatePrefs((p) => togglePin(p, id))}>{prefs.pinned.includes(id) ? '★' : '☆'}</button>
                </span>}
              </div>
            ))}
          </div>
        </Fragment>))}
        {!prefs.collapsed && dropBefore === null && <div className="side-drop-line" aria-hidden="true" />}
        {!prefs.collapsed && <div className="side-foot">
          <button type="button" className={editing ? '' : 'ghost'} aria-pressed={editing} onClick={() => setEditing((v) => !v)}>{editing ? t('adminNavEditDone') : t('adminNavEdit')}</button>
          {editing && <div className="side-settings">
            <label>{t('adminNavSide')} <select value={prefs.side} onChange={(e) => updatePrefs((p) => ({ ...p, side: e.target.value }))}><option value="left">{t('adminNavLeft')}</option><option value="right">{t('adminNavRight')}</option></select></label>
            <label>{t('adminNavWidth')} <input type="range" min={NAV_WIDTH.min} max={NAV_WIDTH.max} step={10} value={prefs.width} onChange={(e) => updatePrefs((p) => resize(p, e.target.value))} /></label>
            <button type="button" className="ghost" onClick={resetPrefs}>{t('adminNavReset')}</button>
            <small className="muted">{t('adminNavHint')}{saveState ? ` · ${t(saveState)}` : ''}</small>
          </div>}
          <a href="../">{t('adminBackToGame')}</a>
          <Logout onDone={onLogout} />
          <label className="side-lang">{t('adminLanguage')} <select value={language} onChange={(e) => setLanguage(e.target.value)}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
        </div>}
        {!prefs.collapsed && <ResizeHandle prefs={prefs} update={updatePrefs} label={t('adminNavResize')} />}
      </nav>
    </>
  );
}
