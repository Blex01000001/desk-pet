import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import type { PetBridge } from '../src/shared/pet-bridge.ts';
import type { CharacterActions, FlightAction } from '../src/shared/character.ts';
import { Behavior } from '../src/renderer/behavior.ts';
import type { Player, PlayOptions } from '../src/renderer/player.ts';

/** A pet whose animations only end when the test says so. */
function createPet(click: string[] = [], start: FlightAction[] = [], end: FlightAction[] = []) {
  const played: string[] = [];
  const interrupted: string[] = [];
  let finish = (): void => {};
  /** What the bridge and the player were told about flights. */
  const flights: string[] = [];
  let land = (): void => {};
  let isPaused = false;
  const player = {
    setPaused: (paused: boolean) => (isPaused = paused),
    setVisible: (visible: boolean) => flights.push(visible ? 'show' : 'hide'),
    play: (action: string, signal: AbortSignal, options?: PlayOptions) =>
      new Promise<void>((resolve, reject) => {
        played.push(action);
        options?.onStart?.();
        let hasEnded = false;
        finish = () => {
          hasEnded = true;
          resolve();
        };
        signal.addEventListener('abort', () => {
          if (!hasEnded) interrupted.push(action);
          reject(signal.reason);
        });
      }),
  };
  let left = 0;
  const bridge = {
    reportLeft: () => left++,
    startFlight: async (use: string, { name, contact }: FlightAction) => {
      flights.push(`${use} ${name} ${contact}`);
    },
    finishFlight: () => new Promise<void>((resolve) => (land = resolve)),
    endFlight: () => flights.push('end'),
  };
  const actions: CharacterActions = { rest: ['idle'], random: [], walk: [], drag: 'drag', click, start, end, other: [], weights: [] };
  const behavior = new Behavior(
    actions,
    player as unknown as Player,
    bridge as unknown as PetBridge,
  );
  const endAction = async (): Promise<void> => {
    finish();
    await settle();
  };
  const endFlight = async (): Promise<void> => {
    land();
    await settle();
  };
  return { behavior, bridge, actions, timesLeft: () => left, isPaused: () => isPaused, played, interrupted, flights, endAction, endFlight };
}

test('an action interrupts the current one', async () => {
  const { behavior, played, interrupted, endAction } = createPet();
  behavior.live();
  behavior.perform('hop');
  await endAction();
  assert.deepEqual(played, ['idle', 'hop', 'idle']);
  assert.deepEqual(interrupted, ['idle']);
});

test('an action waits until the current one has ended, and only the latest counts', async () => {
  const { behavior, played, interrupted, endAction } = createPet();
  behavior.live();
  behavior.performNext('look');
  behavior.performNext('hop');
  await settle();
  assert.deepEqual(played, ['idle']);
  await endAction();
  behavior.performNext('look');
  await endAction();
  await endAction();
  assert.deepEqual(played, ['idle', 'hop', 'look', 'idle']);
  assert.deepEqual(interrupted, []);
});

test('holding the pet lets the current action go on', async () => {
  const { behavior, played, interrupted, endAction } = createPet();
  behavior.live();
  behavior.hold();
  await endAction();
  behavior.release();
  await endAction();
  assert.deepEqual(played, ['idle', 'idle', 'idle']);
  assert.deepEqual(interrupted, []);
  // The next grab may interrupt again.
  behavior.drag();
  behavior.release();
  assert.deepEqual(interrupted, ['idle', 'drag']);
});

test('a waiting action plays after a drag, and is dropped for one that interrupts', async () => {
  const { behavior, played, endAction } = createPet();
  behavior.live();
  behavior.performNext('hop');
  behavior.drag();
  behavior.release();
  await settle();
  assert.deepEqual(played, ['idle', 'drag', 'hop']);
  behavior.performNext('look');
  behavior.perform('spin');
  await endAction();
  assert.deepEqual(played.slice(3), ['spin', 'idle']);
});

