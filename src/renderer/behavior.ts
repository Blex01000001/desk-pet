import type { CharacterActions, StartAction } from '../shared/character.ts';
import { landingTime } from '../shared/landing.ts';
import type { PetBridge } from '../shared/pet-bridge.ts';
import { between, pick, pickWalk, pickWeighted } from './choices.ts';
import type { Player, PlayOptions } from './player.ts';

const MIN_REST_MS = 6000;
const MAX_REST_MS = 14_000;
const WALK_CHANCE = 0.35;
const WALK_SPEED_PER_SECOND = 70;
const RETRY_DELAY_MS = 1000;

/** Decides what the pet does: rest, now and then act or walk, or be dragged. */
export class Behavior {
  readonly #actions: CharacterActions;
  readonly #player: Player;
  readonly #bridge: PetBridge;
  readonly #broken = new Set<string>();
  #current = new AbortController();
  #lastAction: string | undefined;
  /** Waits for the current action or walk to end. */
  #next: string | null = null;
  #isHeld = false;
  #isFlying = false;
  /** Stops the window, but not the animation, of the current walk. */
  #stopWalking = (): void => {};

  constructor(actions: CharacterActions, player: Player, bridge: PetBridge) {
    this.#actions = actions;
    this.#player = player;
    this.#bridge = bridge;
  }

  /** Whether the pet is in the air, where it cannot be touched. */
  get isFlying(): boolean {
    return this.#isFlying;
  }

