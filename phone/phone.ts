// What an app's pages ask of the phone they run on. In a browser each of these does what the web does; inside the app,
// what the phone does, through in-app.ts, which a browser never loads. The shell itself handles links to the site,
// geolocation in the app's own words and the phone's age question where a law requires it.

// Outside a page (a unit test, a build) there is no phone either.
const mark = globalThis.document?.documentElement.dataset.phone;

/** The phone whose app this page is in, or null in a browser. Styles ask the same of `<html data-phone="ios">`. */
export const phone = mark === 'ios' || mark === 'android' ? mark : null;

const inApp = phone && import('./in-app.ts');

export type Shared = {title?: string; text?: string; url?: string; files?: File[]};

/** Opens the share sheet: the phone's, or a computer's own. False where there is none, and then a Copy button does it. */
export async function share(what: Shared): Promise<boolean> {
  if (what.url) {
    const {protocol, hostname} = new URL(what.url);
    if (protocol !== 'https:' || hostname === 'localhost') throw new Error(`${what.url} opens nowhere but in this app: share the site's address`);
  }
  // An iPhone's page has a sheet of its own, which takes a file only in the few seconds after a press.
  if (phone === 'android' || (phone && what.files?.length)) return (await inApp)!.share(what).then(() => true);
  if (!navigator.share || navigator.canShare?.(what) === false) return false;
  try {
    await navigator.share(what);
  } catch (error) {
    // They closed the sheet, or pressed twice and it is open already: both are answers.
    if (!['AbortError', 'InvalidStateError'].includes((error as Error).name)) throw error;
  }
  return true;
}

/**
 * Puts a file among the person's own, always as a new one: with the downloads, from a browser and on Android; on an iPhone
 * through the share sheet, which has both Photos and Files. Android shows nothing of it, so say where it went. False when they
 * closed the sheet; before Android 10 it opens too, and is always false.
 */
export async function save(file: File): Promise<boolean> {
  if (phone) return (await inApp)!.save(file);
  const link = Object.assign(document.createElement('a'), {href: URL.createObjectURL(file), download: file.name});
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return true;
}

/**
 * Hears each file a person opens with this app from another one, the one that started it too, for the kinds its settings name
 * (`opens`). The promise fails when the phone can't read it. A browser never calls this back.
 */
export async function onOpened(heard: (file: Promise<File>) => void): Promise<void> {
  await (await inApp)?.onOpened(heard);
}

/** Whether this person's notices may come: not asked yet, yes, or no, which only the phone's own settings change. */
export type NoticesState = 'ask' | 'on' | 'off';

/** Notices in an iPhone app, whose web view has none of the web's. Null in a browser, which has the web's own push, and on Android. */
export const notices = phone !== 'ios' ? null : {
  state: async (): Promise<NoticesState> => (await inApp)!.noticesState(),
  /**
   * Where a server sends this phone's notices, through Apple, or null when the person said no. The first time it asks them, so call it
   * at a press. Once they are on, call it at every start: Apple may give another address.
   */
  address: async (): Promise<string | null> => (await inApp)!.noticesAddress(),
  /** Only takes down those that still show; more may come. */
  clear: async (): Promise<void> => (await inApp)!.clearNotices(),
  /**
   * None comes to this phone any more, whatever a server still sends to its address, and none still shows. For a sign-out, and for
   * each start at which this phone isn't known to be on for whoever is signed in now. `state()` stays as it is, since the person's
   * yes does, and `address()` turns them on again.
   */
  off: async (): Promise<void> => (await inApp)!.noticesOff(),
};

export type AgeGroup = 'under-13' | '13-15' | '16-17' | '18+';

/** Only for what the law requires. The phone asks at startup. A slow answer can still be read later. */
export function ageGroup(): Promise<AgeGroup | null> {
  if (!inApp) return Promise.resolve(null);
  const answer = inApp.then(app => app.ageGroup()).catch(() => null);
  return new Promise(done => {
    const timer = setTimeout(() => done(null), 5_000);
    answer.then(group => { clearTimeout(timer); done(group); });
  });
}

/**
 * Signs the person in as the site does: `start` is the site's address that sends a browser to sign in (`/api/sign-in?back=/me/`),
 * `end` the one it comes back to (`/api/signed-in`), and then the page the site names opens. False when they closed it. In a
 * browser the page itself goes; over an iPhone app the phone's own browser does, for an app whose settings say `signsIn`.
 */
export async function signIn(start: string, end: string): Promise<boolean> {
  if (phone === 'ios') {
    if (await ageGroup() === 'under-13') throw Object.defineProperty(new Error('Sign-in is unavailable'), 'code', {value: 'UNDER_13'});
    return (await inApp)!.signIn(start, end);
  }
  if (phone) throw new Error('signIn: an Android app made here has none yet');
  location.assign(start);
  return true;
}

/**
 * A request the phone itself sends, for a server that answers its own site's pages alone: an iPhone app's page is at
 * capacitor://localhost, which no server knows. `/api/me` is the app's own site's, and goes with its cookies; they go nowhere
 * else. In a browser, and on Android, whose pages keep the site's address, it is `fetch`.
 */
export const phoneFetch: typeof fetch = async (address, options) =>
  phone === 'ios' ? (await inApp)!.phoneFetch(address, options) : fetch(address, options);

/** Numbers for a model or from one, as they lie in memory (little-endian). */
export type ModelNumbers = {type: 'float32' | 'float16'; dims: number[]; bytes: Uint8Array};
export type ModelFiles = {
  /** The model's steps, an ONNX file: its place among the app's pages (`/models/upscale/model.onnx`), or its bytes. */
  steps: string | Uint8Array;
  /** The files the steps read their weights from: the name the steps call each by, and its place among the app's pages. */
  weights?: Record<string, string>;
};
export type OpenModel = {
  /** In the model's own order. */
  inputs: {name: string; type: string}[];
  outputs: string[];
  run(inputs: Record<string, ModelNumbers>): Promise<Record<string, ModelNumbers>>;
  close(): Promise<void>;
};
/** AI models that the phone runs, for an Android app whose settings say `models`. Null in a browser and on an iPhone. */
export const models: null | {open(files: ModelFiles): Promise<OpenModel>} = phone !== 'android' ? null : {
  open: async files => (await inApp)!.openModel(files),
};

export type KeptFile = {name: string; size: number; changed: number};

/** Files of the app's own: they stay until the app removes them, or is removed itself. Null in a browser. */
export const kept = !phone ? null : {
  list: async (): Promise<KeptFile[]> => (await inApp)!.keptList(),
  /** Its bytes, or null when there is none of that name. No `Blob`: a nearly full Android phone has no room for one. */
  read: async (name: string): Promise<Uint8Array<ArrayBuffer> | null> => (await inApp)!.keptRead(name),
  /** The whole file or nothing: what stood under this name stays until the new one is safely stored. Bytes are read as
   *  they go, so leave them alone until then. */
  write: async (name: string, file: Blob | Uint8Array): Promise<void> => (await inApp)!.keptWrite(name, file),
  remove: async (name: string): Promise<void> => (await inApp)!.keptRemove(name),
};
