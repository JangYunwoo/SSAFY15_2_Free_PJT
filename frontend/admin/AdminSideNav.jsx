import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { call } from '../src/api/v1.js';
import { Logout } from './Login.jsx';
import { MENU, NAV_KEYS, routeHash, tabLabelIn } from './adminNav.js';
import { NAV_WIDTH, arrangeMenu, clearLocalPrefs, moveGroup, moveTab, normalizePrefs, prefsBody, readLocalPrefs, resize, togglePin, writeLocalPrefs } from './adminNavPrefs.js';
import { LANGUAGES, useI18n } from '../src/i18n.js';

// ============================================================
//  관리자 왼쪽 메뉴 (작업지시 6번 내비게이션 개인화)
//  접기 · 펼치기 · 묶음/항목 순서(끌기 · ▲▼) · 자주 쓰는 항목 고정 · 좌우 위치 · 너비 · 초기화 · 모바일 서랍.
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

export default function AdminSideNav({ tab, prefs, updatePrefs, resetPrefs, saveState, onLogout }) {
  const { t, language, setLanguage } = useI18n();
  const [editing, setEditing] = useState(false);
  const [drawer, setDrawer] = useState(false); // 모바일 서랍 열림
  const [drag, setDrag] = useState(null);      // 끌고 있는 { group, id }
  const menu = useMemo(() => arrangeMenu(MENU, prefs), [prefs]);
  const groupName = (group) => (NAV_KEYS[group.id] ? t(NAV_KEYS[group.id]) : group.id);
  useEffect(() => { setDrawer(false); }, [tab]);
  return (
    <>
      <button type="button" className="side-drawer-open" aria-label={t('adminNavOpen')} aria-expanded={drawer} onClick={() => setDrawer(true)}>{t('adminNavMenuButton')}</button>
      {drawer && <div className="side-scrim" onClick={() => setDrawer(false)} aria-hidden="true" />}
      <nav className={`side${prefs.collapsed ? ' collapsed' : ''}${drawer ? ' open' : ''}${editing ? ' editing' : ''}`} aria-label={t('adminMenuAria')}
        style={{ '--nav-w': `${prefs.collapsed ? 52 : prefs.width}px` }}>
        <div className="side-top">
          {!prefs.collapsed && <h1>{t('adminTitle')}</h1>}
          <button type="button" className="ghost side-icon side-collapse" aria-label={prefs.collapsed ? t('adminNavExpand') : t('adminNavCollapse')} aria-pressed={prefs.collapsed}
            onClick={() => { updatePrefs((p) => ({ ...p, collapsed: !p.collapsed })); setEditing(false); }}>{prefs.collapsed ? '»' : '«'}</button>
          <button type="button" className="ghost side-icon side-drawer-close" aria-label={t('adminNavClose')} onClick={() => setDrawer(false)}>✕</button>
        </div>
        {!prefs.collapsed && menu.map((group, gi) => (
          <div key={group.id} className={`side-group${group.pinned ? ' pinned' : ''}`}>
            <h2>{group.pinned ? t('adminNavPinned') : NAV_KEYS[group.id] ? t(NAV_KEYS[group.id]) : group.label}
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
        ))}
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
