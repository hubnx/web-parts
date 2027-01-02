// What the check hears and sees, without a simulator: a check that quietly hears nothing would pass every app.

import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {clockContrast, isBlank} from './blank.ts';
import {faultsIn, pictureName, said, withListener, type Said} from './check.ts';
import {newestSystem} from './simulator.ts';

/** A picture as a simulator writes it: white, with the phone's clock at its top, and `words` dark pixels in its middle. */
function picture({bits = 32, words = 0, size: [width, height] = [101, 200]}: {bits?: number; words?: number; size?: [number, number]}): Buffer {
  const pixel = bits / 8;
  const row = Math.ceil((width * pixel) / 4) * 4;
  const bytes = Buffer.alloc(54 + row * height, 0xff);
  bytes.write('BM', 0, 'latin1');
  bytes.writeUInt32LE(54, 10);
  bytes.writeInt32LE(width, 18);
  bytes.writeInt32LE(-height, 22);
  bytes.writeUInt16LE(bits, 28);
  bytes.fill(0, 54, 54 + row * 10);
  for (let at = 0; at < words; at++) bytes.fill(0, 54 + row * (100 + 2 * (at % 20)) + 2 * pixel * Math.floor(at / 20), 54 + row * (100 + 2 * (at % 20)) + 2 * pixel * Math.floor(at / 20) + pixel);
  return bytes;
}

describe('a blank picture', () => {
  it.each([24, 32])('is one colour, whatever the clock above it says (%i bits)', bits => {
    expect(isBlank(picture({bits}))).toBe(true);
    expect(isBlank(picture({bits, words: 40}))).toBe(false);
  });

  it('is no photograph, however many colours that has', () => {
    const photograph = picture({size: [1000, 1000]});
    for (let at = 54; at < photograph.length; at += 4) photograph.writeUIntLE((at * 7919) % 2 ** 24, at, 3);
    expect(isBlank(photograph)).toBe(false);
  });

  it('is never guessed from a file of another kind', () => {
    expect(() => isBlank(Buffer.alloc(100))).toThrow('no BMP');
  });
});

describe('the phone’s own clock', () => {
  /** A picture 300 × 400, `page` grey, with a clock of another grey in its top left corner and a black camera beside it. */
  function clockOn(page: number, clock: number, fromTop = true): Buffer {
    const bytes = Buffer.alloc(54 + 300 * 400 * 4, page);
    bytes.write('BM', 0, 'latin1');
    bytes.writeUInt32LE(54, 10);
    bytes.writeInt32LE(300, 18);
    bytes.writeInt32LE(fromTop ? -400 : 400, 22);
    bytes.writeUInt16LE(32, 28);
    const row = (y: number) => 54 + (fromTop ? y : 399 - y) * 300 * 4;
    for (let y = 0; y < 40; y++) bytes.fill(clock, row(y) + 20 * 4, row(y) + 50 * 4).fill(0, row(y) + 120 * 4, row(y) + 180 * 4);
    return bytes;
  }

  it.each([true, false])('is read by its contrast with what is behind it, and not by the camera’s (rows from the top: %s)', fromTop => {
    expect(clockContrast(clockOn(255, 0, fromTop), 0.1)).toBeCloseTo(21);
    expect(clockContrast(clockOn(0, 255, fromTop), 0.1)).toBeCloseTo(21);
    expect(clockContrast(clockOn(24, 0, fromTop), 0.1)).toBeLessThan(1.3);
    expect(clockContrast(clockOn(250, 255, fromTop), 0.1)).toBeLessThan(1.3);
  });

  it('is not a line or a speck of the page beside it', () => {
    const picture = clockOn(24, 0);
    picture.fill(255, 54 + (10 * 300 + 60) * 4, 54 + (10 * 300 + 70) * 4);
    expect(clockContrast(picture, 0.1)).toBeLessThan(1.3);
  });
});

describe('the listener’s words', () => {
  it('are found in what the app prints, and nothing else is', () => {
    expect(said('⚡️  [log] - PHONE-CHECK {"kind":"blocked","words":"https://a.example/x.png"}')).toEqual({kind: 'blocked', words: 'https://a.example/x.png'});
    expect(said('⚡️  Loading app at capacitor://localhost...')).toBeNull();
    expect(said('⚡️  [log] - PHONE-CHECK {"kind":"blo')).toMatchObject({kind: 'script'});
  });

  it('become faults, each once, and "settled" is none', () => {
    const blocked = {kind: 'blocked', words: 'https://a.example/x.png'};
    expect(faultsIn([blocked, {kind: 'settled', words: ''}, blocked])).toEqual(['a request was blocked: https://a.example/x.png']);
  });
});

it('a picture’s file stays in its folder, whatever a step is called', () => {
  expect(pictureName('iPhone SE', 'moved-on', 'light')).toBe('iphone-se-moved-on-light');
  expect(pictureName('iPad', '../../elsewhere', 'dark')).toBe('ipad-elsewhere-dark');
});