  /** Comes to the desktop with one of the actions for that, if the character has any. */
  arrive(): void {
    const action = pick(this.#usable(this.#actions.start.map(({ name }) => name)), Math.random);
    if (action === undefined) this.live();
    else this.perform(action);
  }

  /** Starts living on its own. */
  live(): void {
    this.#switchTo((signal) => this.#liveOn(signal));
  }

  /** Plays one action now, then goes on living. */
  perform(action: string): void {
    this.#next = null;
    this.#switchTo(async (signal) => {
      await this.#playRequested(action, signal);
      return this.#liveOn(signal);
    });
  }

  /** Shows a flight now, also of an action that has another use, then goes on living. */
  preview(flight: StartAction): void {
    this.#next = null;
    this.#switchTo(async (signal) => {
      await this.#land(flight, signal);
      return this.#liveOn(signal);
    });
  }

  /** Plays one action when the current one has ended. Only the latest request counts. */
  performNext(action: string): void {
    this.#next = action;
  }

  /**
   * Plays one of the actions for clicks, if the character has any: now, or when
   * the current action has ended.
   */
  click(finishFirst: boolean): void {
    const action = pick(this.#usable(this.#actions.click), Math.random);
    if (action === undefined) return;
    if (finishFirst) this.performNext(action);
    else this.perform(action);
  }

  /** Repeats the drag action, or what was playing if the character has none. */
  drag(): void {
    const { drag, rest } = this.#actions;
    this.#isHeld = false;
    this.#switchTo(async (signal) => {
      while (true) {
        const [action] = this.#usable([drag, this.#lastAction, ...rest]);
        await this.#play(action, signal);
      }
    });
  }

  /** Goes on with the current action while the pet is dragged, without walking away. */
  hold(): void {
    this.#isHeld = true;
    this.#stopWalking();
  }

  /** Ends a drag or a hold. */
  release(): void {
    if (this.#isHeld) this.#isHeld = false;
    else this.live();
  }

  async #liveOn(signal: AbortSignal): Promise<never> {
    while (true) {
      const next = this.#next;
      if (next !== null) {
        this.#next = null;
        await this.#playRequested(next, signal);
        continue;
      }
      await this.#rest(signal);
      if (this.#next !== null) continue;
      const walked = Math.random() < WALK_CHANCE && (await this.#walk(signal));
      if (!walked) await this.#act(signal);
    }
  }

  #switchTo(activity: (signal: AbortSignal) => Promise<never>): void {
    this.#current.abort();
    const current = new AbortController();
    this.#current = current;
    activity(current.signal).catch((error: unknown) => {
      if (!current.signal.aborted) console.error('The pet stopped:', error);
    });
  }

  /** Rests for a while, or until a requested action waits. */
  async #rest(signal: AbortSignal): Promise<void> {
    const until = performance.now() + between(MIN_REST_MS, MAX_REST_MS, Math.random);
    do {
      await this.#play(pick(this.#usable(this.#actions.rest), Math.random), signal);
    } while (performance.now() < until && this.#next === null);
  }

  async #act(signal: AbortSignal): Promise<void> {
    const groups = this.#actions.random
      .map(({ weight, actions }) => ({ weight, actions: this.#usable(actions) }))
      .filter((group) => group.actions.length > 0);
    const action = pickWeighted(groups, Math.random);
    if (action !== undefined) await this.#play(action, signal);
  }

  async #playRequested(action: string, signal: AbortSignal): Promise<void> {
    const start = this.#actions.start.find(({ name }) => name === action);
    // A pet that is held stays in the hand.
    if (start === undefined || this.#isHeld) await this.#play(action, signal);
    else await this.#land(start, signal);
  }

  /** Comes down from above the display to where the window is now. */
  async #land({ name, landing }: StartAction, signal: AbortSignal): Promise<void> {
    let hasLanded = false;
    const land = (): void => {
      if (hasLanded) return;
      hasLanded = true;
      this.#isFlying = false;
      this.#bridge.moveFlight(0);
    };
    this.#isFlying = true;
    // Lands before the next activity starts, which may be a flight as well.
    signal.addEventListener('abort', land, { once: true });
    try {
      const height = await this.#bridge.startFlight();
      signal.throwIfAborted();
      this.#bridge.moveFlight(height);
      // Follows the time of the video, so that the feet meet the ground even when it stalls.
      const step = (): void => {
        if (hasLanded) return;
        const { time, duration } = this.#player;
        const left = 1 - time / landingTime(landing, duration);
        if (left <= 0) {
          land();
          return;
        }
        // Slows down towards the ground.
        this.#bridge.moveFlight(height * left ** 2);
        requestAnimationFrame(step);
      };
      await this.#play(name, signal, { onStart: step });
    } finally {
      signal.removeEventListener('abort', land);
      land();
    }
  }

  /** Returns false when the pet cannot walk now. */
  async #walk(signal: AbortSignal): Promise<boolean> {
    const action = pick(this.#usable(this.#actions.walk), Math.random);
    if (action === undefined || this.#isHeld) return false;
    const distance = pickWalk(await this.#bridge.startWalk(), Math.random);
    signal.throwIfAborted();
    // The pet may have been grabbed while the room was measured.
    if (distance === null || this.#isHeld) return false;

    // Ends the animation at the end of the way, or the walk if the video fails.
    const arrived = new AbortController();
    const walking = AbortSignal.any([signal, arrived.signal]);
    const moving = new AbortController();
    this.#stopWalking = () => moving.abort();
    this.#moveWindow(distance, AbortSignal.any([walking, moving.signal]), () => arrived.abort());
    // Walking videos face right.
    const options = { mirrored: distance < 0 };
    try {
      while (!walking.aborted && !moving.signal.aborted && !this.#broken.has(action)) {
        await this.#play(action, walking, options);
      }
    } catch (error) {
      if (signal.aborted || !arrived.signal.aborted) throw error;
    } finally {
      arrived.abort();
    }
    return true;
  }

  // Moves once per display frame, which looks smoother than a timer.
  #moveWindow(distance: number, signal: AbortSignal, onArrival: () => void): void {
    const startedAt = performance.now();
    const step = (): void => {
      if (signal.aborted) return;
      const walked = ((performance.now() - startedAt) / 1000) * WALK_SPEED_PER_SECOND;
      const progress = Math.min(walked, Math.abs(distance));
      this.#bridge.moveWalk(Math.sign(distance) * progress);
      if (progress === Math.abs(distance)) onArrival();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /**
   * Plays an action once. One that fails is left out until nothing playable is
   * left, and then everything is tried again.
   */
  async #play(
    action: string | undefined,
    signal: AbortSignal,
    options?: PlayOptions,
  ): Promise<void> {
    if (action === undefined) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      signal.throwIfAborted();
      this.#broken.clear();
      return;
    }
    this.#lastAction = action;
    try {
      await this.#player.play(action, signal, options);
    } catch (error) {
      if (signal.aborted) throw error;
      console.error(error);
      this.#broken.add(action);
    }
  }

  #usable(names: readonly (string | null | undefined)[]): string[] {
    return names.filter(
      (name) => name !== null && name !== undefined && !this.#broken.has(name),
    ) as string[];
  }
}
