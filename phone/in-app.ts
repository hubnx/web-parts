// The app's half of phone.ts. A browser never loads this file.

import {Capacitor, registerPlugin} from '@capacitor/core';
import type {Shared} from './phone.ts';
import {positionBy, type PhonePosition} from './position.ts';

// Only an app that gives its reason has the iPhone's part. On Android the page's own already asks as the app.
if (Capacitor.isPluginAvailable('Position')) {
  Object.defineProperty(navigator, 'geolocation', {value: positionBy(registerPlugin<PhonePosition>('Position')), configurable: true});
}

const Sharing = registerPlugin<{share(what: Shared): Promise<void>}>('Sharing');
export const share = (what: Shared): Promise<void> => Sharing.share(what);

/** The phone's side, apple/Request.swift. The bodies are bytes in base64. */
interface PhoneRequest {
  send(request: {url: string; method: string; headers: Record<string, string>; body: string}): Promise<{status: number; headers: Record<string, string>; body: string}>;
}
const Sender = registerPlugin<PhoneRequest>('Request');

const toBase64 = (bytes: Uint8Array) => btoa(bytes.reduce((words, byte) => words + String.fromCharCode(byte), ''));
const fromBase64 = (words: string) => Uint8Array.from(atob(words), letter => letter.charCodeAt(0));

/** `fetch`, sent by the phone. The web's own `Request` reads what the page asks, so it means here what it means there. */
export const phoneFetch: typeof fetch = async (address, options) => {
  const asked = new Request(address, options);
  const {url, method, headers, credentials, signal} = asked;
  if (credentials === 'include') throw new TypeError('phoneFetch sends no cookies');
  const body = toBase64(new Uint8Array(await asked.arrayBuffer()));
  signal.throwIfAborted();
  const stopped = new Promise<never>((_, stop) => signal.addEventListener('abort', () => stop(signal.reason)));
  const answer = await Promise.race([stopped, Sender.send({url, method, headers: Object.fromEntries(headers), body})]);
  return new Response([204, 205, 304].includes(answer.status) ? null : fromBase64(answer.body), answer);
};
