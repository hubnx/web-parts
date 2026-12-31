// The app's half of phone.ts. A browser never loads this file.

import {Capacitor, registerPlugin} from '@capacitor/core';
import type {AgeGroup, KeptFile, ModelFiles, ModelNumbers, NoticesState, OpenModel, Shared} from './phone.ts';
import {nowAndOnReturn, positionBy, type PhonePosition} from './position.ts';

// Only an app that gives its reason has the iPhone's part. On Android the page's own already asks as the app.
if (Capacitor.isPluginAvailable('Position')) {
  Object.defineProperty(navigator, 'geolocation', {value: positionBy(registerPlugin<PhonePosition>('Position')), configurable: true});
}

/** The phone's side, android/SharingPlugin.java and apple/Sharing.swift. */
const Sharing = registerPlugin<{
  begin(file: {name: string}): Promise<{id: string}>;
  add(piece: {id: string; bytes: string}): Promise<void>;
  share(what: Omit<Shared, 'files'> & {ids: string[]; type: string}): Promise<void>;
  save(file: {id: string; type: string}): Promise<{saved: boolean}>;
}>('Sharing');

/** How many bytes go at once: a megabyte, once they are text. */
const PieceSize = 3 * 2 ** 18;

/** A file's name as a phone can use it: the last part of a whole path, and never the name of a folder. */
const nameOf = ({name}: File) => name.split(/[/\\]/).pop()!.replace(/^\.{1,2}$/, '') || 'file';

/** Hands the phone a file or its bytes a piece of text at a time, since its bridge carries nothing else. */
async function sendPieces(file: Blob | Uint8Array, add: (bytes: string) => Promise<void>): Promise<void> {
  const isBytes = file instanceof Uint8Array, size = isBytes ? file.length : file.size;
  for (let at = 0; at === 0 || at < size; at += PieceSize) {
    const to = at + PieceSize;
    await add(toBase64(isBytes ? file.subarray(at, to) : new Uint8Array(await file.slice(at, to).arrayBuffer())));
  }
}

/** Hands the phone a file, a piece of text at a time, since its bridge carries nothing else, and returns its number there. */
async function hand(file: File): Promise<string> {
  const {id} = await Sharing.begin({name: nameOf(file)});
  await sendPieces(file, bytes => Sharing.add({id, bytes}));
  return id;
}
/** Its kind alone: a recorder adds what it wrote it with (`video/mp4;codecs=avc1`), which no phone's library knows. */
const typeOf = ({type}: File) => type.replace(/;.*/, '').trim() || 'application/octet-stream';

export async function share({files = [], ...words}: Shared): Promise<void> {
  const types = [...new Set(files.map(typeOf))];
  const ids: string[] = [];
  for (const file of files) ids.push(await hand(file));
  await Sharing.share({...words, ids, type: types.length > 1 ? '*/*' : (types[0] ?? 'text/plain')});
}

export const save = async (file: File): Promise<boolean> => (await Sharing.save({id: await hand(file), type: typeOf(file)})).saved;

type OpenedFile = {url: string; name: string; type: string; size: number};
/** The phone's side, apple/Opening.swift and android/OpeningPlugin.java: a copy of the file, which goes once it is read. */
const Opening = registerPlugin<{
  addListener(event: 'file', heard: (file: OpenedFile) => void): Promise<unknown>;
  done(file: {url: string}): Promise<void>;
}>('Opening');

/** Asks for a file on the phone through Capacitor's local address, without turning its bytes into text. */
async function askLocal(url: string, name: string, options?: RequestInit): Promise<Response> {
  const src = Capacitor.convertFileSrc(url);
  const answer = await (options ? fetch(src, options) : fetch(src));
  // Not `ok`: Capacitor answers for films and sounds on an iPhone without a status, which reads as 0.
  if (answer.status >= 400) throw new Error(`the phone could not read ${name}`);
  return answer;
}

