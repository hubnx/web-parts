// The page's `navigator.geolocation`, with a made-up phone behind it.

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {positionBy, type PhonePosition} from './position.ts';

const Now = Date.parse('2026-12-22T12:00:00Z');
const place = (latitude: number, ageMs = 0) => ({timestamp: Now - ageMs, coords: {latitude, longitude: 1, accuracy: 12, altitude: null, altitudeAccuracy: null, heading: null, speed: null}});

/** A phone that answers the question when told to, and says what it is told to say. */
function madeUpPhone() {
  const hear: Record<string, (said: any) => void> = {};
  const done: string[] = [];
  const answers: ((allowed: boolean) => void)[] = [];
  const phone: PhonePosition = {
    ask: () => new Promise(answer => answers.push(allowed => answer({allowed}))),
    start: async () => void done.push('start'),
    stop: async () => void done.push('stop'),
    addListener: (event: string, heard: (said: any) => void) => (hear[event] = heard),
  };
  const answer = async (allowed: boolean) => {
    answers.splice(0).forEach(say => say(allowed));
    await vi.advanceTimersByTimeAsync(0);
  };
  let shown = (_: {persisted: boolean}) => {};
  vi.stubGlobal('addEventListener', (event: string, does: typeof shown) => event === 'pageshow' && (shown = does));
  /** The page comes back. Where the web view kept it as it was, Capacitor dropped what it listened to as it went. */
  const comesBack = (persisted: boolean) => {
    if (persisted) for (const event of Object.keys(hear)) delete hear[event];
    shown({persisted});
  };
  const geolocation = positionBy(phone);
  // It told a phone left reading by the page before to rest.
  expect(done.splice(0)).toEqual(['stop']);
  return {geolocation, answer, done, comesBack, place: (said: object) => hear['place']!(said), lost: (denied: boolean) => hear['lost']!({denied})};
}

const complaints = vi.fn();
beforeEach(() => (vi.useFakeTimers({now: Now}), vi.stubGlobal('reportError', complaints)));
afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals(), complaints.mockClear()));

const latitudes = (found: ReturnType<typeof vi.fn>) => found.mock.calls.map(([{coords}]) => coords.latitude);
const codes = (failed: ReturnType<typeof vi.fn>) => failed.mock.calls.map(([{code}]) => code);

