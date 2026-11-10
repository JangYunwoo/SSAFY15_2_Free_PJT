import './styles/fps-prototype.css';
import {mountPractice} from './fps-practice-session.js';
const dispose=mountPractice({canvas:document.getElementById('fps-canvas'),root:document.getElementById('fps-ui'),params:new URLSearchParams(location.search)});
if(import.meta.hot)import.meta.hot.dispose(dispose);