/** The copy as a blob, whole or not at all. */
async function readBlob({url, name, size}: OpenedFile): Promise<Blob> {
  const answer = await askLocal(url, name);
  let file: Blob;
  try {
    file = await answer.blob();
  } catch (error) {
    // Android's web view writes a fetched blob over 2.5 MB to the disk, and fails when the phone is nearly full. A blob made of bytes it
    // keeps in memory instead, up to a hundredth of the phone's. The browser tells that only roughly, so no more than twice as much is
    // read: a long film would fill the app's own memory for nothing.
    const {deviceMemory = 4} = navigator as Navigator & {deviceMemory?: number};
    if (size > deviceMemory * 2 ** 30 / 50) throw new Error(`the phone could not read ${name}`, {cause: error});
    file = new Blob([await (await askLocal(url, name)).arrayBuffer()]);
    // Over that hundredth it has a size and no bytes, which only a read finds out.
    await file.slice(0, 1).arrayBuffer();
  }
  // Capacitor answers empty for a file it can't read, or one named like its own cordova.js.
  if (file.size !== size) throw new Error(`the phone could not read ${name} whole`);
  return file;
}

export async function onOpened(heard: (file: Promise<File>) => void): Promise<void> {
  const read = async (opened: OpenedFile) => {
    const {url, name, type} = opened;
    try {
      return new File([await readBlob(opened)], name, {type});
    } finally {
      await Opening.done({url});
    }
  };
  await nowAndOnReturn(() => Opening.addListener('file', file => heard(read(file))));
}

/** The iPhone's side, apple/Notices.swift. It answers `ask` with nothing when the person said no. */
const Notices = registerPlugin<{state(): Promise<{state: NoticesState}>; ask(): Promise<{address: string} | undefined>; clear(): Promise<void>; off(): Promise<void>}>('Notices');
export const noticesState = async (): Promise<NoticesState> => (await Notices.state()).state;
export const noticesAddress = async (): Promise<string | null> => (await Notices.ask())?.address ?? null;
export const clearNotices = async (): Promise<void> => void (await Notices.clear());
export const noticesOff = async (): Promise<void> => void (await Notices.off());

/** Only a group crosses the bridge. A refusal and no answer look alike to the page. */
const Age = registerPlugin<{group(): Promise<{group: AgeGroup} | undefined>}>('Age');
export const ageGroup = async (): Promise<AgeGroup | null> => (await Age.group())?.group ?? null;

/** The iPhone's side, apple/SignIn.swift. It answers nothing when the person closed the browser. */
const SignIn = registerPlugin<{open(way: {start: string; end: string}): Promise<{page: string} | undefined>}>('SignIn');

export async function signIn(start: string, end: string): Promise<boolean> {
  const at = (address: string) => new URL(address, location.href).href;
  const answer = await SignIn.open({start: at(start), end: at(end)});
  if (!answer) return false;
  const {pathname, search, hash} = new URL(answer.page);
  const isThisPage = pathname === location.pathname && search === location.search;
  // Whole, since a path that begins with two slashes would name another site.
  location.assign(`${location.protocol}//${location.host}${pathname}${search}${hash}`);
  // With another #part alone it wouldn't load again, nor hear who is signed in.
  if (isThisPage) location.reload();
  return true;
}

/** The phone's side, apple/Request.swift. The bodies are bytes in base64. */
interface PhoneRequest {
  send(request: {url: string; method: string; headers: Record<string, string>; credentials: string; body: string}): Promise<{status: number; headers: Record<string, string>; body: string}>;
}
const Sender = registerPlugin<PhoneRequest>('Request');

function toBase64(bytes: Uint8Array): string {
  let letters = '';
  // As many at once as every web view takes for one call: letter by letter a film takes minutes.
  for (let at = 0; at < bytes.length; at += 2 ** 15) letters += String.fromCharCode(...bytes.subarray(at, at + 2 ** 15));
  return btoa(letters);
}
const fromBase64 = (words: string) => Uint8Array.from(atob(words), letter => letter.charCodeAt(0));

