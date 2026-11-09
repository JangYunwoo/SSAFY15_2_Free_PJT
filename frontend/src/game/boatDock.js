// 선착장 메뉴에 보일 것 (순수 계산 — BoatDockPanel): 내 보트가 여기 있는지 · 다른 선착장인지 · 탈 보트 · 회수 가능
export function dockView(state, pierId) {
  const boats = state?.items || [];
  const selected = boats.find((b) => b.selected) || null;
  const active = state?.active || null;
  const here = !!active && active.pier?.id === pierId;
  const activeBoat = active ? boats.find((b) => b.id === active.boatId) : null;
  return {
    selected,
    active,
    here,
    elsewhere: active && !here ? active.pier : null,
    rideLabel: here ? `${activeBoat?.name || '내 보트'} 타기` : !active && selected ? `${selected.name} 꺼내서 타기` : null,
    canRecall: here && !active.aboard,
  };
}
