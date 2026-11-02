import { useState } from 'react';
import { ContentReports, DesignReview } from './Content.jsx';

// 콘텐츠 관리: 유저가 만든 것(그림 · 이름 · 디자인) 신고 처리와 디자인 심사를 한 곳에서
const VIEWS = [['reports', '신고된 콘텐츠'], ['design', '디자인 심사']];

export default function ContentAdmin({ api, initialView }) {
  const [view, setView] = useState(initialView === 'design' ? 'design' : 'reports');
  return (
    <section>
      <div className="segmented" role="tablist" aria-label="콘텐츠 관리">
        {VIEWS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? 'on' : ''} onClick={() => setView(id)}>{label}</button>
        ))}
      </div>
      {view === 'reports' ? <ContentReports api={api} /> : <DesignReview api={api} />}
    </section>
  );
}
