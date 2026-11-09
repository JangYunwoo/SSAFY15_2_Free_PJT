import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n.js';

export default function QuestAbandonDialog({ title, busy, error, onCancel, onConfirm }) {
  const { t } = useI18n();
  const dialog = useRef(null), cancel = useRef(null);
  useEffect(() => {
    const previous = document.activeElement, node = dialog.current;
    node.showModal(); cancel.current?.focus();
    return () => { node.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return createPortal(<dialog ref={dialog} className="panel quest-abandon-dialog" aria-labelledby="quest-abandon-title" aria-describedby="quest-abandon-warning"
    onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}>
    <h2 id="quest-abandon-title">{t('questLogAbandonTitle')}</h2>
    <p className="quest-abandon-name">{title}</p>
    <p id="quest-abandon-warning">{t('questLogAbandonWarning')}</p>
    {error && <p role="alert">{error}</p>}
    <div className="quest-abandon-buttons">
      <button ref={cancel} type="button" className="btn green" disabled={busy} onClick={onCancel}>{t('questLogAbandonKeep')}</button>
      <button type="button" className="btn" disabled={busy} onClick={onConfirm}>{t(busy ? 'questLogAbandonBusy' : 'questLogAbandonConfirm')}</button>
    </div>
  </dialog>, document.body);
}
