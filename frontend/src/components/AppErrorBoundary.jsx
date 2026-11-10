import { Component } from 'react';
import { i18n } from '../i18n.js';

// 화면 그리기 중 오류가 나도 빈 하늘색 배경만 남지 않게 (2026-11-06: 선언 안 된 이름 하나로 로그인 뒤 화면 전체가 사라졌다)
//  오류는 콘솔에 남겨 버그 신고(consoleRing)에 붙고, 사용자는 무슨 일인지 보고 새로 고칠 수 있다.
//  클래스 컴포넌트라 훅 대신 i18n.t 를 직접 쓴다 (오류 화면에서는 언어를 바꿀 일이 없다)
export default class AppErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) { return { error }; }

  componentDidCatch(error, info) { console.error('render error', error, info?.componentStack); }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const t = i18n.t;
    return (
      <div role="alert" className="panel" style={{ position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', maxWidth: 'min(420px, calc(100vw - 32px))', padding: 24, textAlign: 'center', zIndex: 1000 }}>
        <h2 style={{ margin: '0 0 8px' }}>{t('appErrorTitle')}</h2>
        <p style={{ margin: '0 0 16px' }}>{t('appErrorBody')}{i18n.get() !== 'en' && <><br /><small>Something went wrong. Please reload.</small></>}</p>
        <small style={{ display: 'block', margin: '0 0 16px', opacity: 0.7, wordBreak: 'break-all' }}>{String(error?.message || error)}</small>
        <button type="button" className="btn green" onClick={() => window.location.reload()}>{t('appErrorReload')}</button>
      </div>
    );
  }
}
