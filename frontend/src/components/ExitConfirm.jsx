import { useEffect, useRef } from 'react';
import { useUi } from '../game/ui.js';

export default function ExitConfirm({ engine }) {
  const open = useUi((s) => s.exitConfirm);
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => dialog.close();
  }, [open]);

  if (!open) return null;
  return (
    <dialog ref={dialogRef} className="panel exit-confirm" aria-labelledby="exit-title" aria-describedby="exit-description"
      onCancel={(event) => { event.preventDefault(); engine.cancelExit(); }}>
      <span className="exit-confirm-icon" aria-hidden="true">🏝️</span>
      <h2 id="exit-title">시작 화면으로 돌아갈까요?</h2>
      <p id="exit-description">계속 서울섬을 둘러보려면 머무르기를 선택해 주세요.</p>
      <div className="exit-confirm-actions">
        <button ref={cancelRef} type="button" className="btn" onClick={() => engine.cancelExit()}>머무르기 <kbd>Esc</kbd></button>
        <button type="button" className="btn green" onClick={() => engine.confirmExit()}>돌아가기</button>
      </div>
    </dialog>
  );
}
