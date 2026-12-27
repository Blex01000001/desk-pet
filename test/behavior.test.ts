import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import type { PetBridge } from '../src/shared/pet-bridge.ts';
import { Behavior } from '../src/renderer/behavior.ts';
import type { Player } from '../src/renderer/player.ts';

/** A pet whose animations only end when the test says so. */
function createPet(click: string[] = []) {
  const played: string[] = [];
  const interrupted: string[] = [];
  let end = (): void => {};
  const player = {
    play: (action: string, signal: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        played.push(action);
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
  } as unknown as Player;
  const actions = { rest: ['idle'], random: [], walk: [], drag: 'drag', click, other: [] };
  const behavior = new Behavior(actions, player, {} as PetBridge);
  const endAction = async (): Promise<void> => {
    end();
    await settle();
  };
  return { behavior, played, interrupted, endAction };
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
