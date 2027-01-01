// The module an app's pages import, in a browser and in the app.

import {afterEach, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';

const asked = vi.hoisted(() => [] as [string, unknown][]);
/** What the phone answers; nothing at all, when its side says only that it is done. */
let answer: object | undefined | Promise<object> | ((what: string, options: unknown) => unknown) = {};
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isPluginAvailable: (name: string) => name === 'Position',
    getPlatform: () => document.documentElement.dataset.phone,
    convertFileSrc: (url: string) => url.replace('file://', 'capacitor://localhost/_capacitor_file_'),
  },
  registerPlugin: (name: string) => new Proxy({}, {
    get: (_, method) => async (options: unknown, heard = options) => {
      asked.push([`${name}.${String(method)}`, heard]);
      return typeof answer === 'function' ? answer(`${name}.${String(method)}`, heard) : answer;
    },
  }),
}));

// Every page has it, and Node hasn't. No stub, since the app's half may load after a short test has ended.
Object.assign(globalThis, {addEventListener: () => {}});

/** Loads the module afresh in a page with that mark. */
async function onPage(mark: string | undefined, navigator: object = {}) {
  vi.resetModules();
  vi.stubGlobal('document', {documentElement: {dataset: {phone: mark}}});
  vi.stubGlobal('navigator', navigator);
  return import('./phone.ts');
}

beforeEach(() => {
  asked.splice(0);
  answer = {};
});
afterEach(() => vi.unstubAllGlobals());

/** What Android's web view answers for a file over 2.5 MB when the phone is nearly full: its bytes, but no blob of them. */
const withoutRoom = (bytes: Uint8Array<ArrayBuffer>) => Object.assign(new Response(bytes), {
  blob: async () => {
    throw new TypeError('Failed to fetch');
  },
});

