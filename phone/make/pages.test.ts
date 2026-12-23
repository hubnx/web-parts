import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll, describe, expect, it} from 'vitest';
import {dressed, dressPages} from './pages.ts';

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
    dressPages(web, 'ios');
    expect(readFileSync(join(web, 'phone-edges.css'), 'utf8')).toContain('--edge-top: var(--safe-area-inset-top, env(safe-area-inset-top, 0px));');
    const now = Object.keys(files).filter(name => readFileSync(join(web, name), 'utf8') !== files[name as keyof typeof files]);
    expect(now).toEqual(['index.html', 'about/index.html']);
  });

  it('needs a first page, and none of the names the app’s own parts have', () => {
    expect(() => dressPages(web, 'ios')).toThrow(/^phone-edges\.css: /);
    rmSync(join(web, 'phone-edges.css'));
    expect(() => dressPages(web, 'ios')).toThrow(/^phone-bars\.js: /);
    rmSync(join(web, 'phone-bars.js'));
    writeFileSync(join(web, 'index.html'), 'nothing');
    expect(() => dressPages(web, 'ios')).toThrow(/first page/);
    for (const ours of ['phone-edges.css', 'phone-bars.js']) rmSync(join(web, ours));
    mkdirSync(join(web, 'plugins'));
    expect(() => dressPages(web, 'ios')).toThrow(/^plugins: /);
  });
});
