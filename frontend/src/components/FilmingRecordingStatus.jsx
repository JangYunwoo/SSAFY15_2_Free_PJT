import { useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { FILMING_ENABLED } from '../game/filmingEnabled.js';

export default function FilmingRecordingStatus() {
  const startedAt = useUi((state) => state.filming.recordingStartedAt);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!startedAt) return undefined;
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [startedAt]);
  if (!FILMING_ENABLED || !startedAt) return null;
  const minutes = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const seconds = String(elapsed % 60).padStart(2, '0');
  return <div className="filming-recording-status" role="status" aria-live="off">
    <span className="filming-recording-dot" aria-hidden="true" /> 녹화 중 {minutes}:{seconds}
  </div>;
}
