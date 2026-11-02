import { useCallback, useEffect, useRef, useState } from 'react';
import { chatHistoryRange, koreanToday } from './chatHistoryDates.js';
import { placeName } from './adminWords.js';

const time = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export default function ChatHistory({ api, onOpenPlayer }) {
  const [today] = useState(() => koreanToday());
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [formError, setFormError] = useState('');
  const [result, setResult] = useState({ range: null, items: [], nextCursor: null, status: 'idle', error: '', before: null });
  const request = useRef(0);

  const load = useCallback(async (range, before = null) => {
    const current = ++request.current;
    setResult((previous) => ({
      range, items: before ? previous.items : [], nextCursor: before ? previous.nextCursor : null,
      status: 'loading', error: '', before,
    }));
    try {
      const page = await api.chatHistory({ from: range.from, to: range.to, before, size: 50 });
      if (request.current !== current) return;
      setResult((previous) => ({
        ...previous, items: before ? [...previous.items, ...page.items] : page.items,
        nextCursor: page.nextCursor, status: 'ready',
      }));
    } catch (error) {
      if (request.current !== current) return;
      setResult((previous) => ({ ...previous, status: 'error', error: error?.message || '채팅 내역을 불러오지 못했어요.' }));
    }
  }, [api]);

  useEffect(() => {
    load(chatHistoryRange(today, today).range);
    return () => { request.current += 1; };
  }, [load, today]);

  const search = (event) => {
    event.preventDefault();
    const parsed = chatHistoryRange(startDate, endDate);
    setFormError(parsed.error || '');
    if (parsed.range) load(parsed.range);
  };

  return (
    <section className="chat-history" aria-labelledby="chat-history-title">
      <h2 id="chat-history-title">채팅 내역</h2>
      <p className="muted" id="chat-history-dates">한국 시간 기준이에요. 시작일과 종료일을 모두 포함해 최신순으로 보여줘요. 개인 공간을 포함한 채팅 장소도 확인할 수 있어요.</p>
      <form className="row chat-history-filter" onSubmit={search} noValidate aria-describedby="chat-history-dates">
        <label>시작일<input type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
        <label>종료일<input type="date" required value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
        <button type="submit">조회</button>
      </form>
      {formError && <p className="error" role="alert">{formError}</p>}
      {result.range && <p className="muted">조회 기간 {result.range.startDate} ~ {result.range.endDate} · 한국 시간 · {result.items.length}건 불러옴</p>}
      {result.status === 'loading' && <p role="status">채팅 내역을 불러오는 중…</p>}
      {result.error && <div className="chat-history-error" role="alert">
        <p className="error">{result.error}</p>
        <button type="button" className="ghost" onClick={() => load(result.range, result.before)}>다시 시도</button>
      </div>}
      {result.status === 'ready' && result.items.length === 0 && <p role="status">선택한 기간에 채팅 내역이 없어요.</p>}
      {result.items.length > 0 && <div className="scroll-x"><table className="chat-history-table">
        <caption>실시간 채팅 내역 · 시간은 한국 시간</caption>
        <thead><tr><th scope="col">시간</th><th scope="col">보낸 사람</th><th scope="col">장소</th><th scope="col">내용</th></tr></thead>
        <tbody>{result.items.map((line) => <tr key={line.id}>
          <td><time dateTime={line.at}>{time.format(new Date(line.at))}</time></td>
          <td><button type="button" className="link" onClick={() => onOpenPlayer(line.playerId)}>{line.name}</button><small className="muted">{line.publicId}</small></td>
          <td>{placeName(line.place)}</td>
          <td className="chat-history-text">{line.text}</td>
        </tr>)}</tbody>
      </table></div>}
      {result.nextCursor && result.status !== 'error' && <button type="button" className="ghost" disabled={result.status === 'loading'} onClick={() => load(result.range, result.nextCursor)}>더 보기</button>}
    </section>
  );
}
