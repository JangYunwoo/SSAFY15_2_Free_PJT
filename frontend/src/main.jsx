import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles/style.css';
import { installChunkReload } from './chunkReload.js';
import { initGa } from './lib/ga.js';
import { installConsoleRing } from './lib/consoleRing.js';
import { capturePasswordResetToken } from './lib/passwordResetLink.js';

const resetToken = capturePasswordResetToken();
installConsoleRing(); // 🐞 버그 신고에 붙일 최근 콘솔 오류 20줄 (가려서 담음)
installChunkReload(); // 재배포 뒤 예전 화면이 지워진 청크를 찾으면 한 번 새로 고침
initGa(); // GA4 (운영 빌드에서 측정 ID 가 있을 때만)

// ?racing=monza: 섬 없이 레이싱 화면만 (레이싱 리그 0b · lazy chunk 라 섬 첫 로딩은 그대로)
const racingTrack = new URLSearchParams(window.location.search).get('racing');
if (racingTrack) {
  import('./racing/dev.ts').then((m) => m.startDevRacing(document.getElementById('root'), racingTrack));
} else {
  // StrictMode는 개발 중 효과를 두 번 실행해서 3D 월드를 두 번 만들기 때문에 쓰지 않음
  createRoot(document.getElementById('root')).render(<App resetToken={resetToken} />);
}
