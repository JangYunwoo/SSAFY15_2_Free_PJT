/** Shared render entry for games hosted inside the island. */
export function renderMinigameScene(renderer,game){
  if(typeof game.renderScene==='function')return game.renderScene(renderer);
  return renderer.render(game.scene,game.camera);
}