test('a click plays an action for clicks, at once or after the current one', async () => {
  const { behavior, played, interrupted, endAction } = createPet(['jump']);
  const click = (finishFirst: boolean): void => {
    behavior.hold();
    behavior.click(finishFirst);
    behavior.release();
  };
  behavior.live();
  click(false);
  await endAction();
  assert.deepEqual(played, ['idle', 'jump', 'idle']);
  assert.deepEqual(interrupted, ['idle']);
  click(true);
  await settle();
  assert.equal(played.length, 3);
  await endAction();
  assert.deepEqual(played.slice(3), ['jump']);
  assert.deepEqual(interrupted, ['idle']);
});

test('a click changes nothing for a character without actions for clicks', async () => {
  const { behavior, played, interrupted } = createPet();
  behavior.live();
  behavior.hold();
  behavior.click(false);
  behavior.release();
  await settle();
  assert.deepEqual(played, ['idle']);
  assert.deepEqual(interrupted, []);
});

test('a press that becomes a drag ends when the pet is released', async () => {
  const { behavior, played, endAction } = createPet();
  behavior.live();
  behavior.hold();
  behavior.drag();
  behavior.release();
  await endAction();
  assert.deepEqual(played, ['idle', 'drag', 'idle', 'idle']);
});

const fly: FlightAction = { name: 'fly', contact: 2, inPlace: false, direction: 'top' };
const up: FlightAction = { name: 'up', contact: 1, inPlace: false, direction: 'top' };

test('a pet arrives in a flight and then rests', async () => {
  const { behavior, played, flights, endFlight } = createPet([], [fly]);
  behavior.arrive();
  assert.equal(behavior.isOutOfReach, true);
  await settle();
  assert.deepEqual(flights, ['start fly 2', 'hide']);
  assert.deepEqual(played, []);
  await endFlight();
  // The flight goes when the first frame of the next action shows.
  assert.deepEqual(played, ['idle']);
  assert.deepEqual(flights.slice(2), ['show', 'end']);
  assert.equal(behavior.isOutOfReach, false);
});

test('an interrupted flight ends before the next one starts', async () => {
  const { behavior, played, flights, endFlight } = createPet([], [fly]);
  behavior.arrive();
  await settle();
  behavior.perform('fly');
  assert.equal(behavior.isOutOfReach, true);
  await settle();
  assert.deepEqual(flights, ['start fly 2', 'hide', 'show', 'end', 'start fly 2', 'hide']);
  await endFlight();
  assert.deepEqual(played, ['idle']);
});

test('a flight can be shown with a contact time that is not saved', async () => {
  const { behavior, played, flights, endFlight } = createPet([], [fly]);
  behavior.live();
  behavior.preview('start', { ...fly, contact: 1 });
  await settle();
  assert.equal(flights[0], 'start fly 1');
  await endFlight();
  assert.deepEqual(played, ['idle', 'idle']);
});

test('a pet without a start action begins to rest at once', async () => {
  const { behavior, played, flights } = createPet();
  behavior.arrive();
  await settle();
  assert.deepEqual(played, ['idle']);
  assert.deepEqual(flights, []);
});

test('a pet that is held does not fly', async () => {
  const { behavior, played, flights, endAction } = createPet([], [fly]);
  behavior.live();
  behavior.hold();
  behavior.performNext('fly');
  await endAction();
  assert.deepEqual(played, ['idle', 'fly']);
  assert.deepEqual(flights, []);
});

test('a pet flies up, stays away and reports that it has left', async () => {
  const { behavior, played, flights, timesLeft, endFlight } = createPet([], [], [up]);
  behavior.live();
  behavior.leave(false);
  await settle();
  assert.equal(timesLeft(), 0);
  await endFlight();
  assert.equal(timesLeft(), 1);
  assert.deepEqual(flights, ['end up 1', 'hide']);
  assert.deepEqual(played, ['idle']);
});

