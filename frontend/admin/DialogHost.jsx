import { useEffect, useRef, useState } from 'react';
import { attachDialogHost, nextDialog, setDialogBusy } from './adminDialog.js';

/** 관리자 확인 창 하나 (askText · askConfirm · tell 이 쓰는 모달). AdminApp 에 한 번만 둔다 */
export default function DialogHost() {
  const [req, setReq] = useState(null);
  const [text, setText] = useState('');
  const [checked, setChecked] = useState(false);
  const dialog = useRef(null);
  const input = useRef(null);

  useEffect(() => attachDialogHost((r) => {
    setDialogBusy(true);
    setReq(r); setText(r.initial ?? ''); setChecked(false);
  }), []);
  useEffect(() => {
    const d = dialog.current;
    if (!req || !d) return;
    if (!d.open) d.showModal?.();
    (input.current || d.querySelector('button.primary-action'))?.focus();
  }, [req]);

  if (!req) return null;
  const close = (value) => {
    dialog.current?.close?.();
    const r = req;
    setReq(null); setDialogBusy(false);
    r.resolve(value);
    setTimeout(nextDialog, 0);
  };
  const min = req.minLength ?? 0;
  const tooShort = req.kind === 'text' && text.trim().length < min;
  const blocked = tooShort || (req.twice && !checked);
  const submit = (e) => {
    e.preventDefault();
    if (blocked) return;
    close(req.kind === 'text' ? text : true);
  };
  const cancelValue = req.kind === 'text' ? null : req.kind === 'confirm' ? false : undefined;
  return (
    <dialog ref={dialog} className={`admin-dialog${req.danger ? ' danger' : ''}`} onCancel={(e) => { e.preventDefault(); close(cancelValue); }}>
      <form onSubmit={submit}>
        {req.title && <h3>{req.title}</h3>}
        <p className="dialog-message">{req.message}</p>
        {req.kind === 'text' && (
          <textarea ref={input} rows={req.rows || 2} value={text} maxLength={req.maxLength || 500} placeholder={req.placeholder || ''}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) submit(e); }} />
        )}
        {tooShort && text.length > 0 && <p className="error">{min}자 이상 써 주세요.</p>}
        {req.twice && (
          <label className="check twice"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> 내용을 확인했어요. 되돌리기 어려운 작업이에요.</label>
        )}
        <div className="row dialog-actions">
          {req.kind !== 'tell' && <button type="button" className="ghost" onClick={() => close(cancelValue)}>취소</button>}
          <button type="submit" className={`primary-action${req.danger ? ' danger' : ''}`} disabled={blocked}>{req.confirmText || '확인'}</button>
        </div>
      </form>
    </dialog>
  );
}
