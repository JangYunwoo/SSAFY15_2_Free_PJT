import { wheelBetKey } from './rouletteWheelState.js';

export function createRouletteWheelSession({ client, onState, onError, now = Date.now, schedule = setTimeout, cancel = clearTimeout }) {
  let generation = 0, timer = null, active = false, received = null;
  let pending = false, requestNo = 0, appliedNo = 0, heartbeatAt = 0;
  let presenceFlight = null, commandFlight = null;
  let stopFlight = Promise.resolve();
  const publish = (snapshot, request, owner) => {
    if (!active || generation !== owner) return;
    if (received) {
      const time = Date.parse(snapshot.serverNow), previousTime = Date.parse(received.serverNow);
      if (snapshot.roundNo < received.roundNo || time < previousTime) return;
      if (snapshot.roundNo === received.roundNo && time === previousTime && request < appliedNo) return;
    }
    appliedNo = Math.max(appliedNo, request);
    received = { ...snapshot, receivedAt: now() };
    onState(received);
  };
  async function refresh(owner, presence = false) {
    const request = ++requestNo;
    const flight = presence ? client.presence() : client.state();
    if (presence) presenceFlight = flight;
    try { publish(await flight, request, owner); }
    finally { if (presenceFlight === flight) presenceFlight = null; }
  }
  async function poll(owner) {
    if (!active || generation !== owner) return;
    try {
      const heartbeat = now() >= heartbeatAt;
      if (heartbeat) heartbeatAt = now() + 5000;
      await refresh(owner, heartbeat);
    } catch (error) {
      if (active && generation === owner) { heartbeatAt = 0; onError(error); }
    } finally {
      if (active && generation === owner) timer = schedule(() => void poll(owner), 750);
    }
  }
  return {
    start() {
      if (active) return;
      active = true;
      const owner = ++generation;
      heartbeatAt = 0;
      void stopFlight.then(() => poll(owner));
    },
    stop() {
      if (!active) return stopFlight;
      active = false;
      generation++;
      cancel(timer);
      timer = null;
      const flights = [presenceFlight, commandFlight].filter(Boolean);
      stopFlight = Promise.allSettled(flights).then(() => client.leave()).catch(() => {});
      return stopFlight;
    },
    get state() { return received; },
    get busy() { return pending; },
    async command(kind, value) {
      if (!active || pending) return null;
      const owner = generation;
      let request;
      pending = true;
      const previousStop = stopFlight;
      const flight = (async () => {
        await previousStop;
        if (!active || generation !== owner) return null;
        if (kind === 'seat') {
          await client.presence();
          if (!active || generation !== owner) return null;
          request = ++requestNo;
          return client.seat(value);
        }
        request = ++requestNo;
        return client.bet(received?.roundId, value, wheelBetKey(received?.roundId));
      })();
      commandFlight = flight;
      try {
        const snapshot = await flight;
        if (!snapshot) return null;
        publish(snapshot, request, owner);
        return active && generation === owner ? received : null;
      } finally { if (commandFlight === flight) commandFlight = null; pending = false; }
    },
  };
}