test('a pet without an end action leaves at once', () => {
  const { behavior, timesLeft } = createPet();
  behavior.live();
  behavior.leave(false);
  assert.equal(timesLeft(), 1);
});

test('a pet that only shows how it leaves comes back', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { behavior, played, flights, timesLeft, endFlight } = createPet([], [fly], [up]);
  behavior.live();
  behavior.preview('end', up);
  await settle();
  await endFlight();
  assert.deepEqual(flights, ['end up 1', 'hide', 'hide']);
  t.mock.timers.tick(600);
  await settle();
  assert.deepEqual(flights.slice(3), ['start fly 2', 'hide']);
  await endFlight();
  assert.deepEqual(flights.slice(5), ['show', 'end']);
  assert.deepEqual(played, ['idle', 'idle']);
  assert.equal(timesLeft(), 0);
});

const wave: FlightAction = { name: 'wave', contact: null, inPlace: true, direction: 'top' };

test('a pet arrives at its place without a flight', async () => {
  const { behavior, played, flights, endAction } = createPet([], [wave]);
  behavior.arrive();
  assert.equal(behavior.isOutOfReach, false);
  await endAction();
  assert.deepEqual(played, ['wave', 'idle']);
  assert.deepEqual(flights, []);
});

test('a pet leaves its place when the action has ended, and cannot be touched until then', async () => {
  const { behavior, played, flights, timesLeft, endAction } = createPet([], [], [wave]);
  behavior.live();
  behavior.leave(false);
  await settle();
  assert.equal(behavior.isOutOfReach, true);
  assert.equal(timesLeft(), 0);
  await endAction();
  assert.equal(timesLeft(), 1);
  // Its last picture stays until the window goes.
  assert.deepEqual(played, ['idle', 'wave']);
  assert.deepEqual(flights, []);
});

test('a pet that only shows how it leaves its place is out of sight for a moment', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { behavior, played, flights, timesLeft, endAction } = createPet([], [], [wave]);
  behavior.live();
  behavior.perform('wave');
  await endAction();
  assert.deepEqual(flights, ['hide']);
  assert.equal(behavior.isOutOfReach, true);
  t.mock.timers.tick(600);
  await settle();
  assert.deepEqual(flights.slice(1), ['show', 'end']);
  assert.equal(behavior.isOutOfReach, false);
  assert.deepEqual(played, ['idle', 'wave', 'idle']);
  assert.equal(timesLeft(), 0);
});

test('a pet that is picked up while it shows how it leaves stays', async () => {
  const { behavior, played, flights, endAction } = createPet([], [], [wave]);
  behavior.live();
  behavior.perform('wave');
  behavior.hold();
  await endAction();
  assert.deepEqual(played, ['idle', 'wave', 'idle']);
  assert.deepEqual(flights, []);
});

test('a pet can finish its action before it leaves', async () => {
  const { behavior, played, interrupted, timesLeft, endAction } = createPet([], [], [wave]);
  behavior.live();
  behavior.perform('hop');
  behavior.performNext('look');
  behavior.leave(true);
  await settle();
  assert.deepEqual(played, ['idle', 'hop']);
  assert.equal(behavior.isOutOfReach, false);
  await endAction();
  // What waited is left out.
  assert.deepEqual(played, ['idle', 'hop', 'wave']);
  assert.deepEqual(interrupted, ['idle']);
  assert.equal(behavior.isOutOfReach, true);
  await endAction();
  assert.equal(timesLeft(), 1);
});

test('a pet that rests or is held also leaves when its action has ended', async () => {
  const { behavior, played, timesLeft, endAction } = createPet([], [], [wave]);
  behavior.live();
  behavior.hold();
  behavior.leave(true);
  await endAction();
  assert.deepEqual(played, ['idle', 'idle']);
  behavior.release();
  await endAction();
  assert.deepEqual(played, ['idle', 'idle', 'wave']);
  await endAction();
  assert.equal(timesLeft(), 1);
});

