import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import type { PetBridge } from '../src/shared/pet-bridge.ts';
import type { StartAction } from '../src/shared/character.ts';
import { Behavior } from '../src/renderer/behavior.ts';
import type { Player, PlayOptions } from '../src/renderer/player.ts';

/** A pet whose animations only end when the test says so. */
function createPet(click: string[] = [], start: StartAction[] = []) {
  const played: string[] = [];
  const interrupted: string[] = [];
  let end = (): void => {};
  const heights: number[] = [];
  const player = {
    time: 0,
    duration: 4,
    play: (action: string, signal: AbortSignal, options?: PlayOptions) =>
      new Promise<void>((resolve, reject) => {
        played.push(action);
        options?.onStart?.();
        let hasEnded = false;
        end = () => {
          hasEnded = true;
          resolve();
        };
        signal.addEventListener('abort', () => {
          if (!hasEnded) interrupted.push(action);
          reject(signal.reason);
        });
      }),
  };
  const bridge = {
    startFlight: async () => 1000,
    moveFlight: (height: number) => heights.push(height),
  };
  const actions = { rest: ['idle'], random: [], walk: [], drag: 'drag', click, start, other: [] };
  const behavior = new Behavior(
    actions,
    player as unknown as Player,
    bridge as unknown as PetBridge,
  );
  const endAction = async (): Promise<void> => {
    end();
    await settle();
  };
  return { behavior, player, played, interrupted, heights, endAction };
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

/** Lets the test decide when the display shows the next frame. */
function controlFrames(t: TestContext): () => void {
  let next = (): void => {};
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback) => {
    next = () => callback(0);
    return 0;
  };
  t.after(() => {
    globalThis.requestAnimationFrame = original;
  });
  return () => next();
}

test('a pet arrives from above and lands with its video', async (t) => {
  const nextFrame = controlFrames(t);
  const { behavior, player, played, heights, endAction } = createPet([], [{ name: 'fly', landing: 2 }]);
  behavior.arrive();
  assert.equal(behavior.isFlying, true);
  await settle();
  assert.deepEqual(played, ['fly']);
  assert.deepEqual(heights, [1000, 1000]);
  player.time = 1;
  nextFrame();
  assert.equal(heights.at(-1), 250);
  player.time = 2.01;
  nextFrame();
  assert.equal(heights.at(-1), 0);
  // The rest of the video plays on the ground.
  assert.equal(behavior.isFlying, false);
  assert.deepEqual(played, ['fly']);
  await endAction();
  assert.deepEqual(played, ['fly', 'idle']);
  assert.equal(heights.length, 4);
});

test('an interrupted flight ends on the ground before the next one starts', async (t) => {
  const nextFrame = controlFrames(t);
  const { behavior, heights, endAction } = createPet([], [{ name: 'fly', landing: null }]);
  behavior.arrive();
  await settle();
  behavior.perform('fly');
  assert.equal(heights.at(-1), 0);
  assert.equal(behavior.isFlying, true);
  await settle();
  assert.deepEqual(heights, [1000, 1000, 0, 1000, 1000]);
  // The video ended too early, such as one that cannot be played.
  await endAction();
  nextFrame();
  assert.equal(heights.at(-1), 0);
  assert.equal(behavior.isFlying, false);
});

test('a flight can be shown with a landing time that is not saved', async (t) => {
  const nextFrame = controlFrames(t);
  const { behavior, player, played, heights, endAction } = createPet([], [{ name: 'fly', landing: 2 }]);
  behavior.live();
  behavior.preview({ name: 'fly', landing: 1 });
  await settle();
  player.time = 1;
  nextFrame();
  assert.equal(heights.at(-1), 0);
  await endAction();
  assert.deepEqual(played, ['idle', 'fly', 'idle']);
});

test('a pet without a start action begins to rest at once', async () => {
  const { behavior, played, heights } = createPet();
  behavior.arrive();
  await settle();
  assert.deepEqual(played, ['idle']);
  assert.deepEqual(heights, []);
});

test('a pet that is held does not fly', async () => {
  const { behavior, played, heights, endAction } = createPet([], [{ name: 'fly', landing: 2 }]);
  behavior.live();
  behavior.hold();
  behavior.performNext('fly');
  await endAction();
  assert.deepEqual(played, ['idle', 'fly']);
  assert.deepEqual(heights, []);
});
