import {battleHeight} from './battleTerrain.js';
/** Asset completion updates data without taking navigation away from the player. */
export async function finishBattleWorkshopLoad(game,epoch){
 try{await game.assetsReady;if(!game.presentation.ready)throw game.assetError||new Error('에셋을 준비하지 못했습니다. 새로고침해 주세요.');if(epoch!==game.epoch)return;game.player.position.y=battleHeight(0,0);const data=await game.client.artworks();if(epoch!==game.epoch)return;game.bank=data.items||{};}
 catch(e){if(epoch===game.epoch)game.error=e.message;}
 finally{if(epoch===game.epoch){game.workshopLoading=false;if(game.workshopView==='workshop')game.paintWorkshop();}}
}
