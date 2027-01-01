import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {afterAll, describe, expect, it} from 'vitest';
import type {PhoneApp} from '../settings.ts';
import {askWebView, updatePage} from './old-web-view.ts';
import {dressed, dressPages} from './pages.ts';

const app: PhoneApp = {
  slug: 'example', name: 'hubnx Example', version: '1.0.0', web: {command: 'pnpm build', folder: 'dist'}, icon: 'icon.png',
  background: {light: '#ffffff', dark: '#101418'}, oldest: {ios: '18.0', android: 26}, turns: true, reasons: {},
};

const page = (viewport = 'width=device-width, initial-scale=1', html = '<html lang="en">') =>
  `<!doctype html>\n${html}\n<head>\n<meta name="viewport" content="${viewport}" />\n<style>body{color:red}</style></head><body></body></html>`;

describe('a page on its way into the app', () => {
  it('carries the phone’s name, takes the whole screen and knows the phone’s edges', () => {
    const ready = dressed('index.html', page(), 'ios');
    expect(ready).toContain('<html data-phone="ios" lang="en">');
    expect(ready).toContain('content="width=device-width, initial-scale=1, viewport-fit=cover"');
    expect(ready).toContain('<link rel="stylesheet" href="/phone-edges.css"><script src="/phone-bars.js" defer></script><meta name="viewport"');
    expect(dressed('index.html', page(undefined, '<html>'), 'android')).toContain('<html data-phone="android">');
  });

  it('takes the whole screen however its viewport is written, and in every such tag', () => {
    const one = (tag: string) => dressed('index.html', `<html>${tag}</html>`, 'ios').replace(/^.*?<meta/, '<meta').replace('</html>', '');
    expect(one('<meta content="width=device-width" name="viewport">')).toBe('<meta content="width=device-width, viewport-fit=cover" name="viewport">');
    expect(one("<meta name=viewport content='viewport-fit=contain,width=device-width'/>")).toBe('<meta name=viewport content="width=device-width, viewport-fit=cover"/>');
    expect(one('<meta name="viewport" content="a=1"><meta name="viewport" content="b=2">')).toBe('<meta name="viewport" content="a=1, viewport-fit=cover"><meta name="viewport" content="b=2, viewport-fit=cover">');
    expect(one('<meta name="description" content="viewport"><meta name="viewport" content="a=1">')).toContain('<meta name="description" content="viewport"><link');
  });

  it('is dressed by its own tags, not by words that look like them', () => {
    const others = '<!-- <html><meta name="viewport" content="width=1"> -->\n<html data-title="a > b"><script>"<html><meta name=viewport content=width=1>"</script>';
    expect(dressed('index.html', `${others}<meta name="viewport" content="width=2"></html>`, 'ios'))
      .toBe(`${others.replace('<html data-title', '<html data-phone="ios" data-title')}<link rel="stylesheet" href="/phone-edges.css"><script src="/phone-bars.js" defer></script><meta name="viewport" content="width=2, viewport-fit=cover"></html>`);
  });

  it('is refused by name without either tag', () => {
    expect(() => dressed('about/index.html', '<html><head></head></html>', 'ios')).toThrow(/^about\/index\.html: .*viewport/);
    expect(() => dressed('about/index.html', '<!doctype html><title>About</title><meta name="viewport" content="width=device-width">', 'ios')).toThrow(/^about\/index\.html: .*<html>/);
  });
});

describe('a folder of web files', () => {
  const web = mkdtempSync(join(tmpdir(), 'phone-pages-'));
  afterAll(() => rmSync(web, {recursive: true, force: true}));
  const files = {'index.html': page(), 'about/index.html': page(), 'google1234.html': 'google-site-verification: google1234.html', 'words.txt': '<html>'};

  it('has every page dressed and nothing else touched', () => {
    mkdirSync(join(web, 'about'));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(web, name), text);
    dressPages(web, 'ios', app);
    expect(readFileSync(join(web, 'phone-edges.css'), 'utf8')).toContain('--edge-top: var(--safe-area-inset-top, env(safe-area-inset-top, 0px));');
    const rule = 'html[data-under-13] :is(input[type="email"], label:has(input[type="email"]), label:has(+ input[type="email"])) { display: none !important; }';
    const withRule = readdirSync(web, {recursive: true, withFileTypes: true}).filter(file =>
      file.isFile() && readFileSync(join(file.parentPath, file.name), 'utf8').includes(rule));
    expect(withRule.map(file => file.name)).toEqual(['phone-edges.css']);
    const now = Object.keys(files).filter(name => readFileSync(join(web, name), 'utf8') !== files[name as keyof typeof files]);
    expect(now).toEqual(['index.html', 'about/index.html']);
    // No page that names Android goes into an iPhone app.
    expect(readdirSync(web).sort()).toEqual(['about', 'google1234.html', 'index.html', 'phone-bars.js', 'phone-edges.css', 'words.txt']);
  });

  it('needs a first page, and none of the names the app’s own parts have', () => {
    expect(() => dressPages(web, 'ios', app)).toThrow(/^phone-edges\.css: /);
    rmSync(join(web, 'phone-edges.css'));
    expect(() => dressPages(web, 'ios', app)).toThrow(/^phone-bars\.js: /);
    rmSync(join(web, 'phone-bars.js'));
    writeFileSync(join(web, 'index.html'), 'nothing');
    expect(() => dressPages(web, 'ios', app)).toThrow(/first page/);
    for (const ours of ['phone-edges.css', 'phone-bars.js']) rmSync(join(web, ours));
    mkdirSync(join(web, 'plugins'));
    expect(() => dressPages(web, 'ios', app)).toThrow(/^plugins: /);
  });
});

