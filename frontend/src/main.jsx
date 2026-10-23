import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles/style.css';
import { installChunkReload } from './chunkReload.js';

installChunkReload(); // 재배포 뒤 예전 화면이 지워진 청크를 찾으면 한 번 새로 고침

// StrictMode는 개발 중 효과를 두 번 실행해서 3D 월드를 두 번 만들기 때문에 쓰지 않음
createRoot(document.getElementById('root')).render(<App />);
