import { useEffect, useRef } from 'react';

// native dialog가 포커스 이동·복귀와 배경 입력 차단을 담당한다.
export default function MarketDialog({ title, children, onClose, busy = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current, previous = document.activeElement;
    node.showModal();
    return () => { node.close(); if (previous?.isConnected && !document.querySelector('dialog[open]')) previous.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={ref} className="market-dialog" aria-label={title} onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }} onKeyDown={(event) => event.stopPropagation()}>
    <header><h2>{title}</h2><button type="button" className="btn" disabled={busy} onClick={onClose} autoFocus aria-label={`${title} 닫기`}>닫기</button></header>
    {children}
  </dialog>;
}
