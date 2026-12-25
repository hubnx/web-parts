// The app's half of phone.ts. A browser never loads this file.

import {Capacitor, registerPlugin} from '@capacitor/core';
import type {ModelFiles, ModelNumbers, NoticesState, OpenModel, Shared} from './phone.ts';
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

/** Hands the phone a file, a piece of text at a time, since its bridge carries nothing else, and returns its number there. */
async function hand(file: File): Promise<string> {
  const {id} = await Sharing.begin({name: nameOf(file)});
  for (let at = 0; at === 0 || at < file.size; at += PieceSize) {
    await Sharing.add({id, bytes: toBase64(new Uint8Array(await file.slice(at, at + PieceSize).arrayBuffer()))});
  }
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

/** The phone's side, apple/Opening.swift and android/OpeningPlugin.java: a copy of the file, which goes once it is read. */
const Opening = registerPlugin<{
  addListener(event: 'file', heard: (file: {url: string; name: string; type: string}) => void): Promise<unknown>;
  done(file: {url: string}): Promise<void>;
}>('Opening');

export async function onOpened(heard: (file: Promise<File>) => void): Promise<void> {
  const read = async ({url, name, type}: {url: string; name: string; type: string}) => {
    try {
      const answer = await fetch(Capacitor.convertFileSrc(url));
      // Not `ok`: Capacitor answers for films and sounds on an iPhone without a status, which reads as 0.
      if (answer.status >= 400) throw new Error(`the phone could not read ${name}`);
      return new File([await answer.blob()], name, {type});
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
