// For one run on GitHub, then taken out again: which step of a video's copy Firefox never ends.
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {stripTypeScriptTypes} from 'node:module';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'vitest';

const Video = '<video muted width="40" height="40" src="data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAHFEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggETTbuMU6uEHFO7a1OsggGv7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiEBZAAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAX14QDgkLCBELqBEJqBAlWwhFW5gQESVMNn0HNzzWPAi2PFiAAAAAAAAAABZ8iYRaOHRU5DT0RFUkSHi0xhdmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMC4xMDAwMDAwMDAAH0O2dcLngQCjvYEAAIDwAgCdASoQABAAAEcIhYWIhYSIAgICdaoD+AP6Ag1NGAD+/W7z/+OZNzDE/45t//FhPA4oyP/xUQAcU7trkbuPs4EAt4r3gQHxggFo8IED"></video>';
const Start = `
const log = []; const t0 = performance.now(); const note = w => log.push(Math.round(performance.now() - t0) + ' ' + w);
const which = location.search.slice(1); const order = ['steps', 'picture', 'main', 'form', 'end'];
let told = false;
const finish = async why => { if (told) return; told = true; note(why); await fetch('/result', {method: 'POST', body: which + '\\n' + log.join('\\n')}); const next = order[order.indexOf(which) + 1]; if (next !== 'end') location.href = '/?' + next; };
setTimeout(finish, 26000, 'GAVE UP');
const types = ['loadstart', 'loadedmetadata', 'loadeddata', 'canplay', 'canplaythrough', 'suspend', 'stalled', 'error', 'seeking', 'seeked', 'abort', 'emptied'];
const watch = (el, name) => { for (const type of types) el.addEventListener(type, () => note(name + ': ' + type + ', ready ' + el.readyState)); };
const wait = (el, type, ms) => Promise.race([new Promise(r => el.addEventListener(type, () => r(type), {once: true})), new Promise(r => setTimeout(r, ms, 'NO ' + type))]);
addEventListener('load', () => note('window load'));
`;
const Steps = `
const video = document.querySelector('video'); watch(video, 'page');
if (document.readyState !== 'complete') await Promise.race([new Promise(r => addEventListener('load', r, {once: true})), new Promise(r => setTimeout(r, 5000))]);
note('page ready ' + video.readyState + ' ' + document.readyState);
const copy = async (name, prepare) => {
  const c = video.cloneNode(false); watch(c, name); prepare(c);
  note(name + ' made, ready ' + c.readyState);
  if (c.readyState < 2) note(name + ' waited: ' + await wait(c, 'loadeddata', 2500));
  c.currentTime = video.currentTime;
  note(name + ' waited: ' + await wait(c, 'seeked', 2500));
};
await copy('as the library', c => { c.crossOrigin = 'anonymous'; });
await copy('no crossOrigin', () => {});
await copy('preload auto', c => { c.crossOrigin = 'anonymous'; c.preload = 'auto'; });
await copy('on the page', c => { c.crossOrigin = 'anonymous'; document.body.append(c); });
finish('done');
`;
const Picture = (from: string) => `
if (document.readyState !== 'complete') await new Promise(r => addEventListener('load', r, {once: true}));
const {takePagePicture} = await import('${from}page-picture.js');
const picture = await Promise.race([takePagePicture(document.querySelector('dialog')), new Promise(r => setTimeout(r, 12000, 'NEVER ENDED'))]);
finish('picture: ' + (picture?.startsWith('data:') ? picture.length + ' characters' : picture));
`;
const page = (body: string, script: string) => `<!doctype html><meta charset="utf-8"><script type="importmap">{"imports": {"modern-screenshot": "/modern-screenshot.js"}}</script><body style="background: white">${body}<dialog>x</dialog><script type="module">${Start}${script}</script>`;
const Pages: Record<string, string> = {
  steps: page(Video, Steps),
  picture: page(`<p>Words</p>${Video}`, Picture('/')),
  main: page(`<p>Words</p>${Video}`, Picture('/main/')),
  form: page('<input name="firstChild" form="family" hidden><form id="family" style="width: 40px; height: 40px"></form><p>Words</p>', Picture('/')),
};
const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const js = (code: string) => stripTypeScriptTypes(code).replaceAll(/(from '\.\/[\w-]+)\.ts'/g, "$1.js'");

test.skipIf(!process.env['CI'])('what Firefox does with a video', {timeout: 150_000}, async () => {
  let ended: () => void = () => {};
  const end = new Promise<void>(resolve => (ended = resolve));
  const server = createServer((request, response) => {
    if (request.method === 'POST') {
      let body = '';
      request.on('data', chunk => (body += chunk)).on('end', () => {
        console.log(`== ${body}`);
        if (body.startsWith('form')) ended();
      });
      response.end();
      return;
    }
    const url = request.url ?? '';
    const code = url === '/modern-screenshot.js' ? read('./node_modules/modern-screenshot/dist/index.mjs')
      : url === '/main/page-picture.js' ? js(read('./page-picture-main.debug.txt'))
      : /^\/(main\/)?[\w-]+\.js$/.test(url) ? js(read(`./${url.replace('/main/', '/').slice(1, -3)}.ts`)) : null;
    response.setHeader('content-type', code === null ? 'text/html' : 'text/javascript');
    response.end(code ?? Pages[url.slice(2)] ?? '');
  });
  await new Promise<void>(listening => server.listen(0, '127.0.0.1', listening));
  const browser = spawn('firefox', ['--headless', '--no-remote', '--profile', mkdtempSync(join(tmpdir(), 'debug-')), `http://127.0.0.1:${(server.address() as AddressInfo).port}/?steps`], {stdio: 'ignore'});
  await Promise.race([end, new Promise(resolve => setTimeout(resolve, 130_000))]);
  browser.kill('SIGKILL');
  server.closeAllConnections();
  server.close();
});
