import {spawn} from 'node:child_process';
import {accessSync, constants, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {stripTypeScriptTypes} from 'node:module';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {delimiter, join} from 'node:path';
import {expect, onTestFinished, test} from 'vitest';

/**
 * A report's picture never shows what the page marks `data-private`. The browser itself draws the picture, so real ones are
 * asked: Chrome and Firefox, which GitHub's Ubuntu has. Elsewhere, one that isn't installed is skipped.
 */
const Browsers = [
  {
    name: 'Chrome',
    programs: ['google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    options: (profile: string) => ['--headless=new', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`],
  },
  {
    name: 'Firefox',
    programs: ['firefox', '/Applications/Firefox.app/Contents/MacOS/firefox'],
    options: (profile: string) => ['--headless', '--no-remote', '--profile', profile],
  },
];

const RedPage = "<body style='margin: 0'><div style='display: block; width: 40px; height: 40px; background: red'></div>";
const RedDrawing = (id: string) => `<g id="${id}" data-private=""><rect width="40" height="40" fill="red"/></g>`;
/** A red picture, and a file of drawings. */
const Drawings = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="red"/><defs>
  <g id="file-drawing"><rect width="40" height="40" fill="red"/></g>${RedDrawing('private-file-drawing')}</defs></svg>`;
const Red = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="40" height="40"%3E%3Crect width="40" height="40" fill="red"/%3E%3C/svg%3E';
/** One frame of 16px. */
const RedVideo = 'data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAHFEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggETTbuMU6uEHFO7a1OsggGv7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiEBZAAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAX14QDgkLCBELqBEJqBAlWwhFW5gQESVMNn0HNzzWPAi2PFiAAAAAAAAAABZ8iYRaOHRU5DT0RFUkSHi0xhdmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMC4xMDAwMDAwMDAAH0O2dcLngQCjvYEAAIDwAgCdASoQABAAAEcIhYWIhYSIAgICdaoD+AP6Ag1NGAD+/W7z/+OZNzDE/45t//FhPA4oyP/xUQAcU7trkbuPs4EAt4r3gQHxggFo8IED';
const Blank = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E';

/** Each part is a red square of 40px on a white page: in the picture it's still there, or its place is blank. */
const Parts: Record<string, {html: string; inPicture: 'red' | 'blank'}> = {
  'a box without a mark': {html: '<div class="red"></div>', inPicture: 'red'},
  'a canvas without a mark': {html: '<canvas></canvas>', inPicture: 'red'},
  'a frame without a mark': {html: `<iframe srcdoc="${RedPage}"></iframe>`, inPicture: 'red'},
  'a picture without a mark': {html: '<img src="/drawings.svg">', inPicture: 'red'},
  'a video without a mark': {html: `<video muted src="${RedVideo}" onloadeddata="window.timesLoaded = (window.timesLoaded ?? 0) + 1"></video>`, inPicture: 'red'},
  // In a shadow tree, where the library doesn't look when it waits five seconds for the page's own videos.
  'a video that loads nothing yet': {
    html: `<div><template shadowrootmode="open"><video preload="none" src="${RedVideo}" poster='${Red}' style="display: block; width: 40px; height: 40px"></video></template></div>`,
    inPicture: 'red',
  },
  'a video of nothing': {html: '<video></video>', inPicture: 'blank'},
  'a drawing used without a mark': {html: '<svg><use href="#shared-drawing"/></svg>', inPicture: 'red'},
  'a drawing outside <body>': {html: '<svg><use href="#drawing-outside"/></svg>', inPicture: 'red'},
  'a drawing with a number for a name': {html: '<svg><use href="#123"/></svg>', inPicture: 'red'},
  'a drawing in a file of drawings': {html: '<svg><use href="/drawings.svg#file-drawing"/></svg>', inPicture: 'red'},
  'a drawing used in a frame that has it': {
    html: `<iframe srcdoc="<body style='margin: 0'><svg style='display: block; width: 40px; height: 40px'>
      <symbol id='frame-drawing'><rect width='40' height='40' fill='red'/></symbol><use href='#frame-drawing'/></svg>"></iframe>`,
    inPicture: 'red',
  },
  'a form with fields called matches and closest': {
    html: '<form class="red"> <input name="matches" hidden> <input name="closest" hidden></form>',
    inPicture: 'red',
  },
  'a form with a field called firstChild before it': {
    html: '<input name="firstChild" form="family" hidden><form id="family" class="red"></form>',
    inPicture: 'red',
  },
  'a box': {html: '<div data-private class="red"></div>', inPicture: 'blank'},
  'words': {html: '<span data-private class="words">Words</span>', inPicture: 'blank'},
  'a picture': {html: `<img data-private src='${Red}'>`, inPicture: 'blank'},
  'a canvas': {html: '<canvas data-private></canvas>', inPicture: 'blank'},
  'a video': {html: `<video data-private poster='${Red}'></video>`, inPicture: 'blank'},
  'a frame': {html: `<iframe data-private srcdoc="${RedPage}"></iframe>`, inPicture: 'blank'},
  'a frame with a marked canvas': {html: `<iframe srcdoc="${RedPage.replace('<div', '<canvas data-private').replace('</div>', '</canvas>')}"></iframe>`, inPicture: 'blank'},
  'a frame whose whole page is marked': {html: `<iframe srcdoc="<html data-private>${RedPage}"></iframe>`, inPicture: 'blank'},
  'a box with a canvas in it': {html: '<div data-private><canvas></canvas></div>', inPicture: 'blank'},
  'a box shown inside a hidden one': {
    html: '<div style="visibility: hidden"><div data-private style="visibility: visible"><div class="red"></div></div></div>',
    inPicture: 'blank',
  },
  'an element without a box of its own': {html: '<div data-private style="display: contents"><div class="red"></div></div>', inPicture: 'blank'},
  'what a style adds before one': {html: '<div data-private class="red-before"></div>', inPicture: 'blank'},
  'what a slot shows': {html: '<div><template shadowrootmode="open"><slot data-private></slot></template><div class="red"></div></div>', inPicture: 'blank'},
  'a box in a shadow tree': {
    html: '<div><template shadowrootmode="open"><div data-private style="width: 40px; height: 40px; background: red"></div></template></div>',
    inPicture: 'blank',
  },
  'a list with a marked choice': {html: '<select class="red"><option data-private>One</option><option selected>Two</option></select>', inPicture: 'blank'},
  'a part of a drawing whose own styles show all': {
    html: '<svg><style>rect { opacity: 1 !important; visibility: visible !important; }</style><rect data-private width="40" height="40" fill="red"/></svg>',
    inPicture: 'blank',
  },
  'a marked drawing used again': {html: '<svg><use href="#private-drawing"/></svg>', inPicture: 'blank'},
  'a drawing used again from a marked part': {html: '<svg><use href="#drawing-in-private-part"/></svg>', inPicture: 'blank'},
  'the same, where the page lets nothing be changed': {html: '<svg class="locked"><use href="#drawing-in-private-part"/></svg>', inPicture: 'blank'},
  'a drawing used again from a marked slot': {html: '<svg><use href="#drawing-in-private-slot"/></svg>', inPicture: 'blank'},
  'a form with a field called nodeType': {html: '<form data-private><input name="nodeType" hidden><div class="red"></div></form>', inPicture: 'blank'},
  'a marked drawing in a file of drawings': {html: '<svg><use href="/drawings.svg#private-file-drawing"/></svg>', inPicture: 'blank'},
  'a drawing that comes in a marked part once the copy is made': {
    html: '<svg><use href="#late-drawing"/><rect width="40" height="40" fill="url(#late-pattern)"/></svg>',
    inPicture: 'blank',
  },
  'a form in a marked slot, with a field called assignedSlot': {
    html: `<div><template shadowrootmode="open"><slot data-private></slot></template>
      <form><input name="assignedSlot" hidden><div class="red"></div></form></div>`,
    inPicture: 'blank',
  },
  'a picture in a frame, whose address is in the same words as a private one': {
    html: `<iframe srcdoc="<base href='/elsewhere/'><body style='margin: 0'><img src='private.svg' style='display: block; width: 40px; height: 40px'>"></iframe>
      <img data-private src="/private.svg">`,
    inPicture: 'blank',
  },
  'a drawing in a frame, whose file is in the same words as a private one': {
    html: `<iframe srcdoc="<base href='/elsewhere/'><body style='margin: 0'><svg style='display: block; width: 40px; height: 40px'><use href='private.svg#plot'/></svg>"></iframe>`,
    inPicture: 'blank',
  },
  'what a custom element makes again in its copy': {html: '<name-card name="Zoe"></name-card>', inPicture: 'blank'},
  'what an element from a registry of its own makes again in its copy': {html: '<div class="registry"></div>', inPicture: 'blank'},
  'what a picture adds once it has loaded': {
    html: `<img src="${Blank}" onload="const name = document.createElement('div'); name.className = 'name';
      name.style = 'position: absolute; inset: 0; background: red'; this.after(name)">`,
    inPicture: 'blank',
  },
  'what a picture with code of its own adds beside its copy': {html: `<img is="named-photo" src="${Blank}">`, inPicture: 'blank'},
};

