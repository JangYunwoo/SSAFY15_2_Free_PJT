export function renameActiveHome(newName, housing, interior, ui, placedHomes) {
  const after = `${newName}의 집`;
  if (!housing.canEdit || interior?.kind !== 'home' || !placedHomes.mine.has(String(interior.propertyId))) return;
  housing.space.name = after;
  interior.homeInfo.name = after;
  interior.info.title = after;
  const home = ui.get().home;
  ui.set({ place: after, ...(home ? { home: { ...home, name: after } } : {}) });
}
