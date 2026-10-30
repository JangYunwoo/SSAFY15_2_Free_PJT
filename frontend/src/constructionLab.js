import {mountConstructionGame} from './constructionGame.js';
const game=mountConstructionGame(document.querySelector('#lab'));
if(import.meta.hot)import.meta.hot.dispose(()=>game.dispose());