/** Each has a red square of 12px beside something private: in the picture it's where it is on the page. */
const Neighbours: Record<string, string> = {
  'under words': '<div data-private>Words</div><i class="block"></i>',
  'under paragraphs': '<div data-private><p>Words</p><p>More words</p></div><i class="block"></i>',
  'after words': 'And <b data-private>some words</b> then <i></i>',
  'after words that go on to a second line': '<b data-private>Alongwordofitsown anotherlongwordofitsown</b> <i></i>',
  'after lines of their own': '<span data-private>One<br>Two<br>Three</span> <i></i>',
  "after a line break that isn't shown": '<span data-private>One<br hidden>Two</span> <i></i>',
  'after preformatted words with an empty line': '<pre><span data-private>One\n\nThree</span> <i></i></pre>',
  'under preformatted words with empty lines round them': '<pre><span data-private>\nTwo\n\n</span><i></i></pre>',
  'under a box that is moved up': '<br><div data-private style="margin-top: -10px"><canvas style="display: block"></canvas></div><i class="block"></i>',
  'beside a canvas': '<canvas data-private></canvas> <i></i>',
  'beside a linked picture': '<a data-private><canvas></canvas></a> <i></i>',
  'beside a button': '<button data-private>Words</button> <i></i>',
  'in a row that shares its room':
    '<div style="display: flex"><div data-private style="flex: 1">Averylongword</div><i></i><div style="flex: 1">It</div></div>',
  'in a table': '<table><tr><td data-private>Words</td><td><i></i></td></tr></table>',
  'under a cell of two columns': '<table><tr><td data-private colspan="2">Many words</td></tr><tr><td>A</td><td><i></i></td></tr></table>',
  'under the label of details': '<details open><summary data-private>Words</summary><i class="block"></i></details>',
  'under what a slot shows': '<div><template shadowrootmode="open"><slot data-private></slot></template>Words</div><i class="block"></i>',
};

