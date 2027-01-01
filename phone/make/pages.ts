// What each page of the site gets on its way into the app, and never on the site: the mark that tells its styles and
// scripts where they are, the whole of the screen, the edges the phone keeps for its clock and its home bar, and a script
// that has that clock follow the page's look.

import {cpSync, existsSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {PhoneApp} from '../settings.ts';
import {shellFile} from './app-folder.ts';
import {xmlText} from './edit.ts';
import {AskFile, askWebView, UpdateFile, updatePage} from './old-web-view.ts';

export type Phone = 'ios' | 'android';

/** Files beside the pages, since a page may forbid styles and scripts written into it. */
export const EdgesFile = 'phone-edges.css';
const BarsFile = 'phone-bars.js';
/** Android's older web views give their own edges wrong, so there Capacitor says them in a variable, which goes first. */
const Edges = `:root {
${['top', 'right', 'bottom', 'left'].map(side => `  --edge-${side}: var(--safe-area-inset-${side}, env(safe-area-inset-${side}, 0px));`).join('\n')}
}
html[data-under-13] :is(input[type="email"], label:has(input[type="email"]), label:has(+ input[type="email"])) { display: none !important; }
`;
/** Names the app's own parts have at the top of the web files. Capacitor takes a site's own away without a word. */
const Taken = [EdgesFile, BarsFile, 'plugins', 'cordova.js', 'cordova_plugins.js'];
const TakenOnAndroid = [AskFile, UpdateFile];

/** The tags a page is dressed by. A comment, a script or a style may hold words that look like one, and is passed over whole. */
const Tags = /<!--[^]*?-->|<(script|style)\b[^]*?<\/\1\s*>|<(html|meta)((?:\s(?:"[^"]*"|'[^']*'|[^'">])*)?)>/gi;
const NamesViewport = /\sname\s*=\s*(["']?)viewport\1(?=[\s/]|$)/i;
const Content = /(\scontent\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;

/**
 * What a licenses page (../../licenses.ts) says of parts an Android app alone has: its own package, and the rows of NOTICES.md
 * that say so. An iPhone app has none of them, and Apple wants no other phone named in one (App Store rule 2.3.10).
 */
const AndroidAlone = /<li><details><summary><strong>@capacitor\/android<\/strong>[^]*?<\/details><\/li>\r?\n?|^\|.*\| Android apps \|\r?\n/gm;
const ShellNotices = /(<li><details><summary><strong>@hubnx\/phone<\/strong>[^]*?)(<\/details><\/li>)/;

const htmlText = (words: string) => xmlText(words).replaceAll('"', '&quot;').replaceAll("'", '&#39;');
/** Its name is none that `shippedPackages` takes for a notice: a site ships this shell too, without ONNX Runtime for Android. */
const modelsNotice = () => `<pre class="license-text">${htmlText(readFileSync(shellFile('models-notices.md'), 'utf8').trim())}</pre>`;

function dressLicenses(page: string, phone: Phone, models: boolean): string {
  if (!page.includes('<ul class="license-list">')) return page;
  if (phone === 'ios') return page.replace(AndroidAlone, '');
  return models ? page.replace(ShellNotices, (_, before: string, after: string) => `${before}${modelsNotice()}${after}`) : page;
}

/** The viewport's settings, taking the whole screen whatever they said of it before. */
const wholeScreen = (settings: string) =>
  [...settings.split(/[,;]/).map(setting => setting.trim()).filter(setting => setting && !/^viewport-fit\b/i.test(setting)), 'viewport-fit=cover'].join(', ');

/** One page, dressed for the app. Text that is no page (a search engine's proof, say) stays as it is. */
export function dressed(name: string, page: string, phone: Phone, {models = false}: Pick<PhoneApp, 'models'> = {}): string {
  let [marked, fitted] = [false, false];
  const ready = dressLicenses(page, phone, models).replace(Tags, (tag: string, _: unknown, kind: string | undefined, attributes = '') => {
    if (kind?.toLowerCase() === 'html') {
      marked = true;
      return `<html data-phone="${phone}"${attributes}>`;
    }
    if (!NamesViewport.test(attributes) || !Content.test(attributes)) return tag;
    const ask = phone === 'android' ? `<script src="/${AskFile}"></script>` : '';
    const link = fitted ? '' : `${ask}<link rel="stylesheet" href="/${EdgesFile}"><script src="/${BarsFile}" defer></script>`;
    fitted = true;
    return `${link}<meta${attributes.replace(Content, (_: string, before: string, ...values: string[]) => `${before}"${wholeScreen(values.slice(0, 3).find(value => value !== undefined)!)}"`)}>`;
  });
  if (!marked && !fitted && !/<!doctype html/i.test(page)) return page;
  if (!marked) throw new Error(`${name}: a page needs its <html> tag`);
  if (!fitted) throw new Error(`${name}: a page needs <meta name="viewport" content="width=device-width, initial-scale=1">`);
  return ready;
}

/** Dresses every page in a folder of web files. */
export function dressPages(web: string, phone: Phone, app: PhoneApp): void {
  const taken = phone === 'android' ? [...Taken, ...TakenOnAndroid] : Taken;
  for (const name of taken) if (existsSync(join(web, name))) throw new Error(`${name}: a part of the phone app has this name, so a web file can't`);
  writeFileSync(join(web, EdgesFile), Edges);
  cpSync(shellFile('bars.js'), join(web, BarsFile));
  const notice = phone === 'android' && app.models ? modelsNotice() : null;
  let isNoticeShown = false;
  const pages = new Set<string>();
  for (const name of readdirSync(web, {recursive: true, encoding: 'utf8'})) {
    if (!name.endsWith('.html')) continue;
    pages.add(name);
    const page = readFileSync(join(web, name), 'utf8');
    const ready = dressed(name, page, phone, app);
    if (notice && ready.includes(notice)) isNoticeShown = true;
    if (ready !== page) writeFileSync(join(web, name), ready);
    else if (name === 'index.html') throw new Error('index.html: the first page needs an <html> tag');
  }
  // A missing page opens the first page instead. Only a wildcard leaves routing to that page.
  for (const link of app.links ?? []) {
    if (link.endsWith('/*')) continue;
    const file = join(link.slice(1), 'index.html');
    if (!pages.has(file)) throw new Error(`links: "${link}" needs ${file} in the web files`);
  }
  if (notice && !isNoticeShown) throw new Error('models: ONNX Runtime goes into this app, and no page shows its notices: the licenses page (licenses.ts) has to list @hubnx/phone');
  if (phone !== 'android') return;
  writeFileSync(join(web, AskFile), askWebView(app));
  // After the app's own pages, since it is dressed as none of them: it asks by itself, and wants nothing else of the shell's.
  writeFileSync(join(web, UpdateFile), updatePage(app));
}
