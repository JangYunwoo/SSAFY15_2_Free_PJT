/** The garage asset API contains ordinary cars too; only active GLB bodies are racing looks. */
export function racingAssetLooks(items = []) {
  return items.filter((item) => item?.assetId && item.lifecycleStatus === 'ACTIVE'
    && item.appearanceKind === 'GLB' && item.glbUrl).map((item) => ({
    id: item.assetId,
    source: 'asset',
    name: item.name || item.modelCode || item.vehicleTemplate?.code || `내 차량 ${item.assetId.slice(0, 8)}`,
    colors: [],
    glbUrl: item.glbUrl,
    thumbnailUrl: item.thumbnailUrl ?? null,
    appearance: item.appearance ?? null,
  }));
}

export function racingLookKey(look) {
  return look ? `${look.source === 'asset' ? 'asset' : 'drawn'}:${look.id}` : 'default';
}

export function isCustomRacingLookKey(key) {
  return typeof key === 'string' && (key.startsWith('drawn:') || key.startsWith('asset:'));
}
