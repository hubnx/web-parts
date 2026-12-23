// `navigator.geolocation` as the web has it, answered by the iPhone itself. Inside an app WebKit's own asks the person a
// second time, in the name of "localhost". Any code that asks the web for the position works unchanged.

type Place = Pick<GeolocationPosition, 'timestamp'> & {coords: Omit<GeolocationCoordinates, 'toJSON'>};

/** The phone's side, apple/Position.swift. */
export interface PhonePosition {
  /** Asks the person the first time, and says their answer from then on. */
  ask(): Promise<{allowed: boolean}>;
  start(): Promise<void>;
  stop(): Promise<void>;
  addListener(event: 'place', heard: (place: Place) => void): unknown;
  addListener(event: 'lost', heard: (why: {denied: boolean}) => void): unknown;
}

/** The phone first says where it last was. Anything read longer ago than this is no answer to "where am I". */
const OldMs = 10_000;
/** The longest wait a timer can be set for. */
const LongestMs = 2 ** 31 - 1;

const [Denied, Unknown, Late] = [1, 2, 3];
const failure = (code: number): GeolocationPositionError => ({
  code,
  message: {[Denied!]: 'The person said no', [Unknown!]: 'The phone does not know', [Late!]: 'It took too long'}[code]!,
  PERMISSION_DENIED: 1,
  POSITION_UNAVAILABLE: 2,
  TIMEOUT: 3,
});

type Listener = {
  found: PositionCallback;
  failed?: PositionErrorCallback | null | undefined;
  options?: PositionOptions | undefined;
  /** Asked for one place, and gone with its first answer. */
  once: boolean;
  late?: ReturnType<typeof setTimeout>;
};

/**
 * Does it now, and again whenever the web view brings this page back as it was, which an iPhone does after a swipe back:
 * Capacitor forgets who listens to the phone as a page goes.
 */
export function nowAndOnReturn<T>(does: () => T): T {
  addEventListener('pageshow', ({persisted}) => void (persisted && does()));
  return does();
}

export function positionBy(phone: PhonePosition): Geolocation {
  /** Those the person allowed, by the number the page knows them by. The phone reads while there is one. */
  const listeners = new Map<number, Listener>();
  /** Those whose question the person hasn't answered. */
  const asking = new Set<number>();
  let count = 0;
  let latest: Place | null = null;

  const age = (place: Place) => Date.now() - place.timestamp;
  const rest = () => void phone.stop().catch(() => {});

  function clearWatch(id: number): void {
    asking.delete(id);
    clearTimeout(listeners.get(id)?.late);
    if (!listeners.delete(id) || listeners.size) return;
    latest = null;
    rest();
  }

  /** Gives one listener a place, or the reason there is none. What goes wrong in the page's own code stops nobody else. */
  function tell(id: number, answer: Place | number): void {
    const listener = listeners.get(id);
    if (!listener) return;
    clearTimeout(listener.late);
    if (listener.once || answer === Denied) clearWatch(id);
    try {
      if (typeof answer === 'number') listener.failed?.(failure(answer));
      else listener.found(answer as GeolocationPosition);
    } catch (error) {
      reportError(error);
    }
  }

  /** Asks, then listens. The time the person takes over the question is nobody's delay. */
  function listen(listener: Listener): number {
    const id = ++count;
    const {maximumAge = 0, timeout = Infinity} = listener.options ?? {};
    asking.add(id);
    const answered = (allowed: boolean) => {
      if (!asking.delete(id)) return;
      listeners.set(id, listener);
      if (!allowed) return tell(id, Denied!);
      if (latest && age(latest) <= maximumAge) tell(id, latest);
      else if (timeout <= LongestMs) listener.late = setTimeout(() => tell(id, Late!), timeout);
      if (listeners.has(id)) phone.start().catch(() => tell(id, Unknown!));
    };
    phone.ask().then(({allowed}) => answered(allowed), () => answered(false));
    return id;
  }

  const lost = (why: number) => {
    for (const id of [...listeners.keys()]) tell(id, why);
  };
  nowAndOnReturn(() => {
    phone.addListener('place', place => {
      latest = place;
      for (const [id, {options}] of [...listeners]) if (age(place) <= Math.max(options?.maximumAge ?? 0, OldMs)) tell(id, place);
    });
    phone.addListener('lost', ({denied}) => lost(denied ? Denied! : Unknown!));
    // The page before may have left the phone reading, or ended what this one had asked for.
    if (listeners.size) phone.start().catch(() => lost(Unknown!));
    else rest();
  });

  return {
    clearWatch,
    watchPosition: (found, failed, options) => listen({found, failed, options, once: false}),
    getCurrentPosition: (found, failed, options) => void listen({found, failed, options, once: true}),
  };
}
