const EDGE_GAP = 8;

const round = (value) => Math.round(value);

export function chooseLanguageSelectorPosition({
  clock,
  mission,
  minimap,
  selectorWidth,
  viewportWidth,
  leftHudBottom = clock.bottom,
}) {
  const width = Math.max(selectorWidth || 0, 36);
  const viewportRight = viewportWidth - EDGE_GAP;
  const fits = (left, rightBoundary = viewportRight) => left >= EDGE_GAP && left + width <= rightBoundary - EDGE_GAP;

  const besideClock = clock.right + EDGE_GAP;
  const clockBoundary = mission?.left ?? minimap?.left ?? viewportRight;
  if (fits(besideClock, clockBoundary)) {
    return { left: `${round(besideClock)}px`, top: `${round(clock.top + EDGE_GAP)}px` };
  }

  if (mission) {
    const besideMission = mission.right + EDGE_GAP;
    const missionBoundary = minimap?.left ?? viewportRight;
    if (fits(besideMission, missionBoundary)) {
      return { left: `${round(besideMission)}px`, top: `${round(mission.top + EDGE_GAP)}px` };
    }
  }

  const safeLeft = Math.min(Math.max(clock.left, EDGE_GAP), viewportRight - width);
  return {
    left: `${round(safeLeft)}px`,
    top: `${round(Math.max(clock.bottom, leftHudBottom) + EDGE_GAP)}px`,
  };
}
