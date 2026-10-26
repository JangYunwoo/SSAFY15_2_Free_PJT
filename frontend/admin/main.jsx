import { createRoot } from 'react-dom/client';
import { enableAdminConsoleSession } from '../src/api/v1.js';
import AdminApp from './AdminApp.jsx';
import './admin.css';

// 게임 로그인과 따로 (쿠키 SEOULISLAND_ADMIN_SESSION)
enableAdminConsoleSession();
createRoot(document.getElementById('root')).render(<AdminApp />);
