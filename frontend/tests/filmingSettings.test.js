import assert from 'node:assert/strict';
import test from 'node:test';
import { filmingSnowIntensity, nextFilmingSnowOverride, parseFilmingTime } from '../src/game/filmingSettings.js';

test('촬영 시간은 유효한 시각만 게임 분으로 변환한다', () => {
  assert.equal(parseFilmingTime('00:00'), 0);
  assert.equal(parseFilmingTime('18:30'), 1110);
  assert.equal(parseFilmingTime('23:59'), 1439);
  for (const value of ['', '24:00', '12:60', '8:30', 'abc']) {
    assert.equal(parseFilmingTime(value), null);
  }
});

test('촬영용 눈 설정은 기본 날씨, 끄기, 강제 켜기를 구분한다', () => {
  assert.equal(filmingSnowIntensity(0.4, null), 0.4);
  assert.equal(filmingSnowIntensity(0.4, false), 0);
  assert.equal(filmingSnowIntensity(0, true), 1);
});

test('촬영 패널 눈 버튼은 자동 날씨에서도 첫 클릭에 눈을 켠다', () => {
  const enabled = nextFilmingSnowOverride(null);
  assert.equal(enabled, true);
  assert.equal(filmingSnowIntensity(0, enabled), 1);
  const disabled = nextFilmingSnowOverride(enabled);
  assert.equal(disabled, false);
  assert.equal(filmingSnowIntensity(1, disabled), 0);
  assert.equal(nextFilmingSnowOverride(disabled), true);
});
