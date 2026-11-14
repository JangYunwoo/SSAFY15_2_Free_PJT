import assert from 'node:assert/strict';
import test from 'node:test';
import { createFilmingRecorder, recordingFilename, recordingFormat } from '../src/game/filmingRecorder.js';

class FakeRecorder {
  static isTypeSupported(type) { return type === 'video/webm;codecs=vp8'; }
  constructor(stream, options) {
    this.stream = stream;
    this.mimeType = options.mimeType;
    this.state = 'inactive';
    this.listeners = new Map();
  }
  addEventListener(name, listener) { this.listeners.set(name, listener); }
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    queueMicrotask(() => {
      this.listeners.get('dataavailable')?.({ data: new Blob(['video-data']) });
      this.listeners.get('stop')?.();
    });
  }
}

function fixture(overrides = {}) {
  const stopped = [];
  const draws = [];
  const labels = [];
  const stream = {
    getTracks: () => [{ stop: () => stopped.push('video') }],
    getAudioTracks: () => [],
  };
  const context = {
    drawImage: (...args) => draws.push(args),
    fillText: (value) => labels.push(value),
    save() {}, restore() {}, scale() {}, beginPath() {}, roundRect() {}, rect() {},
    fill() {}, stroke() {}, fillRect() {},
  };
  const recordingCanvas = {
    width: 0, height: 0,
    getContext: () => context,
    captureStream: (fps) => { assert.equal(fps, 120); return stream; },
  };
  const canvas = { width: 1920, height: 1080, clientWidth: 960 };
  return { canvas, createCanvas: () => recordingCanvas, recordingCanvas, stream, draws, labels, stopped, ...overrides };
}

test('F4 recording captures a video-only composite and opens the native save picker before awaiting video data', async () => {
  const calls = [];
  const statuses = [];
  let savedBlob;
  const setup = fixture({
    Recorder: class extends FakeRecorder {
      stop() { calls.push('stop'); super.stop(); }
    },
    chooseFile: (options) => {
      calls.push('picker');
      assert.match(options.suggestedName, /^seoulisland-\d{14}\.webm$/);
      return { createWritable: async () => ({
        write: async (blob) => { savedBlob = blob; },
        close: async () => { calls.push('close'); },
      }) };
    },
    onStatus: (value) => statuses.push(value),
    now: () => 1234,
  });
  const recorder = createFilmingRecorder(setup);
  assert.equal(recorder.toggle(), true);
  assert.deepEqual(statuses, [1234]);
  assert.equal(setup.recordingCanvas.width, setup.canvas.width);
  assert.equal(setup.recordingCanvas.height, setup.canvas.height);
  assert.equal(setup.stream.getAudioTracks().length, 0);
  assert.equal(recorder.captureFrame(0), true);
  assert.equal(setup.draws.length, 1);
  const stop = recorder.toggle();
  assert.deepEqual(calls, ['stop', 'picker']);
  assert.equal(await stop, true);
  assert.equal(await savedBlob.text(), 'video-data');
  assert.equal(savedBlob.type, 'video/webm;codecs=vp8');
  assert.deepEqual(statuses, [1234, 0]);
  assert.deepEqual(setup.stopped, ['video']);
  assert.deepEqual(calls, ['stop', 'picker', 'close']);
});

test('only the selected performance panel is composited over recorded game frames', async () => {
  let overlay = { performance: { fps: 61, triangles: 123456, draws: 78 }, distanceLimitEnabled: true };
  const setup = fixture({ Recorder: FakeRecorder, getOverlay: () => overlay, chooseFile: () => undefined, download: () => {} });
  const recorder = createFilmingRecorder(setup);
  recorder.toggle();
  assert.equal(recorder.captureFrame(0), true);
  assert.equal(recorder.captureFrame(20), true);
  assert.equal(setup.draws.length, 2);
  for (const label of ['📊 렌더링 성능', 'FPS', '61', 'Triangles', '123,456', 'Draw calls', '78', '거리 제한: 80 적용']) {
    assert.ok(setup.labels.includes(label), `${label} must appear in the video`);
  }
  assert.ok(!setup.labels.some((label) => label.includes('녹화') || label.includes('시간 설정')));
  const count = setup.labels.length;
  overlay = null;
  assert.equal(recorder.captureFrame(40), true);
  assert.equal(setup.labels.length, count, 'filming panel and other HTML overlays stay out of the video');
  assert.equal(setup.draws.length, 3);
  assert.equal(await recorder.toggle(), true);
  assert.equal(recorder.captureFrame(80), false);
});

test('cancelling the save picker discards the recording without downloading it', async () => {
  let downloads = 0;
  let cancelled = 0;
  const recorder = createFilmingRecorder(fixture({
    Recorder: FakeRecorder,
    chooseFile: () => Promise.reject(Object.assign(new Error('cancelled'), { name: 'AbortError' })),
    download: () => { downloads++; },
    onCancelled: () => { cancelled++; },
  }));
  recorder.toggle();
  assert.equal(await recorder.toggle(), false);
  assert.equal(cancelled, 1);
  assert.equal(downloads, 0);
});

test('unsupported recorder fails before capture and browsers without a picker use a download', async () => {
  const setup = fixture({ Recorder: FakeRecorder, chooseFile: () => undefined });
  let filename;
  const recorder = createFilmingRecorder({ ...setup, download: (_, name) => { filename = name; } });
  recorder.toggle();
  assert.equal(await recorder.toggle(), true);
  assert.match(filename, /\.webm$/);
  assert.equal(recordingFormat({ isTypeSupported: () => false }), null);
  assert.equal(recordingFilename(new Date(2026, 10, 13, 9, 5, 3)), 'seoulisland-20261113090503.webm');
  assert.throws(() => createFilmingRecorder(fixture({ Recorder: null })).toggle(), /녹화/);
});

test('MP4 is preferred when supported and WebM remains the fallback', () => {
  assert.deepEqual(recordingFormat({ isTypeSupported: (type) => ['video/mp4', 'video/webm'].includes(type) }),
    { mimeType: 'video/mp4', extension: '.mp4' });
  assert.deepEqual(recordingFormat(FakeRecorder),
    { mimeType: 'video/webm;codecs=vp8', extension: '.webm' });
});

test('recording stop saves a WebM with seekable duration metadata', async () => {
  const header = new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3, 0x80,
    0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0x15, 0x49, 0xa9, 0x66, 0x80,
  ]);
  class WebmRecorder extends FakeRecorder {
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        this.listeners.get('dataavailable')?.({ data: new Blob([header]) });
        this.listeners.get('stop')?.();
      });
    }
  }
  let saved;
  let clock = 1000;
  const recorder = createFilmingRecorder(fixture({
    Recorder: WebmRecorder,
    now: () => clock,
    chooseFile: () => ({ createWritable: async () => ({ write: async (blob) => { saved = blob; }, close: async () => {} }) }),
  }));
  recorder.toggle();
  clock = 13_345;
  assert.equal(await recorder.toggle(), true);
  const bytes = new Uint8Array(await saved.arrayBuffer());
  assert.equal(bytes[21], 0x8b);
  assert.equal(new DataView(bytes.buffer).getFloat64(25), 12_345);
});
