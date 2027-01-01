import type { CharacterActions, FlightAction, FlightUse } from '../shared/character.ts';
import type { PetBridge, RenamedAction } from '../shared/pet-bridge.ts';
import { DEFAULT_WEIGHT } from '../shared/weight.ts';
import { between, pick, pickWalk, pickWeighted } from './choices.ts';
import type { Player, PlayOptions } from './player.ts';

const MIN_REST_MS = 6000;
const MAX_REST_MS = 14_000;
const WALK_CHANCE = 0.35;
const WALK_SPEED_PER_SECOND = 70;
const RETRY_DELAY_MS = 1000;
/** How long the pet is out of sight when it only shows how it leaves. */
const AWAY_MS = 600;

/** Decides what the pet does: rest, now and then act or walk, or be dragged. */
export class Behavior {
  #actions: CharacterActions;
  #weights: ReadonlyMap<string, number>;
  readonly #player: Player;
  readonly #bridge: PetBridge;
  readonly #broken = new Set<string>();
  #current = new AbortController();
  #lastAction: string | undefined;
  /** Waits for the current action or walk to end. */
  #next: string | null = null;
  /** Leaves with this one when the current action has ended. */
  #farewell: FlightAction | null = null;
  #isHeld = false;
  /** Whether the pet itself is hidden, because it flies or has just left. */
  #isAway = false;
  /** Whether the pet leaves for good. */
  #isLeaving = false;
  #isPaused = false;
  /** Stops the window, but not the animation, of the current walk. */
  #stopWalking = (): void => {};

  constructor(actions: CharacterActions, player: Player, bridge: PetBridge) {
    this.#actions = actions;
    this.#weights = new Map(actions.weights);
    this.#player = player;
    this.#bridge = bridge;
  }

