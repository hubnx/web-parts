// The module an app's pages import, in a browser and in the app.

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

const asked = vi.hoisted(() => [] as [string, unknown][]);
let answer: object | Promise<object> = {};
vi.mock('@capacitor/core', () => ({
  Capacitor: {isPluginAvailable: (name: string) => name === 'Position'},
  registerPlugin: (name: string) => new Proxy({}, {get: (_, method) => async (options: unknown) => (asked.push([`${name}.${String(method)}`, options]), answer)}),
}));

/** Loads the module afresh in a page with that mark. */
async function onPage(mark: string | undefined, navigator: object = {}) {
  vi.resetModules();
  vi.stubGlobal('document', {documentElement: {dataset: {phone: mark}}});
  vi.stubGlobal('navigator', navigator);
  return import('./phone.ts');
}

beforeEach(() => void asked.splice(0));
afterEach(() => vi.unstubAllGlobals());

const what = {title: 'A place', text: '10T ET 50112 72731', url: 'https://globe.hubnx.com/#pin=1,2'};

describe('sharing', () => {
  it('opens the web’s own sheet, and takes a closed one for an answer, or one that is open already', async () => {
    const sheet = vi.fn(async () => {});
    const {phone, share} = await onPage(undefined, {share: sheet, canShare: () => true});
    expect(phone).toBeNull();
    expect(await share(what)).toBe(true);
    expect(sheet).toHaveBeenCalledWith(what);
    for (const name of ['AbortError', 'InvalidStateError']) {
      sheet.mockRejectedValueOnce(Object.assign(new Error('closed'), {name}));
      expect(await share(what)).toBe(true);
    }
    sheet.mockRejectedValueOnce(Object.assign(new Error('no touch'), {name: 'NotAllowedError'}));
    await expect(share(what)).rejects.toThrow('no touch');
  });

  it('says so where there is none', async () => {
    expect(await (await onPage(undefined)).share(what)).toBe(false);
  });

  it('is the phone’s own on Android', async () => {
    const {phone, share} = await onPage('android');
    expect(phone).toBe('android');
    expect(await share(what)).toBe(true);
    expect(asked).toContainEqual(['Sharing.share', what]);
  });

  it('never sends an address that opens only in the app', async () => {
    const {share} = await onPage('ios', {share: vi.fn()});
    await expect(share({url: 'capacitor://localhost/#pin=1,2'})).rejects.toThrow('site');
    await expect(share({url: 'https://LOCALHOST/#pin=1,2'})).rejects.toThrow('site');
  });

  it('takes the site’s address however it is written', async () => {
    expect(await (await onPage(undefined)).share({url: 'HTTPS://globe.hubnx.com/'})).toBe(false);
  });
});

describe('a request the phone sends', () => {
  const post = {method: 'POST', headers: {'content-type': 'application/json'}, body: '{"a":1}'};

  const base64 = (words: string) => Buffer.from(words).toString('base64');

  it('goes by the iPhone, and its answer reads like any other', async () => {
    const {phoneFetch} = await onPage('ios');
    answer = {status: 200, headers: {'content-type': 'application/json'}, body: base64('"café"')};
    const response = await phoneFetch('https://www.hubnx.com/api/feedback', post);
    expect(asked).toContainEqual(['Request.send', {url: 'https://www.hubnx.com/api/feedback', method: 'POST', headers: {'content-type': 'application/json'}, body: base64('{"a":1}')}]);
    expect([response.ok, response.headers.get('content-type'), await response.json()]).toEqual([true, 'application/json', 'café']);
    answer = {status: 204, headers: {}, body: ''};
    expect((await phoneFetch('https://www.hubnx.com/api/feedback', {method: 'POST', body: 'hello'})).status).toBe(204);
    expect(asked.at(-1)).toEqual(['Request.send', expect.objectContaining({headers: {'content-type': 'text/plain;charset=UTF-8'}, body: base64('hello')})]);
  });

  it('stops when the page says so, before it is sent and after, and refuses to send cookies', async () => {
    const {phoneFetch} = await onPage('ios');
    await expect(phoneFetch('https://www.hubnx.com/', {signal: AbortSignal.abort()})).rejects.toThrow(/abort/i);
    expect(asked.filter(([name]) => name === 'Request.send')).toEqual([]);
    answer = new Promise(() => {});
    const stop = new AbortController();
    const waiting = phoneFetch('https://www.hubnx.com/', {signal: stop.signal});
    await vi.waitFor(() => expect(asked.at(-1)![0]).toBe('Request.send'));
    stop.abort();
    await expect(waiting).rejects.toThrow(/abort/i);
    answer = {};
    await expect(phoneFetch('https://www.hubnx.com/', {credentials: 'include'})).rejects.toThrow('no cookies');
  });

  it('is the page’s own anywhere else', async () => {
    const fetched = vi.fn(async () => new Response('ok'));
    vi.stubGlobal('fetch', fetched);
    await (await onPage(undefined)).phoneFetch('https://www.hubnx.com/api/feedback', post);
    await (await onPage('android')).phoneFetch('https://www.hubnx.com/api/feedback', post);
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(asked.filter(([name]) => name === 'Request.send')).toEqual([]);
  });
});

it('the app’s page asks the phone for its position', async () => {
  const navigator = {geolocation: 'the web’s own'};
  await onPage('ios', navigator);
  await vi.waitFor(() => expect(navigator.geolocation).toHaveProperty('watchPosition'));
});