describe('watching the position', () => {
  it('says each new place until it is told to stop, and then the phone reads no more', async () => {
    const {geolocation, answer, place: at, done} = madeUpPhone();
    const [found, other] = [vi.fn(), vi.fn()];
    const watch = geolocation.watchPosition(found);
    const second = geolocation.watchPosition(other);
    await answer(true);
    at(place(47));
    at(place(48));
    geolocation.clearWatch(watch);
    expect(done).not.toContain('stop');
    at(place(49));
    geolocation.clearWatch(second);
    expect(latitudes(found)).toEqual([47, 48]);
    expect(latitudes(other)).toEqual([47, 48, 49]);
    expect(done.at(-1)).toBe('stop');
  });

  it('goes on when the web view brings the page back as it was', async () => {
    const {geolocation, answer, place: at, done, comesBack} = madeUpPhone();
    const found = vi.fn();
    geolocation.watchPosition(found);
    await answer(true);
    at(place(47));
    done.splice(0);
    comesBack(false);
    expect(done).toEqual([]);
    comesBack(true);
    expect(done).toEqual(['start']);
    at(place(48));
    expect(latitudes(found)).toEqual([47, 48]);
  });

  it('leaves out where the phone was a while ago, unless the page takes that', async () => {
    const {geolocation, answer, place: at} = madeUpPhone();
    const [found, patient] = [vi.fn(), vi.fn()];
    geolocation.watchPosition(found);
    geolocation.watchPosition(patient, null, {maximumAge: 60_000});
    await answer(true);
    at(place(47, 30_000));
    expect(found).not.toHaveBeenCalled();
    expect(latitudes(patient)).toEqual([47]);
  });

  it('goes on after the phone lost its place, and ends with a permission taken back', async () => {
    const {geolocation, answer, place: at, lost, done} = madeUpPhone();
    const [found, failed] = [vi.fn(), vi.fn()];
    geolocation.watchPosition(found, failed);
    await answer(true);
    lost(false);
    at(place(47));
    lost(true);
    expect(done.at(-1)).toBe('stop');
    at(place(48));
    expect(codes(failed)).toEqual([2, 1]);
    expect(latitudes(found)).toEqual([47]);
  });

  it('gives a second listener the place already read only if the page takes one that old, and no place before the person’s answer', async () => {
    const {geolocation, answer, place: at, done} = madeUpPhone();
    geolocation.watchPosition(vi.fn());
    await answer(true);
    at(place(47));
    await vi.advanceTimersByTimeAsync(5000);
    const [fresh, patient] = [vi.fn(), vi.fn()];
    geolocation.watchPosition(fresh);
    geolocation.watchPosition(patient, null, {maximumAge: 5000});
    at(place(48, -5000));
    expect(patient).not.toHaveBeenCalled();
    await answer(true);
    expect([latitudes(fresh), latitudes(patient)]).toEqual([[48], [48]]);
    // Asked anew, the phone says where it is even while it stands still.
    expect(done).toEqual(['start', 'start', 'start']);
  });

  it('says it once when the first place takes too long, and goes on', async () => {
    const {geolocation, answer, place: at} = madeUpPhone();
    const [found, failed] = [vi.fn(), vi.fn()];
    geolocation.watchPosition(found, failed, {timeout: 100});
    geolocation.watchPosition(vi.fn(), failed, {timeout: Infinity});
    await answer(true);
    await vi.advanceTimersByTimeAsync(5000);
    at(place(47, -5000));
    expect(codes(failed)).toEqual([3]);
    expect(latitudes(found)).toEqual([47]);
  });

  it('reaches every listener, though the code of one fails or another is told to stop', async () => {
    const {geolocation, answer, place: at} = madeUpPhone();
    const [once, stopped, failed] = [vi.fn(), vi.fn(), vi.fn()];
    geolocation.watchPosition(() => {
      geolocation.clearWatch(second);
      throw new Error('the page’s own');
    });
    const second = geolocation.watchPosition(stopped);
    geolocation.getCurrentPosition(once);
    geolocation.getCurrentPosition(() => {
      throw new Error('another');
    }, failed);
    await answer(true);
    at(place(47));
    expect(latitudes(once)).toEqual([47]);
    expect(stopped).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
    expect(complaints).toHaveBeenCalledTimes(2);
  });

  it('never starts for a page that gave up while the question stood', async () => {
    const {geolocation, answer, done} = madeUpPhone();
    geolocation.clearWatch(geolocation.watchPosition(vi.fn()));
    await answer(true);
    expect(done).not.toContain('start');
  });
});

describe('asking once', () => {
  it('gives one place and lets the phone rest', async () => {
    const {geolocation, answer, place: at, done} = madeUpPhone();
    const [found, failed] = [vi.fn(), vi.fn()];
    geolocation.getCurrentPosition(found, failed, {timeout: 6000});
    await answer(true);
    at(place(47));
    at(place(48));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(latitudes(found)).toEqual([47]);
    expect(failed).not.toHaveBeenCalled();
    expect(done).toEqual(['start', 'stop']);
  });

  it('counts the time from the person’s answer, not from the question', async () => {
    const {geolocation, answer, done} = madeUpPhone();
    const failed = vi.fn();
    geolocation.getCurrentPosition(vi.fn(), failed, {timeout: 6000});
    await vi.advanceTimersByTimeAsync(60_000);
    expect(failed).not.toHaveBeenCalled();
    await answer(true);
    await vi.advanceTimersByTimeAsync(6000);
    expect(codes(failed)).toEqual([3]);
    expect(done.at(-1)).toBe('stop');
  });

  it('says a refusal as the web does', async () => {
    const {geolocation, answer, done} = madeUpPhone();
    const failed = vi.fn();
    geolocation.getCurrentPosition(vi.fn(), failed);
    await answer(false);
    expect(failed.mock.calls[0]![0]).toMatchObject({code: 1, PERMISSION_DENIED: 1});
    expect(done).not.toContain('start');
  });
});