test('a pet that is dragged leaves after it was let go', async () => {
  const { behavior, played, endAction } = createPet([], [], [wave]);
  behavior.live();
  behavior.leave(true);
  behavior.drag();
  await endAction();
  behavior.release();
  await settle();
  assert.deepEqual(played, ['idle', 'drag', 'drag', 'wave']);
});

test('new weights count from the next choice on, without an interruption', async () => {
  const { behavior, actions, played, interrupted, endAction } = createPet(['wave', 'jump']);
  behavior.setActions({ ...actions, weights: [['wave', 0]] });
  behavior.live();
  for (let count = 0; count < 20; count++) behavior.click(false);
  assert.deepEqual(new Set(played), new Set(['idle', 'jump']));
  interrupted.length = 0;

  // Nothing is left for a click, but the pet still rests.
  behavior.setActions({ ...actions, weights: [['wave', 0], ['jump', 0], ['idle', 0]] });
  assert.deepEqual(interrupted, []);
  await endAction();
  behavior.click(false);
  assert.equal(played.at(-1), 'idle');
});

test('a request for an action that gets another name is kept', async () => {
  const { behavior, actions, played, interrupted, endAction } = createPet(['wave']);
  behavior.live();
  behavior.performNext('wave');
  behavior.setActions({ ...actions, click: ['greet'] }, { from: 'wave', to: 'greet' });
  assert.deepEqual(interrupted, []);
  await endAction();
  assert.deepEqual(played, ['idle', 'greet']);
});

test('any action can be tried out, then the pet goes on', async () => {
  const { behavior, played, interrupted, endAction } = createPet();
  behavior.live();
  behavior.tryOut('hang', false);
  await endAction();
  assert.deepEqual(played, ['idle', 'hang', 'idle']);
  assert.deepEqual(interrupted, ['idle']);
});

test('a walk that is tried out moves the pet, or plays in place without room', async (t) => {
  const { behavior, bridge, played, endAction } = createPet();
  let room = 0;
  const moves: number[] = [];
  Object.assign(bridge, {
    startWalk: async () => ({ left: 0, right: room }),
    moveWalk: (offset: number) => moves.push(offset),
  });
  let step = (): void => {};
  Object.assign(globalThis, { requestAnimationFrame: (next: () => void) => (step = next) });
  t.after(() => Reflect.deleteProperty(globalThis, 'requestAnimationFrame'));

  behavior.tryOut('stroll', true);
  await settle();
  assert.deepEqual(played, ['stroll']);
  await endAction();
  assert.deepEqual(played, ['stroll', 'idle']);

  room = 100;
  behavior.tryOut('stroll', true);
  await settle();
  step();
  assert.equal(played.at(-1), 'stroll');
  assert.equal(moves.length, 1);
  // It repeats until the pet has arrived.
  await endAction();
  assert.deepEqual(played.slice(-2), ['stroll', 'stroll']);
  behavior.live();
});

test('pausing interrupts nothing, and a requested action ends the pause', () => {
  const { behavior, played, interrupted, isPaused } = createPet();
  behavior.live();
  behavior.togglePause();
  assert.equal(isPaused(), true);
  behavior.togglePause();
  assert.equal(isPaused(), false);
  assert.deepEqual(interrupted, []);
  for (const request of [
    () => behavior.perform('hop'),
    () => behavior.performNext('hop'),
    () => behavior.tryOut('hop', false),
    () => behavior.leave(true),
  ]) {
    behavior.togglePause();
    assert.equal(behavior.isPaused, true);
    request();
    assert.equal(behavior.isPaused, false);
    assert.equal(isPaused(), false);
  }
  assert.equal(played[0], 'idle');
});

test('a flight cannot be paused', async () => {
  const land = { name: 'land', contact: 0, inPlace: false } as FlightAction;
  const { behavior, isPaused } = createPet([], [land]);
  behavior.arrive();
  await settle();
  behavior.togglePause();
  assert.equal(isPaused(), false);
});