/** What the page asked of the phone's side of sharing, in order. */
const ofSharing = () => asked.filter(([name]) => name.startsWith('Sharing.'));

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
    expect(ofSharing()).toEqual([['Sharing.share', {...what, ids: [], type: 'text/plain'}]]);
  });

  it.each(['android', 'ios'])('hands the phone each file in pieces, and says what kind they are (%s)', async mark => {
    const {share} = await onPage(mark, {share: vi.fn()});
    answer = {id: 'one'};
    const long = new File([new Uint8Array(786_433).fill(7)], 'long.png', {type: 'image/png'});
    await share({files: [long]});
    expect(ofSharing()).toEqual([
      ['Sharing.begin', {name: 'long.png'}],
      ['Sharing.add', {id: 'one', bytes: 'BwcH'.repeat(262_144)}],
      ['Sharing.add', {id: 'one', bytes: 'Bw=='}],
      ['Sharing.share', {ids: ['one'], type: 'image/png'}],
    ]);
    asked.splice(0);
    await share({text: 'Two', files: [new File([], ''), new File(['a'], 'a.txt', {type: 'text/plain'})]});
    expect(ofSharing()).toEqual([
      ['Sharing.begin', {name: 'file'}],
      ['Sharing.add', {id: 'one', bytes: ''}],
      ['Sharing.begin', {name: 'a.txt'}],
      ['Sharing.add', {id: 'one', bytes: 'YQ=='}],
      ['Sharing.share', {text: 'Two', ids: ['one', 'one'], type: '*/*'}],
    ]);
  });

  it('gives the phone a name it can use, and the kind without what a recorder adds to it', async () => {
    const {save} = await onPage('ios');
    answer = {id: 'one', saved: true};
    const names = {'/': 'file', '.': 'file', '..': 'file', 'a/..': 'file', 'photos/a.mp4': 'a.mp4', 'C:\\photos\\a.mp4': 'a.mp4', '...': '...', '.a': '.a'};
    for (const [name, its] of Object.entries(names)) {
      asked.splice(0);
      await save(new File(['a'], name, {type: 'video/mp4 ;codecs=avc1'}));
      expect(ofSharing().filter(([what]) => what !== 'Sharing.add')).toEqual([['Sharing.begin', {name: its}], ['Sharing.save', {id: 'one', type: 'video/mp4'}]]);
    }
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

describe('saving a file', () => {
  const file = new File(['a'], 'a.pdf', {type: 'application/pdf'});

  it('downloads it in a browser', async () => {
    const {save} = await onPage(undefined);
    const link = {href: '', download: '', click: vi.fn()};
    Object.assign(document, {createElement: () => link});
    expect(await save(file)).toBe(true);
    expect(link).toMatchObject({download: 'a.pdf', href: expect.stringMatching(/^blob:/)});
    expect(link.click).toHaveBeenCalledOnce();
  });

  it.each(['android', 'ios'])('gives it to the phone, which says whether it was saved (%s)', async mark => {
    const {save} = await onPage(mark);
    for (const saved of [true, false]) {
      answer = {id: 'one', saved};
      expect(await save(file)).toBe(saved);
    }
    expect(ofSharing()[2]).toEqual(['Sharing.save', {id: 'one', type: 'application/pdf'}]);
  });
});

describe('a file opened from another app', () => {
  const heardBy = async (mark: string, navigator?: object) => {
    const {onOpened} = await onPage(mark, navigator);
    const files: Promise<File>[] = [];
    await onOpened(file => files.push(file));
    const [, listen] = asked.findLast(([name]) => name === 'Opening.addListener')!;
    return {files, open: listen as unknown as (file: object) => void};
  };
  const opened = {url: 'file:///Inbox/a%20form.pdf', name: 'a form.pdf', type: 'application/pdf', size: 8};
  const copiesGone = () => asked.filter(([name]) => name === 'Opening.done').map(([, options]) => options);

  it.each(['android', 'ios'])('reaches the page whole, and the phone’s copy of it goes (%s)', async mark => {
    // An iPhone app's films and sounds come without a status.
    const fetched = vi.fn(async () => mark === 'ios' ? Object.defineProperties(new Response('the form'), {status: {value: 0}, ok: {value: false}}) : new Response('the form'));
    vi.stubGlobal('fetch', fetched);
    const {files, open} = await heardBy(mark);
    open(opened);
    const file = await files[0]!;
    expect([file.name, file.type, await file.text()]).toEqual(['a form.pdf', 'application/pdf', 'the form']);
    expect(fetched).toHaveBeenCalledWith('capacitor://localhost/_capacitor_file_/Inbox/a%20form.pdf');
    expect(copiesGone()).toEqual([{url: opened.url}]);
  });

  it('tells the page when the phone can’t read it, and leaves no copy then either', async () => {
    const fetched = vi.fn(async () => new Response('', {status: 404}));
    vi.stubGlobal('fetch', fetched);
    const {files, open} = await heardBy('android');
    open(opened);
    await expect(files[0]).rejects.toThrow('could not read a form.pdf');
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(copiesGone()).toEqual([{url: opened.url}]);
  });

  it('reaches the page on a nearly full phone too', async () => {
    const form = new Uint8Array(3_000_000).fill(9);
    vi.stubGlobal('fetch', async () => withoutRoom(form));
    const {files, open} = await heardBy('android');
    open({...opened, size: form.length});
    const file = await files[0]!;
    expect([file.name, file.type, file.size]).toEqual(['a form.pdf', 'application/pdf', form.length]);
    expect(copiesGone()).toEqual([{url: opened.url}]);

    // Too big for that memory as well: it fails, instead of handing out a file whose bytes nobody can read.
    const bytesOf = vi.spyOn(Blob.prototype, 'arrayBuffer').mockRejectedValue(new Error('NotReadableError'));
    onTestFinished(() => bytesOf.mockRestore());
    open({...opened, size: form.length});
    await expect(files[1]).rejects.toThrow('NotReadableError');
    expect(copiesGone()).toHaveLength(2);
  });

  it.each([[undefined, 81, 2], [undefined, 82, 1], [2, 41, 1], [8, 163, 2], [8, 164, 1]])('is not read into the memory of a nearly full phone that couldn’t hold it (%s GB, %i MB)', async (deviceMemory, megabytes, reads) => {
    const fetched = vi.fn(async () => withoutRoom(new Uint8Array(8)));
    vi.stubGlobal('fetch', fetched);
    const {files, open} = await heardBy('android', {deviceMemory});
    open({...opened, size: megabytes * 2 ** 20});
    await expect(files[0]).rejects.toThrow('could not read a form.pdf');
    expect(fetched).toHaveBeenCalledTimes(reads);
    expect(copiesGone()).toEqual([{url: opened.url}]);
  });

  it('is whole or an error, and may be empty', async () => {
    const {files, open} = await heardBy('ios');
    // What Capacitor answers on an iPhone for a file it can't read, or one named like its own cordova.js.
    vi.stubGlobal('fetch', async () => new Response(''));
    open(opened);
    await expect(files[0]).rejects.toThrow('could not read a form.pdf whole');
    vi.stubGlobal('fetch', async () => new Response('the for'));
    open(opened);
    await expect(files[1]).rejects.toThrow('could not read a form.pdf whole');
    vi.stubGlobal('fetch', async () => new Response(''));
    open({...opened, size: 0});
    expect((await files[2]!).size).toBe(0);
    expect(copiesGone()).toHaveLength(3);
  });

  it('is still heard on a page somebody swiped back to', async () => {
    const shown: ((event: {persisted: boolean}) => void)[] = [];
    vi.stubGlobal('addEventListener', (_: string, does: (typeof shown)[number]) => shown.push(does));
    await heardBy('ios');
    const listening = () => asked.filter(([name]) => name === 'Opening.addListener').length;
    expect(listening()).toBe(1);
    shown.forEach(does => does({persisted: true}));
    expect(listening()).toBe(2);
  });

  it('never comes in a browser', async () => {
    await (await onPage(undefined)).onOpened(() => {});
    expect(asked).toEqual([]);
  });
});

describe('notices', () => {
  it('are the iPhone app’s alone', async () => {
    for (const mark of [undefined, 'android']) expect((await onPage(mark)).notices).toBeNull();
  });

  it('say whether they may come, and where a server sends them', async () => {
    const {notices} = await onPage('ios');
    answer = {state: 'off'};
    expect(await notices!.state()).toBe('off');
    answer = {address: '0a1b'};
    expect(await notices!.address()).toBe('0a1b');
    answer = undefined;
    expect(await notices!.address()).toBeNull();
  });

  it('come down when whoever they were for signs out', async () => {
    await (await onPage('ios')).notices!.clear();
    expect(asked.map(([name]) => name).filter(name => name.startsWith('Notices.'))).toEqual(['Notices.clear']);
  });

  it('are turned off by the phone itself', async () => {
    await (await onPage('ios')).notices!.off();
    expect(asked.map(([name]) => name).filter(name => name.startsWith('Notices.'))).toEqual(['Notices.off']);
  });
});

// Position listens as soon as the page opens, before any of the page's own calls.
const pageCalls = () => asked.filter(([name]) => !name.startsWith('Position.'));

describe('the person’s age group', () => {
  it('is unknown in a browser', async () => {
    expect(await (await onPage(undefined)).ageGroup()).toBeNull();
    expect(asked).toEqual([]);
  });

  it.each(['ios', 'android'])('only reads the phone’s answer, including a no (%s)', async mark => {
    const {ageGroup} = await onPage(mark);
    for (const group of ['under-13', '13-15', '16-17', '18+']) {
      answer = {group};
      expect(await ageGroup()).toBe(group);
    }
    answer = undefined;
    expect(await ageGroup()).toBeNull();
    expect(pageCalls()).toEqual(Array(5).fill(['Age.group', undefined]));
    answer = () => { throw new Error('no service'); };
    expect(await ageGroup()).toBeNull();
  });

  it.each(['ios', 'android'])('gives the page a kept answer without waiting for the timer (%s)', async mark => {
    const {ageGroup} = await onPage(mark);
    await vi.dynamicImportSettled();
    vi.useFakeTimers();
    onTestFinished(() => { vi.useRealTimers(); });
    answer = {group: 'under-13'};
    const received = vi.fn();
    void ageGroup().then(received);
    await vi.advanceTimersByTimeAsync(0);
    expect(received).toHaveBeenCalledExactlyOnceWith('under-13');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits up to five seconds, and can read an answer that came later', async () => {
    const {ageGroup} = await onPage('android');
    await vi.dynamicImportSettled();
    vi.useFakeTimers();
    onTestFinished(() => { vi.useRealTimers(); });
    let reply!: (result: object) => void;
    answer = new Promise(done => { reply = done; });
    const received = vi.fn();
    void ageGroup().then(received);
    await vi.advanceTimersByTimeAsync(4999);
    expect(pageCalls()).toEqual([['Age.group', undefined]]);
    expect(received).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(received).toHaveBeenCalledExactlyOnceWith(null);
    reply({group: '16-17'});
    expect(await ageGroup()).toBe('16-17');
    expect(received).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('signing in', () => {
  const ways = ['/api/sign-in?back=/me/', '/api/signed-in'] as const;
  /** A page at that address, which writes down where it goes. */
  const pageAt = (address: string) => {
    const {protocol, host, pathname, search, href} = new URL(address);
    const place = {protocol, host, pathname, search, href, assign: vi.fn(), reload: vi.fn()};
    vi.stubGlobal('location', place);
    return place;
  };

  it('waits for the iPhone’s answer and opens nothing for a child under 13', async () => {
    const place = pageAt('capacitor://localhost/');
    const {signIn} = await onPage('ios');
    let reply!: (result: object) => void;
    const pending = new Promise(done => { reply = done; });
    answer = name => name === 'Age.group' ? pending : {page: 'https://example.hubnx.com/me/'};
    const result = signIn(...ways);
    await vi.dynamicImportSettled();
    expect(pageCalls()).toEqual([['Age.group', undefined]]);
    reply({group: 'under-13'});
    await expect(result).rejects.toMatchObject({code: 'UNDER_13'});
    expect(pageCalls()).toHaveLength(1);
    expect(place.assign).not.toHaveBeenCalled();
  });

  it('goes out and back by the phone’s own browser when the age group is unknown, then opens the page the site names', async () => {
    const place = pageAt('capacitor://localhost/');
    const {signIn} = await onPage('ios');
    answer = name => name === 'SignIn.open' ? {page: 'https://example.hubnx.com/me/?new#today'} : undefined;
    expect(await signIn(...ways)).toBe(true);
    expect(pageCalls().map(([name]) => name)).toEqual(['Age.group', 'SignIn.open']);
    expect(asked).toContainEqual(['SignIn.open', {start: 'capacitor://localhost/api/sign-in?back=/me/', end: 'capacitor://localhost/api/signed-in'}]);
    expect(place.assign).toHaveBeenCalledExactlyOnceWith('capacitor://localhost/me/?new#today');
    expect(place.reload).not.toHaveBeenCalled();
  });

  it('opens the page in the app, whatever its path looks like', async () => {
    const place = pageAt('capacitor://localhost/');
    const {signIn} = await onPage('ios');
    answer = {page: 'https://example.hubnx.com//elsewhere.example/me/'};
    expect(await signIn(...ways)).toBe(true);
    expect(place.assign).toHaveBeenCalledExactlyOnceWith('capacitor://localhost//elsewhere.example/me/');
  });

  it('loads the page again when it is the one they are on', async () => {
    const place = pageAt('capacitor://localhost/me/?new');
    const {signIn} = await onPage('ios');
    answer = {page: 'https://example.hubnx.com/me/?new#today'};
    expect(await signIn(...ways)).toBe(true);
    expect(place.reload).toHaveBeenCalledOnce();
  });

  it('stays where it is when they closed the browser', async () => {
    const place = pageAt('capacitor://localhost/');
    const {signIn} = await onPage('ios');
    answer = undefined;
    expect(await signIn(...ways)).toBe(false);
    expect(place.assign).not.toHaveBeenCalled();
  });

  it('is the site’s own way in a browser, and says so where there is none', async () => {
    const place = pageAt('https://example.hubnx.com/');
    expect(await (await onPage(undefined)).signIn(...ways)).toBe(true);
    expect(place.assign).toHaveBeenCalledExactlyOnceWith(ways[0]);
    await expect((await onPage('android')).signIn(...ways)).rejects.toThrow('Android');
  });
});

describe('a request the phone sends', () => {
  const post = {method: 'POST', headers: {'content-type': 'application/json'}, body: '{"a":1}'};

  const base64 = (words: string) => Buffer.from(words).toString('base64');

  it('goes by the iPhone, and its answer reads like any other', async () => {
    const {phoneFetch} = await onPage('ios');
    answer = {status: 200, headers: {'content-type': 'application/json'}, body: base64('"café"')};
    const response = await phoneFetch('https://www.hubnx.com/api/feedback', post);
    expect(asked).toContainEqual(['Request.send', {url: 'https://www.hubnx.com/api/feedback', method: 'POST', headers: {'content-type': 'application/json'}, credentials: 'same-origin', body: base64('{"a":1}')}]);
    expect([response.ok, response.headers.get('content-type'), await response.json()]).toEqual([true, 'application/json', 'café']);
    answer = {status: 204, headers: {}, body: ''};
    expect((await phoneFetch('https://www.hubnx.com/api/feedback', {method: 'POST', body: 'hello'})).status).toBe(204);
    expect(asked.at(-1)).toEqual(['Request.send', expect.objectContaining({headers: {'content-type': 'text/plain;charset=UTF-8'}, body: base64('hello')})]);
  });

  it('stops when the page says so, before it is sent and after', async () => {
    const {phoneFetch} = await onPage('ios');
    await expect(phoneFetch('https://www.hubnx.com/', {signal: AbortSignal.abort()})).rejects.toThrow(/abort/i);
    expect(asked.filter(([name]) => name === 'Request.send')).toEqual([]);
    answer = new Promise(() => {});
    const stop = new AbortController();
    const waiting = phoneFetch('https://www.hubnx.com/', {signal: stop.signal});
    await vi.waitFor(() => expect(asked.at(-1)![0]).toBe('Request.send'));
    stop.abort();
    await expect(waiting).rejects.toThrow(/abort/i);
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

describe('AI models on Android', () => {
  const ofModels = () => asked.filter(([name]) => name.startsWith('Models.'));
  const base64 = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');

  it('are Android’s alone', async () => {
    for (const mark of [undefined, 'ios']) expect((await onPage(mark)).models).toBeNull();
  });

  it('close earlier models once before the first open, open from a place or bytes, run with two inputs byte for byte, and refuse use after close', async () => {
    const {models} = await onPage('android');
    const firstOut = new Uint8Array([0, 1, 127, 128, 255, 42, 13, 240]);
    const secondOut = new Uint8Array([9, 8, 7, 6]);
    let nextId = 1;
    answer = (what, options) => {
      if (what === 'Models.open') {
        const id = `m${nextId++}`;
        return {id, inputs: [{name: 'image', type: 'float32'}, {name: 'mask', type: 'float16'}], outputs: ['result', 'score']};
      }
      if (what === 'Models.run') {
        const {inputs} = options as {inputs: Record<string, {type: string; dims: number[]; bytes: string}>};
        if (inputs.image?.dims[0] === 99) throw new Error('out of memory: Failed to allocate');
        return {
          outputs: {
            result: {type: 'float32', dims: [1, 2], bytes: base64(firstOut)},
            score: {type: 'float16', dims: [1, 2], bytes: base64(secondOut)},
          },
        };
      }
      return undefined;
    };

    const first = await models!.open({steps: '/models/upscale/model.onnx', weights: {'model.onnx_data': '/models/upscale/model.onnx_data'}});
    expect(first.inputs).toEqual([{name: 'image', type: 'float32'}, {name: 'mask', type: 'float16'}]);
    expect(first.outputs).toEqual(['result', 'score']);

    const rawSteps = new Uint8Array([0x08, 0x09, 0x00, 0xff]);
    const second = await models!.open({steps: rawSteps});
    expect(ofModels()).toEqual([
      ['Models.close', {}],
      ['Models.open', {steps: '/models/upscale/model.onnx', weights: {'model.onnx_data': '/models/upscale/model.onnx_data'}}],
      ['Models.open', {stepsBytes: base64(rawSteps)}],
    ]);

    // A subarray with a non-zero offset tests byte-for-byte encoding without leaking surrounding buffer bytes.
    const backing = new Uint8Array([200, 10, 20, 30, 40, 50, 60, 70, 80, 201]);
    const imageBytes = backing.subarray(1, 9);
    const maskBytes = new Uint8Array([0x00, 0x3c, 0x00, 0x40]);
    const out = await first.run({
      image: {type: 'float32', dims: [1, 2], bytes: imageBytes},
      mask: {type: 'float16', dims: [1, 2], bytes: maskBytes},
    });
    expect(ofModels().at(-1)).toEqual([
      'Models.run',
      {
        id: 'm1',
        inputs: {
          image: {type: 'float32', dims: [1, 2], bytes: base64(imageBytes)},
          mask: {type: 'float16', dims: [1, 2], bytes: base64(maskBytes)},
        },
      },
    ]);
    expect(out.result).toEqual({type: 'float32', dims: [1, 2], bytes: firstOut});
    expect(out.score).toEqual({type: 'float16', dims: [1, 2], bytes: secondOut});

    await expect(first.run({image: {type: 'float32', dims: [99], bytes: imageBytes}})).rejects.toThrow('out of memory: Failed to allocate');

    await first.close();
    expect(ofModels().at(-1)).toEqual(['Models.close', {id: 'm1'}]);
    const callsBefore = ofModels().length;
    await expect(first.run({image: {type: 'float32', dims: [1, 2], bytes: imageBytes}})).rejects.toThrow(/closed/i);
    await expect(first.close()).rejects.toThrow(/closed/i);
    expect(ofModels()).toHaveLength(callsBefore);

    await second.close();
    expect(ofModels().at(-1)).toEqual(['Models.close', {id: 'm2'}]);
  });
});

describe('kept files on the phone', () => {
  const ofKeeping = () => asked.filter(([name]) => name.startsWith('Keeping.'));

  it('are null in a browser', async () => {
    expect((await onPage(undefined)).kept).toBeNull();
  });

  it.each(['android', 'ios'])('writes a file in pieces in order, lists, reads without caching and removes (%s)', async mark => {
    const {kept} = await onPage(mark);
    expect(kept).not.toBeNull();
    let nextId = 1;
    const body = new Uint8Array([0, 1, 128, 255]);
    answer = (what, options) => {
      if (what === 'Keeping.begin') return {id: `k${nextId++}`};
      if (what === 'Keeping.list') return {files: [{name: 'design-1.bin', size: 786_433, changed: 1_700_000_000_000}]};
      if (what === 'Keeping.open') {
        const {name} = options as {name: string};
        return name === 'empty' ? {url: 'file:///data/kept/empty', size: 0} : {url: 'file:///data/kept/design-1.bin', size: body.length};
      }
      return undefined;
    };

    const long = new Blob([new Uint8Array(786_433).fill(7)]);
    await kept!.write('design-1.bin', long);
    expect(ofKeeping()).toEqual([
      ['Keeping.begin', undefined],
      ['Keeping.add', {id: 'k1', bytes: 'BwcH'.repeat(262_144)}],
      ['Keeping.add', {id: 'k1', bytes: 'Bw=='}],
      ['Keeping.end', {id: 'k1', name: 'design-1.bin'}],
    ]);

    asked.splice(0);
    await kept!.write('empty', new Blob([]));
    expect(ofKeeping()).toEqual([
      ['Keeping.begin', undefined],
      ['Keeping.add', {id: 'k2', bytes: ''}],
      ['Keeping.end', {id: 'k2', name: 'empty'}],
    ]);

    // Bytes go in the same pieces, also when they are a part of longer ones.
    asked.splice(0);
    await kept!.write('design-1.bin', new Uint8Array(786_435).fill(7, 1, 786_434).subarray(1, -1));
    await kept!.write('empty', new Uint8Array());
    expect(ofKeeping()).toEqual([
      ['Keeping.begin', undefined],
      ['Keeping.add', {id: 'k3', bytes: 'BwcH'.repeat(262_144)}],
      ['Keeping.add', {id: 'k3', bytes: 'Bw=='}],
      ['Keeping.end', {id: 'k3', name: 'design-1.bin'}],
      ['Keeping.begin', undefined],
      ['Keeping.add', {id: 'k4', bytes: ''}],
      ['Keeping.end', {id: 'k4', name: 'empty'}],
    ]);

    expect(await kept!.list()).toEqual([{name: 'design-1.bin', size: 786_433, changed: 1_700_000_000_000}]);

    // An iPhone app's films and sounds come without a status.
    const fetched = vi.fn(async (url: string) => {
      const bytes = url.endsWith('/empty') ? new Uint8Array() : body;
      return mark === 'ios' ? Object.defineProperties(new Response(bytes), {status: {value: 0}, ok: {value: false}}) : new Response(bytes);
    });
    vi.stubGlobal('fetch', fetched);
    expect(await kept!.read('design-1.bin')).toEqual(body);
    expect(fetched).toHaveBeenCalledWith('capacitor://localhost/_capacitor_file_/data/kept/design-1.bin', {cache: 'no-store'});
    expect(await kept!.read('empty')).toEqual(new Uint8Array());

    asked.splice(0);
    await kept!.remove('design-1.bin');
    expect(ofKeeping()).toEqual([['Keeping.remove', {name: 'design-1.bin'}]]);
  });

  it('makes no blob of bytes, which a nearly full phone has no room for', async () => {
    const {kept} = await onPage('android');
    const body = new Uint8Array(3_000_000).fill(9);
    const fetched = vi.fn(async () => withoutRoom(body));
    vi.stubGlobal('fetch', fetched);
    vi.stubGlobal('Blob', class {
      constructor() {
        throw new Error('NotReadableError');
      }
    });
    answer = {id: 'k1', url: 'file:///data/kept/design-1.bin', size: body.length};
    await kept!.write('design-1.bin', body);
    expect(ofKeeping().at(-1)).toEqual(['Keeping.end', {id: 'k1', name: 'design-1.bin'}]);
    expect(await kept!.read('design-1.bin')).toEqual(body);
    expect(fetched).toHaveBeenCalledOnce();
  });

  it('returns null when a file is missing, and fails loudly when reading an open file fails or comes back the wrong size', async () => {
    const {kept} = await onPage('android');
    const fetched = vi.fn(async () => new Response('', {status: 404}));
    vi.stubGlobal('fetch', fetched);

    answer = undefined;
    expect(await kept!.read('missing.bin')).toBeNull();
    answer = {};
    expect(await kept!.read('missing.bin')).toBeNull();
    expect(fetched).not.toHaveBeenCalled();

    answer = {url: 'file:///data/kept/broken.bin', size: 10};
    await expect(kept!.read('broken.bin')).rejects.toThrow('could not read broken.bin');

    // Capacitor answers empty for cordova.json or a file it cannot read.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('')));
    answer = {url: 'file:///data/kept/cordova.json', size: 120};
    await expect(kept!.read('cordova.json')).rejects.toThrow('could not read cordova.json whole');

    // Truncated, oversized, or missing size must all fail instead of handing back partial or wrong bytes.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('abc')));
    answer = {url: 'file:///data/kept/short.bin', size: 10};
    await expect(kept!.read('short.bin')).rejects.toThrow('could not read short.bin whole');
    answer = {url: 'file:///data/kept/long.bin', size: 2};
    await expect(kept!.read('long.bin')).rejects.toThrow('could not read long.bin whole');
    answer = {url: 'file:///data/kept/nosize.bin'};
    await expect(kept!.read('nosize.bin')).rejects.toThrow('could not read nosize.bin whole');
  });

  it('keeps concurrent writes under one name under separate ids, drops hidden files on failure, and throws the first error', async () => {
    const {kept} = await onPage('android');
    let nextId = 1;
    answer = what => (what === 'Keeping.begin' ? {id: `w${nextId++}`} : undefined);
    await Promise.all([
      kept!.write('same.bin', new Blob(['first'])),
      kept!.write('same.bin', new Blob(['second'])),
    ]);
    expect(ofKeeping().filter(([what]) => what === 'Keeping.end')).toEqual(
      expect.arrayContaining([
        ['Keeping.end', {id: 'w1', name: 'same.bin'}],
        ['Keeping.end', {id: 'w2', name: 'same.bin'}],
      ]),
    );
    expect(ofKeeping()).toContainEqual(['Keeping.add', {id: 'w1', bytes: Buffer.from('first').toString('base64')}]);
    expect(ofKeeping()).toContainEqual(['Keeping.add', {id: 'w2', bytes: Buffer.from('second').toString('base64')}]);
    expect(ofKeeping().filter(([what]) => what === 'Keeping.drop')).toEqual([]);

    // Failure during add drops the hidden file and reports the add error.
    asked.splice(0);
    answer = what => {
      if (what === 'Keeping.begin') return {id: 'full'};
      if (what === 'Keeping.add') throw new Error('ENOSPC: No space left on device');
      return undefined;
    };
    await expect(kept!.write('same.bin', new Blob(['data']))).rejects.toThrow('ENOSPC');
    expect(ofKeeping()).toEqual([
      ['Keeping.begin', undefined],
      ['Keeping.add', {id: 'full', bytes: Buffer.from('data').toString('base64')}],
      ['Keeping.drop', {id: 'full'}],
    ]);

    // Failure during end reaches the caller and drops the hidden file first.
    asked.splice(0);
    let droppedBeforeReject = false;
    answer = what => {
      if (what === 'Keeping.begin') return {id: 'ended'};
      if (what === 'Keeping.end') throw new Error('The file being written is gone');
      if (what === 'Keeping.drop') return Promise.resolve().then(() => { droppedBeforeReject = true; });
      return undefined;
    };
    await expect(kept!.write('same.bin', new Blob(['data']))).rejects.toThrow('The file being written is gone');
    expect(droppedBeforeReject).toBe(true);
    expect(ofKeeping()).toEqual([
      ['Keeping.begin', undefined],
      ['Keeping.add', {id: 'ended', bytes: Buffer.from('data').toString('base64')}],
      ['Keeping.end', {id: 'ended', name: 'same.bin'}],
      ['Keeping.drop', {id: 'ended'}],
    ]);

    // Failure reading a piece of the Blob drops the hidden file and still throws the read error even if drop fails.
    asked.splice(0);
    answer = what => {
      if (what === 'Keeping.begin') return {id: 'broken-blob'};
      if (what === 'Keeping.drop') throw new Error('drop failed');
      return undefined;
    };
    const unreadable = Object.assign(new Blob(['data']), {
      slice: () => ({arrayBuffer: () => Promise.reject(new Error('blob read failed'))}) as unknown as Blob,
    });
    await expect(kept!.write('same.bin', unreadable)).rejects.toThrow('blob read failed');
    expect(ofKeeping()).toEqual([
      ['Keeping.begin', undefined],
      ['Keeping.drop', {id: 'broken-blob'}],
    ]);
  });

  it('refuses invalid names before calling the phone, and accepts the full allowed range', async () => {
    const {kept} = await onPage('ios');
    const bad = ['', '.', '..', '.hidden', '../escape', 'a/b', 'a\\b', 'a b', 'a\nb', 'a\0b', 'café', 'a?b', 'a'.repeat(121)];
    for (const name of bad) {
      await expect(kept!.read(name)).rejects.toThrow(/Invalid kept file name/);
      await expect(kept!.write(name, new Blob(['x']))).rejects.toThrow(/Invalid kept file name/);
      await expect(kept!.remove(name)).rejects.toThrow(/Invalid kept file name/);
    }
    expect(ofKeeping()).toEqual([]);

    answer = undefined;
    for (const name of ['a', '0', '-', '_', 'a..b', 'a'.repeat(120)]) {
      expect(await kept!.read(name)).toBeNull();
    }
    expect(ofKeeping()).toHaveLength(6);
  });
});
