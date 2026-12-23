// What an app's licenses page (../licenses.ts) says of this package: MIT, Apache and the rest ask for their notices
// wherever their code goes, and a package without its own stops an app's build.

import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterAll, expect, it} from 'vitest';
import {renderLicenses, shippedPackages} from '../licenses.ts';
import {dressed} from './make/pages.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const app = mkdtempSync(join(tmpdir(), 'phone-licenses-'));
afterAll(() => rmSync(app, {recursive: true, force: true}));

it('names what goes into an app, and none of the tools that make it', () => {
  mkdirSync(join(app, 'node_modules', '@hubnx'), {recursive: true});
  symlinkSync(here, join(app, 'node_modules', '@hubnx', 'phone'));
  const listed = shippedPackages([join(app, 'node_modules/@hubnx/phone/phone.ts')], {buildFolder: app});
  expect(listed.map(({name}) => name)).toEqual(['@capacitor/android', '@capacitor/core', '@capacitor/ios', 'tslib']);
});

it('has its own license beside it, and the notices of what comes with Capacitor', () => {
  expect(readFileSync(join(here, 'LICENSE'), 'utf8')).toBe(readFileSync(join(here, '..', 'LICENSE'), 'utf8'));
  const notices = readFileSync(join(here, 'NOTICES.md'), 'utf8');
  for (const words of ['Apache Cordova', 'AndroidX', 'END OF TERMS AND CONDITIONS']) expect(notices).toContain(words);
});

it('says on an iPhone nothing of what an Android app alone has', () => {
  const listed = shippedPackages([join(app, 'node_modules/@hubnx/phone/phone.ts')], {buildFolder: app});
  const own = {name: '@hubnx/phone', license: 'MIT', text: readFileSync(join(here, 'NOTICES.md'), 'utf8')};
  const page = `<!doctype html><html><meta name="viewport" content="width=device-width">${renderLicenses(listed, [own])}</html>`;
  const [iPhone, android] = [dressed('licenses/index.html', page, 'ios'), dressed('licenses/index.html', page, 'android')];
  expect(iPhone).not.toMatch(/android/i);
  for (const words of ['@capacitor/ios', '@capacitor/core', 'tslib', '@hubnx/phone', '| Every app |', 'END OF TERMS AND CONDITIONS']) expect(iPhone).toContain(words);
  expect(iPhone.match(/<li>/g)).toHaveLength(listed.length);
  for (const words of ['@capacitor/android', 'AndroidX', 'JetBrains', 'ListenableFuture', 'JSpecify']) expect(android).toContain(words);
  // Another page may have such a line of its own.
  const other = '<!doctype html><html><meta name="viewport" content="width=device-width"><pre>\n| Mine | Android apps |\n</pre></html>';
  expect(dressed('index.html', other, 'ios')).toContain('| Mine | Android apps |');
});

it('says them of an app alone: a site that has web-parts carries none of it', () => {
  const root = join(app, 'node_modules', '@hubnx', 'web-parts');
  cpSync(join(here, '..'), root, {recursive: true, filter: from => !/node_modules|\.git/.test(from)});
  const [webParts] = shippedPackages([join(root, 'html.ts')], {buildFolder: app});
  expect(webParts!.notices).toEqual([readFileSync(join(here, 'LICENSE'), 'utf8').trim()]);
});