const Page = `<!doctype html>
<meta charset="utf-8">
<style>
  body { height: 200vh; margin: 0; background: white; font: 10px/15px sans-serif; }
  .part { position: absolute; width: 40px; height: 40px; overflow: hidden; }
  .part :is(.red, canvas, video, iframe, img, svg) { display: block; width: 40px; height: 40px; border: 0; appearance: none; }
  .red { background: red; }
  .red-before { display: contents; }
  .red-before::before { content: ''; display: block; width: 40px; height: 40px; background: red; }
  .words { background: red; font-size: 40px; line-height: 40px; }
  .neighbour { position: absolute; width: 115px; }
  .neighbour i { display: inline-block; flex: none; width: 12px; height: 12px; background: red; }
  .neighbour .block { display: block; }
  .neighbour pre { margin: 0; }
  .neighbour canvas { width: 30px; height: 30px; }
  .definitions { position: absolute; width: 0; height: 0; }
  dialog { box-sizing: border-box; width: 100%; max-width: none; height: 100%; max-height: none; background: blue; }
</style>
<script type="importmap">{"imports": {"modern-screenshot": "/modern-screenshot.js"}}</script>
<svg class="definitions">
  <g id="shared-drawing"><rect width="40" height="40" fill="red"/></g>
  <g id="123"><rect width="40" height="40" fill="red"/></g>
  ${RedDrawing('private-drawing')}
</svg>
<div data-private><svg class="definitions"><g id="drawing-in-private-part"><rect width="40" height="40" fill="red"/></g></svg></div>
<div>
  <template shadowrootmode="open"><slot data-private></slot></template>
  <svg class="definitions"><g id="drawing-in-private-slot"><rect width="40" height="40" fill="red"/></g></svg>
</div>
<svg class="definitions outside"><g id="drawing-outside"><rect width="40" height="40" fill="red"/></g></svg>
<div data-private class="late"></div>
${Object.entries(Parts).map(([name, {html}], n) => `<div class="part" title="${name}" style="left: ${10 + (n % 15) * 50}px; top: ${10 + Math.floor(n / 15) * 50}px">${html}</div>`).join('\n')}
${Object.entries(Neighbours).map(([name, html], n) => `<div class="neighbour" title="${name}" style="left: ${10 + (n % 6) * 125}px; top: ${170 + Math.floor(n / 6) * 85}px">${html}</div>`).join('\n')}
<dialog>The report's own pop-up</dialog>
<script type="module">
  import {takePagePicture} from '/page-picture.js';
  const NameCard = class extends HTMLElement {
    static observedAttributes = ['name'];
    cloneNode = HTMLElement.prototype.cloneNode;
    attributeChangedCallback() {
      const fill = () => (this.innerHTML = '<div style="position: absolute; inset: 0; background: red"></div>');
      fill();
      queueMicrotask(fill);
    }
  };
  customElements.define('name-card', NameCard);
  const withRegistry = document.querySelector('.registry');
  // Not every browser has them yet.
  if ('customElementRegistry' in Element.prototype) {
    const customElementRegistry = new CustomElementRegistry();
    customElementRegistry.define('name-card', class extends NameCard {});
    withRegistry.attachShadow({mode: 'open', customElementRegistry}).innerHTML = '<name-card name="Zoe"></name-card>';
  }
  // Safari has no such pictures.
  customElements.define('named-photo', class extends HTMLImageElement {
    static observedAttributes = ['src'];
    attributeChangedCallback() {
      const name = document.createElement('div');
      name.className = 'name';
      name.style = 'position: absolute; inset: 0; background: red';
      this.after(name);
    }
  }, {extends: 'img'});
  // The library reads the page's styles once the copy is made: a drawing comes just then.
  const {styleSheets} = document;
  Object.defineProperty(document, 'styleSheets', {get: () => {
    document.querySelector('.late').innerHTML = '<svg class="definitions"><g id="late-drawing"><rect width="40" height="40" fill="red"/>'
      + '<pattern id="late-pattern" width="1" height="1"><rect width="40" height="40" fill="red"/></pattern></g></svg>';
    return styleSheets;
  }});
  const look = async () => {
    const picture = await takePagePicture(document.querySelector('dialog'));
    if (!picture) return null;
    const image = new Image();
    image.src = picture;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const scale = image.naturalWidth / innerWidth;
    const colour = (x, y) => {
      const [red, green, blue] = context.getImageData(x * scale, y * scale, 1, 1).data;
      // A video's red isn't quite the page's.
      return red > 240 && green < 40 && blue < 5 ? 'red' : red === 255 && green === 255 && blue === 255 ? 'blank' : [red, green, blue].join();
    };
    const parts = [...document.querySelectorAll('.part')].map(part => {
      const {left, top} = part.getBoundingClientRect();
      return [part.title, colour(left + 20, top + 20)];
    });
    const neighbours = [...document.querySelectorAll('.neighbour')].map(neighbour => {
      const {left, top, right, bottom} = neighbour.querySelector('i').getBoundingClientRect();
      const round = [[left - 3, top + 6], [right + 2, top + 6], [left + 6, top - 3], [left + 6, bottom + 2]];
      const inItsPlace = colour(left + 6, top + 6) === 'red' && round.every(([x, y]) => colour(x, y) !== 'red');
      return [neighbour.title, inItsPlace ? 'in its place' : 'moved'];
    });
    return Object.fromEntries([...parts, ...neighbours]);
  };
  const tell = result => fetch('/result', {method: 'POST', body: JSON.stringify(result)});
  try {
    for (const canvas of document.querySelectorAll('canvas')) {
      canvas.getContext('2d').fillStyle = 'red';
      canvas.getContext('2d').fillRect(0, 0, canvas.width, canvas.height);
    }
    document.documentElement.append(document.querySelector('.outside'));
    Object.preventExtensions(document.querySelector('.locked use'));
    if (document.readyState !== 'complete') await new Promise(done => addEventListener('load', done, {once: true}));
    const made = [document, withRegistry.shadowRoot].flatMap(root => [...(root?.querySelectorAll('name-card div, .name') ?? [])]);
    for (const part of made) part.setAttribute('data-private', '');
    document.querySelector('dialog').showModal();
    scrollTo(0, 5);
    const before = document.documentElement.outerHTML;
    const [picture, anotherAtOnce] = await Promise.all([look(), look()]);
    const [box, canvas] = document.querySelectorAll('.part > *');
    const place = box.parentNode;
    // The change is made by the canvas after the box, which is copied later.
    const lookWithLate = async change => {
      canvas.toDataURL = () => {
        change();
        return HTMLCanvasElement.prototype.toDataURL.call(canvas);
      };
      const picture = await look();
      delete canvas.toDataURL;
      place.append(box);
      box.removeAttribute('data-private');
      return picture;
    };
    const markedTooLate = await lookWithLate(() => box.setAttribute('data-private', ''));
    const movedTooLate = await lookWithLate(() => document.querySelector('iframe[data-private]').contentDocument.body.append(box));
    document.documentElement.setAttribute('data-private', '');
    const wholePageMarked = await look();
    document.documentElement.removeAttribute('data-private');
    // As the browser makes a <body> into a custom element.
    const AccountBody = class extends HTMLBodyElement {
      get [Symbol.toStringTag]() {
        return 'AccountBody';
      }
    };
    Object.setPrototypeOf(document.body, AccountBody.prototype);
    const bodyWithCode = await look();
    Object.setPrototypeOf(document.body, HTMLBodyElement.prototype);
    document.querySelector('.late').innerHTML = '';
    const pageAsItWas = document.documentElement.outerHTML === before && window.timesLoaded === 1
      && Object.hasOwn(document.querySelector('name-card'), 'cloneNode')
      && [...document.querySelectorAll('*')].every(part => part.cloneNode === Node.prototype.cloneNode);
    await tell({picture, anotherAtOnce, markedTooLate, movedTooLate, wholePageMarked, bodyWithCode, pageAsItWas});
  } catch (error) {
    await tell({error: String(error?.stack ?? error)});
  }
</script>`;