  /** Uses other actions or weights from the next choice on. The current action goes on. */
  setActions(actions: CharacterActions, renamed: RenamedAction | null = null): void {
    this.#actions = actions;
    this.#weights = new Map(actions.weights);
    if (renamed === null) return;
    const { from, to } = renamed;
    // What waits for the current action is known by its name.
    if (this.#next === from) this.#next = to;
    if (this.#farewell?.name === from) this.#farewell = { ...this.#farewell, name: to };
    this.#broken.delete(to);
  }

  /** Whether the pet is flying, out of sight or about to leave for good. */
  get isOutOfReach(): boolean {
    return this.#isAway || this.#isLeaving;
  }

  /** Whether the pet stands still in the middle of what it is doing. */
  get isPaused(): boolean {
    return this.#isPaused;
  }

  /** Stands still, or goes on where it stopped. A flight cannot be paused. */
  togglePause(): void {
    if (!this.isOutOfReach) this.#setPaused(!this.#isPaused);
  }

  #setPaused(paused: boolean): void {
    this.#isPaused = paused;
    this.#player.setPaused(paused);
  }

  /** Comes to the desktop with one of the actions for that, if the character has any. */
  arrive(): void {
    const action = this.#pickFlight(this.#actions.start);
    if (action === undefined) this.live();
    else this.perform(action.name);
  }

  /**
   * Leaves the desktop, with one of the actions for that if the character has any:
   * now, or when the current action has ended.
   */
  leave(finishFirst: boolean): void {
    this.#setPaused(false);
    const action = this.#pickFlight(this.#actions.end);
    if (action === undefined) {
      this.#bridge.reportLeft();
      return;
    }
    if (finishFirst) this.#farewell = action;
    else this.#switchTo((signal) => this.#leaveWith(action, signal));
  }

  /** Starts living on its own. */
  live(): void {
    this.#switchTo((signal) => this.#liveOn(signal));
  }

  /** Plays one action now, then goes on living. */
  perform(action: string): void {
    this.#setPaused(false);
    this.#next = null;
    this.#switchTo(async (signal) => {
      await this.#playRequested(action, signal);
      return this.#liveOn(signal);
    });
  }

  /** Arrives or leaves now, also with an action that has another use, then goes on living. */
  preview(use: FlightUse, flight: FlightAction): void {
    this.#setPaused(false);
    this.#next = null;
    this.#switchTo(async (signal) => {
      if (use === 'start') await this.#pass(use, flight, signal);
      else await this.#leaveAndComeBack(flight, signal);
      return this.#liveOn(signal);
    });
  }

  /**
   * Shows any other action once, also with a use it does not have yet, then goes
   * on living. A walk stays in place when the pet cannot walk now.
   */
  tryOut(action: string, walks: boolean): void {
    this.#setPaused(false);
    this.#next = null;
    this.#switchTo(async (signal) => {
      const walked = walks && (await this.#walk(signal, action));
      if (!walked) await this.#play(action, signal);
      return this.#liveOn(signal);
    });
  }

  /** Plays one action when the current one has ended. Only the latest request counts. */
  performNext(action: string): void {
    this.#setPaused(false);
    this.#next = action;
  }

  /**
   * Plays one of the actions for clicks, if the character has any: now, or when
   * the current action has ended.
   */
  click(finishFirst: boolean): void {
    const action = this.#pick(this.#actions.click);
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

  async #leaveWith(action: FlightAction, signal: AbortSignal): Promise<never> {
    this.#isLeaving = true;
    await this.#pass('end', action, signal);
    this.#bridge.reportLeft();
    // Stays away until the window closes.
    return new Promise<never>(() => {});
  }

  /** Whether the pet should do something else than rest or walk on. */
  get #isWanted(): boolean {
    // A pet that is held leaves when it is let go.
    return this.#next !== null || (this.#farewell !== null && !this.#isHeld);
  }

  async #liveOn(signal: AbortSignal): Promise<never> {
    while (true) {
      if (this.#farewell !== null && !this.#isHeld) return this.#leaveWith(this.#farewell, signal);
      const next = this.#next;
      if (next !== null) {
        this.#next = null;
        await this.#playRequested(next, signal);
        continue;
      }
      await this.#rest(signal);
      if (this.#isWanted) continue;
      const walked = Math.random() < WALK_CHANCE && (await this.#walk(signal));
      if (!walked) await this.#act(signal);
    }
  }

  #switchTo(activity: (signal: AbortSignal) => Promise<never>): void {
    this.#current.abort();
    // Before the next activity starts, which may be a flight as well.
    this.#endFlight();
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
      const { rest } = this.#actions;
      // The pet has to show something, even when no action should be picked.
      const action = this.#pick(rest) ?? pick(this.#usable(rest), Math.random);
      await this.#play(action, signal);
    } while (performance.now() < until && !this.#isWanted);
  }

  async #act(signal: AbortSignal): Promise<void> {
    const actions = this.#actions.random.filter(({ name }) => !this.#broken.has(name));
    const action = pickWeighted(actions, Math.random);
    if (action !== undefined) await this.#play(action, signal);
  }

  async #playRequested(action: string, signal: AbortSignal): Promise<void> {
    const isWanted = ({ name }: FlightAction): boolean => name === action;
    const start = this.#actions.start.find(isWanted);
    const end = this.#actions.end.find(isWanted);
    // A pet that is held stays in the hand.
    if (this.#isHeld || (start === undefined && end === undefined)) {
      await this.#play(action, signal);
    } else if (start !== undefined) {
      await this.#pass('start', start, signal);
    } else {
      await this.#leaveAndComeBack(end!, signal);
    }
  }

  async #leaveAndComeBack(end: FlightAction, signal: AbortSignal): Promise<void> {
    await this.#pass('end', end, signal);
    // It may have been picked up while it played at its place.
    if (this.#isHeld) return;
    this.#isAway = true;
    this.#player.setVisible(false);
    await new Promise((resolve) => setTimeout(resolve, AWAY_MS));
    signal.throwIfAborted();
    const start = this.#pickFlight(this.#actions.start);
    if (start !== undefined) await this.#pass('start', start, signal);
  }

  /** Arrives or leaves in the way that is set for the action. */
  async #pass(use: FlightUse, flight: FlightAction, signal: AbortSignal): Promise<void> {
    if (flight.inPlace) await this.#play(flight.name, signal);
    else await this.#fly(use, flight, signal);
  }

  /**
   * Comes down from above the display, or goes up and stays away. Afterwards the
   * flight still shows its last frame, until the pet plays something else.
   */
  async #fly(use: FlightUse, flight: FlightAction, signal: AbortSignal): Promise<void> {
    this.#isAway = true;
    await this.#bridge.startFlight(use, flight);
    signal.throwIfAborted();
    this.#player.setVisible(false);
    await this.#bridge.finishFlight();
    signal.throwIfAborted();
  }

  /** Shows the pet itself again, if it is away. */
  #endFlight(): void {
    if (!this.#isAway) return;
    this.#isAway = false;
    this.#player.setVisible(true);
    this.#bridge.endFlight();
  }

  #pickFlight(flights: readonly FlightAction[]): FlightAction | undefined {
    const action = this.#pick(flights.map(({ name }) => name));
    return flights.find(({ name }) => name === action);
  }

  /** Returns false when the pet cannot walk now. */
  async #walk(
    signal: AbortSignal,
    action = this.#pick(this.#actions.walk),
  ): Promise<boolean> {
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
      // A pet that has to leave does not walk all the way first.
      while (
        !walking.aborted &&
        !moving.signal.aborted &&
        !this.#broken.has(action) &&
        this.#farewell === null
      ) {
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
    let before = performance.now();
    let walked = 0;
    const step = (): void => {
      if (signal.aborted) return;
      const now = performance.now();
      if (!this.#isPaused) walked += ((now - before) / 1000) * WALK_SPEED_PER_SECOND;
      before = now;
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
      // The flight goes once there is a frame to take its place.
      await this.#player.play(action, signal, { ...options, onStart: () => this.#endFlight() });
    } catch (error) {
      if (signal.aborted) throw error;
      console.error(error);
      this.#broken.add(action);
    }
  }

  /** Picks one of the actions for the same use, by weight. */
  #pick(names: readonly string[]): string | undefined {
    const actions = this.#usable(names).map((name) => ({
      name,
      weight: this.#weights.get(name) ?? DEFAULT_WEIGHT,
    }));
    return pickWeighted(actions, Math.random);
  }

  #usable(names: readonly (string | null | undefined)[]): string[] {
    return names.filter(
      (name) => name !== null && name !== undefined && !this.#broken.has(name),
    ) as string[];
  }
}
