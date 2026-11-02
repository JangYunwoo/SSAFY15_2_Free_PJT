import React from 'react';
import { createRoot } from 'react-dom/client';
import CasinoLounge from './components/casinoLounge/CasinoLounge.jsx';
import './styles/style.css';

createRoot(document.getElementById('root')).render(<CasinoLounge onClose={() => { location.href = './'; }} />);
