import { useUi } from '../game/ui.js';
import PokerPanel from './PokerPanel.jsx';
import MarblePanel from './MarblePanel.jsx';
import RoulettePanel from './RoulettePanel.jsx';
import RouletteFloorPanel from './RouletteFloorPanel.jsx';
import BlackjackPanel from './BlackjackPanel.jsx';
import SlotMachinePanel from './SlotMachinePanel.jsx';
import CasinoLounge from './casinoLounge/CasinoLounge.jsx';
import { ui } from '../game/ui.js';

export default function CasinoPanel({ engine, onTutorial }) {
  const state = useUi((s) => s.casino);
  if (!state) return null;
  if (state.kind === 'lounge') return <CasinoLounge engine={engine} startAtLobby onChooseExternal={game => game === 'poker' ? engine?.openPoker() : game === 'marble' ? engine?.openMarble() : engine?.openBlackjack()} onClose={() => { ui.set({ casino: null }); document.querySelector('#view')?.focus(); }} />;
  if (state.kind === 'marble') return <MarblePanel engine={engine} look={state.look} onBackToGames={() => engine?.openCasinoLounge()} />;
  if (state.kind === 'poker') return <PokerPanel engine={engine} onBackToGames={() => engine?.openCasinoLounge()} />;
  if (state.kind === 'roulette') return state.floor ? <RouletteFloorPanel engine={engine} onTutorial={onTutorial} /> : <RoulettePanel engine={engine} onTutorial={onTutorial} />;
  if (state.kind === 'blackjack') return <BlackjackPanel engine={engine} onBackToGames={() => engine?.openCasinoLounge()} />;
  return <SlotMachinePanel engine={engine} onTutorial={onTutorial} />;
}