/** `fetch`, sent by the phone. The web's own `Request` reads what the page asks, so it means here what it means there. */
export const phoneFetch: typeof fetch = async (address, options) => {
  const asked = new Request(address, options);
  const {url, method, headers, credentials, signal} = asked;
  const body = toBase64(new Uint8Array(await asked.arrayBuffer()));
  signal.throwIfAborted();
  const stopped = new Promise<never>((_, stop) => signal.addEventListener('abort', () => stop(signal.reason)));
  const answer = await Promise.race([stopped, Sender.send({url, method, headers: Object.fromEntries(headers), credentials, body})]);
  return new Response([204, 205, 304].includes(answer.status) ? null : fromBase64(answer.body), answer);
};

type ModelWire = {type: ModelNumbers['type']; dims: number[]; bytes: string};

/** The Android side, android/ModelsPlugin.java: ONNX Runtime on the phone itself. */
const Models = registerPlugin<{
  open(files: {steps?: string; stepsBytes?: string; weights?: Record<string, string>}): Promise<{id: string; inputs: {name: string; type: string}[]; outputs: string[]}>;
  run(what: {id: string; inputs: Record<string, ModelWire>}): Promise<{outputs: Record<string, ModelWire>}>;
  close(what: {id?: string}): Promise<void>;
}>('Models');

/** A page loaded again left its earlier models open; close them once before the first `open`. */
let clearedModels: Promise<void> | null = null;

export async function openModel({steps, weights}: ModelFiles): Promise<OpenModel> {
  clearedModels ??= Models.close({}).catch(error => {
    clearedModels = null;
    throw error;
  });
  await clearedModels;
  const {id, inputs, outputs} = await Models.open({
    ...(typeof steps === 'string' ? {steps} : {stepsBytes: toBase64(steps)}),
    ...(weights ? {weights} : {}),
  });
  let closed = false;
  const checkOpen = () => {
    if (closed) throw new Error('this model is already closed');
  };
  return {
    inputs,
    outputs,
    async run(feed) {
      checkOpen();
      const encoded = Object.fromEntries(
        Object.entries(feed).map(([name, {type, dims, bytes}]) => [name, {type, dims, bytes: toBase64(bytes)}]),
      );
      const {outputs: got} = await Models.run({id, inputs: encoded});
      return Object.fromEntries(
        Object.entries(got).map(([name, {type, dims, bytes}]) => [name, {type, dims, bytes: fromBase64(bytes)}]),
      );
    },
    async close() {
      checkOpen();
      closed = true;
      await Models.close({id});
    },
  };
}

/** The phone's side, android/KeepingPlugin.java and apple/Keeping.swift: files the phone never clears on its own. */
const Keeping = registerPlugin<{
  begin(): Promise<{id: string}>;
  add(piece: {id: string; bytes: string}): Promise<void>;
  end(file: {id: string; name: string}): Promise<void>;
  drop(file: {id: string}): Promise<void>;
  list(): Promise<{files: KeptFile[]}>;
  open(file: {name: string}): Promise<{url?: string; size?: number} | undefined>;
  remove(file: {name: string}): Promise<void>;
}>('Keeping');

/** 1 to 120 letters, digits, `-`, `_` or `.`, never beginning with a dot, so no name leads out of the folder. */
const KeptName = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,119}$/;

function checkKeptName(name: string): string {
  if (typeof name !== 'string' || !KeptName.test(name)) throw new Error('Invalid kept file name');
  return name;
}

export const keptList = async (): Promise<KeptFile[]> => (await Keeping.list()).files;

export async function keptRead(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const opened = await Keeping.open({name: checkKeptName(name)});
  if (!opened?.url) return null;
  // A file may be replaced under the same name, so never read a cached copy of the old one.
  const bytes = new Uint8Array(await (await askLocal(opened.url, name, {cache: 'no-store'})).arrayBuffer());
  if (bytes.length !== opened.size) throw new Error(`the phone could not read ${name} whole`);
  return bytes;
}

export async function keptWrite(name: string, file: Blob | Uint8Array): Promise<void> {
  checkKeptName(name);
  const {id} = await Keeping.begin();
  try {
    await sendPieces(file, bytes => Keeping.add({id, bytes}));
    await Keeping.end({id, name});
  } catch (error) {
    try {
      await Keeping.drop({id});
    } catch {}
    throw error;
  }
}

export async function keptRemove(name: string): Promise<void> {
  await Keeping.remove({name: checkKeptName(name)});
}
