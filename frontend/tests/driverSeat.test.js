import test from 'node:test';
import assert from 'node:assert/strict';
import { HEAD_SHARE, seatScale } from '../src/game/driverSeat.js';
import { passengerSeat, SEAT_Y } from '../src/game/rideAlong.js';

const BASE = 0.8;

test('seated size puts the chin on the car roof line so the whole face shows above it', () => {
  const headTop = 1.7, hip = 0.55, seated = headTop - hip;
  const k = seatScale({ headTop, hip, carTop: 0.33, seatY: 0.1, base: BASE });
  assert.ok(k < BASE);
  const chin = 0.1 + seated * (1 - HEAD_SHARE) * k;
  assert.ok(Math.abs(chin - 0.33) < 1e-9, 'chin at the roof');
  assert.ok(0.1 + seated * k > 0.33, 'head above the roof');
});

test('a taller car gives a bigger driver, never bigger than walking size, never vanishingly small', () => {
  const at = (carTop) => seatScale({ headTop: 1.7, hip: 0.55, carTop, seatY: 0.15, base: BASE });
  assert.ok(at(0.6) > at(0.35));
  assert.equal(at(50), BASE, 'capped at the normal size');
  assert.equal(at(0.151), BASE * 0.25, 'floor so the driver stays visible');
  assert.equal(seatScale({ headTop: 1, hip: 2, carTop: 0.3, seatY: 0.1, base: BASE }), BASE, 'broken size → normal');
  assert.equal(seatScale({ headTop: 1.7, hip: 0.5, carTop: 0, seatY: 0.1, base: BASE }), BASE, 'unknown car → normal');
});

test('the passenger sits on the right of the car centre (driver centre), following the car heading', () => {
  const c = { x: 10, z: 20, h: 0 };
  const [x, z] = passengerSeat(c);
  assert.ok(x < c.x && Math.abs(z - c.z) < 1e-9, 'facing +z the right side is -x');
  const [x2, z2] = passengerSeat({ ...c, h: Math.PI / 2 });
  assert.ok(Math.abs(x2 - c.x) < 1e-9 && z2 > c.z, 'turned to +x the right side is +z');
  assert.ok(SEAT_Y > 0);
});