function findProgram(programs: string[]): string | undefined {
  const places = programs.flatMap(program => (program.startsWith('/') ? [program] : (process.env['PATH'] ?? '').split(delimiter).map(folder => join(folder, program))));
  return places.find(place => {
    try {
      accessSync(place, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

/** What the page says of its own pictures, opened in the browser without a window. */
async function askBrowser(program: string, options: (profile: string) => string[]): Promise<Record<string, unknown>> {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const files: Record<string, () => string> = {
    '/drawings.svg': () => Drawings,
    '/private.svg': () => Drawings.replaceAll('file-drawing', 'plot'),
    '/elsewhere/private.svg': () => '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    '/modern-screenshot.js': () => read('./node_modules/modern-screenshot/dist/index.mjs'),
    ...Object.fromEntries(
      ['page-picture', 'private-parts', 'feedback-report'].map(name => [
        `/${name}.js`,
        () => stripTypeScriptTypes(read(`./${name}.ts`)).replaceAll(/(from '\.\/[\w-]+)\.ts'/g, "$1.js'"),
      ]),
    ),
  };
  let answered: (answer: Record<string, unknown>) => void = () => {};
  const server = createServer((request, response) => {
    if (request.method === 'POST') {
      let body = '';
      request.on('data', chunk => (body += chunk)).on('end', () => answered(JSON.parse(body)));
      response.end();
      return;
    }
    const file = files[request.url ?? ''];
    response.setHeader('content-type', !file ? 'text/html' : request.url!.endsWith('.svg') ? 'image/svg+xml' : 'text/javascript');
    response.end(file ? file() : Page);
  });
  const profile = mkdtempSync(join(tmpdir(), 'web-parts-browser-'));
  onTestFinished(() => rmSync(profile, {recursive: true, force: true, maxRetries: 20, retryDelay: 250}));
  await new Promise<void>((listening, reject) => server.once('error', reject).listen(0, '127.0.0.1', listening));
  const browser = spawn(program, [...options(profile), `http://127.0.0.1:${(server.address() as AddressInfo).port}/`], {stdio: ['ignore', 'ignore', 'pipe']});
  let complaints = '';
  browser.stderr.on('data', chunk => (complaints = `${complaints}${chunk}`.slice(-2000)));
  const closed = new Promise<void>(done => browser.once('close', () => done()));
  // Sooner than the test's own limit, which would leave the browser running.
  let limit: NodeJS.Timeout | undefined;
  try {
    return await new Promise((resolve, reject) => {
      const giveUp = (what: string) => reject(new Error(`${what}\n${complaints}`));
      answered = resolve;
      limit = setTimeout(giveUp, 60_000, 'the page never answered');
      browser.once('error', reject);
      browser.once('exit', code => giveUp(`the browser closed before the page answered (${code})`));
    });
  } finally {
    clearTimeout(limit);
    browser.kill('SIGKILL');
    await closed;
    server.closeAllConnections();
    server.close();
  }
}

for (const {name, programs, options} of Browsers) {
  const program = findProgram(programs);
  test.skipIf(!program && !process.env['CI'])(`${name} leaves what is private out of a report's picture, and the page as it was`, {timeout: 90_000}, async () => {
    if (!program) throw new Error(`${name} isn't on this computer`);
    const picture = {
      ...Object.fromEntries(Object.entries(Parts).map(([name, {inPicture}]) => [name, inPicture])),
      ...Object.fromEntries(Object.keys(Neighbours).map(name => [name, 'in its place'])),
    };
    expect(await askBrowser(program, options)).toEqual({
      picture, anotherAtOnce: picture, markedTooLate: null, movedTooLate: null, wholePageMarked: null, bodyWithCode: null, pageAsItWas: true,
    });
  });
}