/** A request the older way, which ends as its test says. */
class OldRequest extends EventTarget {
  status = 0;
  open(_method: string, _address: string) {}
  end(event: string, status = 0) {
    this.dispatchEvent(new Event('loadstart'));
    this.status = status;
    this.dispatchEvent(new Event(event));
  }
}

/** The listener in a made-up page: what it says, and the page's own ways to go wrong. */
function madeUpPage(answers: Record<string, number | Error | Promise<number>> = {}) {
  const lines: Said[] = [];
  const passedOn: string[] = [];
  const hear: Record<string, (event: object) => unknown> = {};
  let clock = 0;
  const window: Record<string, any> = {
    Capacitor: {toNative: (plugin: string, method: string, _: unknown, back: unknown) => (passedOn.push(`${plugin}.${method}`), back)},
    fetch: async (address: string) => {
      const answer = (await answers[address]) ?? 200;
      if (answer instanceof Error) throw answer;
      return {status: answer};
    },
    webkit: {messageHandlers: {
      press: {postMessage: () => window.phonePress()},
      phoneCheck: {postMessage: (line: string) => lines.push(said(line)!)},
    }},
  };
  class Element {}
  class XMLHttpRequest extends OldRequest {}
  const navigator = {geolocation: {getCurrentPosition: () => passedOn.push('position')}};
  let turn = () => {};
  const theme = {matches: false, addEventListener: (_: string, heard: () => void) => (turn = heard)};
  runInNewContext(readFileSync(new URL('./in-page.js', import.meta.url), 'utf8'), {
    window, navigator, Element, Request: class {}, XMLHttpRequest, innerWidth: 320, innerHeight: 568,
    addEventListener: (name: string, handler: (event: object) => unknown) => (hear[name] = handler),
    performance: {now: () => (clock += 1000)},
    PerformanceObserver: class { observe() {} },
    setTimeout: (done: () => void) => done(),
    matchMedia: () => theme,
  });
  /** The Mac has its two pictures: the theme went dark for the second, and is light again. */
  const pictured = async (themes = ['dark', 'light']) => {
    for (const look of themes) await new Promise<void>(done => setTimeout(() => ((theme.matches = look === 'dark'), turn(), setTimeout(done)), 5));
  };
  return {lines, passedOn, hear, window, navigator, Element, XMLHttpRequest, pictured};
}