describe('an Android phone whose web view is older than the pages need', () => {
  const agent = (android: string, chrome: string) =>
    `Mozilla/5.0 (Linux; Android ${android}; SH-01L; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/${chrome} Mobile Safari/537.36 com.hubnx.example/1.0.0`;

  const sentTo = (userAgent: string, webView?: number, from = page()) => {
    const went: string[] = [];
    const oldest = webView ? {...app.oldest, webView} : app.oldest;
    const marks = /<html([^>]*)>/.exec(from)![1]!.split(/[\s=]+/);
    const documentElement = {hasAttribute: (name: string) => marks.includes(name)};
    runInNewContext(askWebView({...app, oldest}), {navigator: {userAgent}, document: {documentElement}, location: {replace: (to: string) => went.push(to)}});
    return went;
  };

  it('is sent from any page to the one that says what to update, and no other is', () => {
    expect(sentTo(agent('9', '101.0.4951.61'))).toEqual(['/phone-update.html']);
    expect(sentTo(agent('9', '113.0.5672.136'))).toEqual(['/phone-update.html']);
    expect(sentTo(agent('9', '114.0.5735.130'))).toEqual([]);
    expect(sentTo(agent('16', '133.0.6943.137'), 134)).toEqual(['/phone-update.html']);
    expect(sentTo('Mozilla/5.0 (Linux; Android 9; no such words)')).toEqual([]);
  });

  it('stays on that page, which any other phone leaves for the app', () => {
    const from = updatePage(app);
    expect(from).toMatch(/<script src="\/phone-ask\.js"><\/script>[^]*<body>/);
    expect(sentTo(agent('9', '101.0.4951.61'), undefined, from)).toEqual([]);
    expect(sentTo(agent('9', '138.0.7204.179'), undefined, from)).toEqual(['/']);
    expect(sentTo('Mozilla/5.0 (Linux; Android 9; no such words)', undefined, from)).toEqual(['/']);
  });

  it('is told which of Google’s two parts to update, whatever the address says, in colours an app can’t change', () => {
    const page = updatePage(app);
    expect(updatePage({...app, background: {light: '#111111', dark: '#eeeeee'}})).toBe(page);
    const [, code] = /<script>([^]*)<\/script>/.exec(page)!;
    const read = (userAgent: string) => {
      const parts = [...page.matchAll(/<span>([^<]*)/g)].map(([, words]) => ({textContent: words}));
      const button = {href: /class="button" href="([^"]*)"/.exec(page)![1]};
      const found = {'.button': button, '[hidden]': {removeAttribute: () => parts.push({textContent: 'if Chrome is off'})}};
      runInNewContext(code!, {navigator: {userAgent}, document: {querySelectorAll: () => parts, querySelector: (which: keyof typeof found) => found[which]}});
      return [...parts.map(({textContent}) => textContent), button.href];
    };
    const [store, newer] = ['https://play.google.com/store/apps/details?id=', 'Android System WebView'];
    for (const old of ['8.1.0', '9']) expect(read(agent(old, '101.0.4951.61'))).toEqual(['Chrome', 'Chrome', 'if Chrome is off', `${store}com.android.chrome`]);
    for (const later of ['10', '13']) expect(read(agent(later, '101.0.4951.61'))).toEqual([newer, newer, `${store}com.google.android.webview`]);
    expect(page).toMatch(/<p hidden>If Chrome is switched off on your phone, update <a href="[^"]*=com\.google\.android\.webview">/);
    expect(page).not.toContain('location');
  });

  it('stops an app that carries ONNX Runtime when no page shows its notices', () => {
    const web = mkdtempSync(join(tmpdir(), 'phone-pages-'));
    writeFileSync(join(web, 'index.html'), page());
    expect(() => dressPages(web, 'android', {...app, models: true})).toThrow(/^models: ONNX Runtime goes into this app, and no page shows its notices/);
    for (const shell of ['phone-edges.css', 'phone-bars.js']) rmSync(join(web, shell));
    dressPages(web, 'ios', {...app, models: true});
    rmSync(web, {recursive: true});
  });

  it('is asked before all else on each of the app’s pages', () => {
    const web = mkdtempSync(join(tmpdir(), 'phone-pages-'));
    writeFileSync(join(web, 'index.html'), page());
    dressPages(web, 'android', app);
    const read = (name: string) => readFileSync(join(web, name), 'utf8');
    expect(read('index.html')).toMatch(/<head>\s*<script src="\/phone-ask\.js"><\/script><link/);
    expect([read('phone-ask.js'), read('phone-update.html')]).toEqual([askWebView(app), updatePage(app)]);
    expect(dressed('index.html', page(), 'ios')).not.toContain('phone-ask');
    for (const ours of ['phone-ask.js', 'phone-update.html']) {
      for (const shell of ['phone-edges.css', 'phone-bars.js']) rmSync(join(web, shell));
      expect(() => dressPages(web, 'android', app)).toThrow(`${ours}: `);
      dressPages(web, 'ios', app);
      rmSync(join(web, ours));
    }
    rmSync(web, {recursive: true});
  });
});
