import { makeSeekableWebm } from './seekableWebm.js';
import { drawFilmingRecordingOverlay } from './filmingRecordingOverlay.js';

const VIDEO_TYPES = [
  { mimeType: 'video/mp4', extension: '.mp4' },
  { mimeType: 'video/webm;codecs=vp9', extension: '.webm' },
  { mimeType: 'video/webm;codecs=vp8', extension: '.webm' },
  { mimeType: 'video/webm', extension: '.webm' },
];
const RECORDING_FRAME_RATE = 120;

export function recordingFormat(Recorder) {
  return VIDEO_TYPES.find(({ mimeType }) => Recorder.isTypeSupported?.(mimeType)) || null;
}

export function recordingFilename(date = new Date(), extension = '.webm') {
  const stamp = [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0')).join('');
  return `seoulisland-${stamp}${extension}`;
}

function downloadRecording(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function createFilmingRecorder({
  canvas,
  Recorder = globalThis.MediaRecorder,
  createCanvas = () => document.createElement('canvas'),
  getOverlay = () => null,
  chooseFile = (options) => globalThis.showSaveFilePicker?.(options),
  download = downloadRecording,
  onStatus = () => {},
  onSaved = () => {},
  onCancelled = () => {},
  onError = () => {},
  now = () => Date.now(),
}) {
  let active = null;
  let saving = false;
  let disposed = false;

  function start() {
    if (disposed || active || saving) return false;
    const format = Recorder && recordingFormat(Recorder);
    if (!format) throw new Error('이 브라우저에서는 게임 화면 녹화를 사용할 수 없어요.');
    const recordingCanvas = createCanvas();
    recordingCanvas.width = canvas.width;
    recordingCanvas.height = canvas.height;
    const context = recordingCanvas.getContext?.('2d', { alpha: false });
    if (!context || !recordingCanvas.captureStream) throw new Error('이 브라우저에서는 게임 화면 녹화를 사용할 수 없어요.');
    const stream = recordingCanvas.captureStream(RECORDING_FRAME_RATE); // 게임 화면과 선택한 성능 패널만 합성한다. 마이크는 넣지 않는다.
    let recorder;
    try {
      recorder = new Recorder(stream, { mimeType: format.mimeType, videoBitsPerSecond: 16_000_000 });
      const chunks = [];
      const startedAt = now();
      const session = { recorder, stream, chunks, format, startedAt, recordingCanvas, context, stopping: false, error: null, finished: null };
      session.finished = new Promise((resolve) => {
        recorder.addEventListener('dataavailable', (event) => { if (event.data?.size) chunks.push(event.data); });
        recorder.addEventListener('error', (event) => { session.error = event.error || new Error('녹화 중 오류가 발생했어요.'); });
        recorder.addEventListener('stop', () => {
          stream.getTracks().forEach((track) => track.stop());
          resolve(new Blob(chunks, { type: recorder.mimeType || format.mimeType }));
          if (!session.stopping && active === session) {
            active = null;
            onStatus(0);
            onError(session.error || new Error('녹화가 예기치 않게 종료됐어요.'));
          }
        }, { once: true });
      });
      recorder.start(1000);
      active = session;
      onStatus(startedAt);
      return true;
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      throw error;
    }
  }

  function captureFrame() {
    if (!active) return false;
    const session = active;
    try {
      const { context, recordingCanvas } = session;
      context.drawImage(canvas, 0, 0, recordingCanvas.width, recordingCanvas.height);
      drawFilmingRecordingOverlay(context, getOverlay(), recordingCanvas.width, recordingCanvas.height,
        canvas.clientWidth || canvas.width, canvas.ownerDocument?.defaultView?.getComputedStyle(canvas).fontFamily || 'sans-serif');
      return true;
    } catch (error) {
      active = null;
      session.stopping = true;
      onStatus(0);
      if (session.recorder.state !== 'inactive') session.recorder.stop();
      onError(error);
      return false;
    }
  }

  async function stop() {
    if (!active || saving) return false;
    const session = active;
    const durationMs = Math.max(1, now() - session.startedAt);
    active = null;
    saving = true;
    session.stopping = true;
    onStatus(0);
    const filename = recordingFilename(new Date(), session.format.extension);
    try {
      session.recorder.stop();
      // 저장 창은 F4 keydown의 사용자 동작이 살아 있는 동안, 첫 await보다 먼저 연다.
      let picked;
      try {
        picked = Promise.resolve(chooseFile({
          id: 'seoulisland-filming',
          suggestedName: filename,
          types: [{ description: '게임 영상', accept: { [session.format.mimeType.split(';')[0]]: [session.format.extension] } }],
        })).then((handle) => ({ handle }), (error) => ({ error }));
      } catch (error) {
        picked = Promise.resolve({ error });
      }
      const recordedBlob = await session.finished;
      const { handle, error } = await picked;
      if (disposed) return false;
      if (session.error) throw session.error;
      if (error?.name === 'AbortError') { onCancelled(); return false; }
      if (error) throw error;
      if (!recordedBlob.size) throw new Error('녹화된 영상이 없어요.');
      const blob = await makeSeekableWebm(recordedBlob, durationMs);
      if (handle) {
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
      } else {
        download(blob, filename); // 저장 창 API가 없는 브라우저에서는 기본 다운로드를 사용한다.
      }
      onSaved(filename);
      return true;
    } finally {
      saving = false;
    }
  }

  return {
    toggle: () => active ? stop() : start(),
    captureFrame,
    dispose() {
      disposed = true;
      if (!active) return;
      const session = active;
      active = null;
      session.stopping = true;
      onStatus(0);
      if (session.recorder.state !== 'inactive') session.recorder.stop();
    },
  };
}