describe('the listener in a page', () => {
  it('names a picture that didn’t come, and leaves out what stands behind the "?"', () => {
    const {lines, hear, Element} = madeUpPage();
    hear.error!({target: Object.assign(new Element(), {src: 'https://a.example/x.png?token=secret'})});
    expect(lines).toEqual([{kind: 'blocked', words: 'https://a.example/x.png'}]);
  });

  it('names a request that was refused or never left, not a missing file or one the page gave up', async () => {
    const [refused, missing, stopped, given] = ['https://a.example/refused?token=secret', 'https://a.example/missing', 'https://a.example/stopped', 'https://a.example/given-up'];
    const {lines, window} = madeUpPage({[refused]: 403, [missing]: 404, [stopped]: new TypeError('Load failed'), [given]: Object.assign(new Error('no'), {name: 'AbortError'})});
    await Promise.allSettled([refused, missing, stopped, given].map(address => window.fetch(address)));
    expect(lines.map(({kind, words}) => `${kind} ${words}`)).toEqual(['blocked https://a.example/refused (answered 403)', 'blocked https://a.example/stopped (Load failed)']);
  });

  it('names one the phone sent for the page, when it was refused or never left', () => {
    const {lines, window} = madeUpPage();
    const heard = vi.fn();
    const sent = (url: string) => window.Capacitor.toNative('Request', 'send', {url}, {resolve: heard, reject: heard});
    sent('https://a.example/refused?token=secret').resolve({status: 403});
    sent('https://a.example/found').resolve({status: 200});
    sent('https://a.example/stopped').reject(new Error('No signal'));
    expect(lines.map(({words}) => words)).toEqual(['https://a.example/refused (answered 403)', 'https://a.example/stopped (No signal)']);
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it('names one asked for the older way, but none the page gave up', () => {
    const {lines, XMLHttpRequest} = madeUpPage();
    const ask = (address: string) => {
      const request = new XMLHttpRequest();
      request.open('GET', address);
      return request;
    };
    ask('https://a.example/refused?token=secret').end('load', 403);
    ask('https://a.example/found').end('load', 200);
    ask('https://a.example/stopped').end('error');
    ask('https://a.example/given-up').end('abort');
    // The same one again, for another address: only that is named.
    const again = ask('https://a.example/first');
    again.end('load', 200);
    again.open('GET', 'https://a.example/second');
    again.end('error');
    expect(lines.map(({words}) => words)).toEqual(['https://a.example/refused (answered 403)', 'https://a.example/stopped (no answer came)', 'https://a.example/second (no answer came)']);
  });

  it('is not done before a slow answer has come', async () => {
    let answer = (_status: number) => {};
    const {lines, window, hear, pictured} = madeUpPage({'https://a.example/slow': new Promise<number>(done => (answer = done))});
    const asked = window.fetch('https://a.example/slow');
    hear.load!({});
    await Promise.resolve();
    expect(lines).toEqual([]);
    answer(403);
    await asked;
    await pictured();
    expect(lines.map(({kind}) => kind)).toEqual(['blocked', 'settled', 'done']);
  });

  it('names a script that failed', () => {
    const {lines, hear, window} = madeUpPage();
    hear.error!({target: window, message: 'Boom', filename: 'capacitor://localhost/main.js', lineno: 3});
    hear.unhandledrejection!({reason: new Error('Lost data?token=secret#a or ?token=secret on the way, why?')});
    expect(lines).toEqual([{kind: 'script', words: 'Boom (capacitor://localhost/main.js, line 3)'}, {kind: 'script', words: 'Lost data or  on the way, why?'}]);
  });

  it('names a permission asked for before a touch, not after one, and passes the question on', () => {
    const {lines, passedOn, hear, window, navigator} = madeUpPage();
    navigator.geolocation.getCurrentPosition();
    window.Capacitor.toNative('Geolocation', 'watchPosition');
    window.Capacitor.toNative('Position', 'ask');
    window.Capacitor.toNative('App', 'getInfo');
    hear.pointerdown!({});
    window.Capacitor.toNative('Geolocation', 'watchPosition');
    expect(lines.map(({kind, words}) => `${kind} ${words}`)).toEqual(['permission location', 'permission Geolocation.watchPosition', 'permission Position.ask']);
    expect(passedOn).toEqual(['position', 'Geolocation.watchPosition', 'Position.ask', 'App.getInfo', 'Geolocation.watchPosition']);
  });

  it('says when the page is done', async () => {
    const {lines, hear, navigator, pictured} = madeUpPage();
    hear.load!({});
    await pictured();
    expect(lines).toEqual([{kind: 'settled', words: '320 × 568'}, {kind: 'done', words: ''}]);
    // Nothing has been pressed yet: it hears a question all the same.
    navigator.geolocation.getCurrentPosition();
    expect(lines.at(-1)).toEqual({kind: 'permission', words: 'location'});
  });

  it('takes the app’s own steps one at a time, and goes on past one that failed', async () => {
    const {lines, hear, window, pictured} = madeUpPage();
    const taken: string[] = [];
    window.phoneSteps = {
      cut: async () => taken.push('cut'),
      paste: async () => Promise.reject(new Error('nothing to paste')),
    };
    hear.load!({});
    expect(taken).toEqual([]);
    // The page opened in the dark: its light picture is no word to go on.
    await pictured(['light', 'dark']);
    expect(lines.slice(1)).toEqual([]);
    await pictured(['light']);
    expect(lines.slice(1)).toEqual([{kind: 'step', words: 'cut'}]);
    await pictured();
    expect(lines.slice(2)).toEqual([{kind: 'script', words: 'paste: nothing to paste'}, {kind: 'step', words: 'paste'}]);
    await pictured();
    expect(lines.at(-1)).toEqual({kind: 'done', words: ''});
  });
});

describe('the copy a simulator opens', () => {
  const web = mkdtempSync(join(tmpdir(), 'phone-check-'));
  afterAll(() => rmSync(web, {recursive: true, force: true}));

  it('has the listener before everything else in its first page, and the app’s own steps if it has any', () => {
    const page = '<!doctype html><html><head><script src="/main.js"></script></head></html>';
    const [first, steps] = [join(web, 'index.html'), join(web, 'steps.js')];
    writeFileSync(first, page);
    withListener(web, steps);
    expect(readFileSync(first, 'utf8')).toContain('<head><script src="/phone-check.js"></script><script src="/main.js">');
    expect(readFileSync(join(web, 'phone-check.js'), 'utf8')).toContain('PHONE-CHECK');

    writeFileSync(first, page);
    writeFileSync(steps, 'window.phoneSteps = {};');
    withListener(web, steps);
    expect(readFileSync(first, 'utf8')).toContain('<script src="/phone-check.js"></script><script src="/phone.check.js"></script><script src="/main.js">');
    expect(readFileSync(join(web, 'phone.check.js'), 'utf8')).toContain('phoneSteps');
  });
});

it.skipIf(!existsSync('/Applications/Xcode.app'))('finds the simulators, whichever tools this Mac has chosen', () => {
  vi.stubEnv('DEVELOPER_DIR', undefined);
  expect(newestSystem().id).toContain('.iOS-');
  vi.unstubAllEnvs();
});
