// What an app's licenses page (../licenses.ts) says of this package: MIT, Apache and the rest ask for their notices
// wherever their code goes, and a package without its own stops an app's build.

import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterAll, beforeAll, expect, it} from 'vitest';
import {renderLicenses, shippedPackages} from '../licenses.ts';
import {dressed} from './make/pages.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const app = mkdtempSync(join(tmpdir(), 'phone-licenses-'));
beforeAll(() => {
  mkdirSync(join(app, 'node_modules', '@hubnx'), {recursive: true});
  symlinkSync(here, join(app, 'node_modules', '@hubnx', 'phone'));
});
afterAll(() => rmSync(app, {recursive: true, force: true}));

it('names what goes into an app, and none of the tools that make it', () => {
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

it('shows ONNX Runtime’s notices only in an Android app whose settings say models, never on an iPhone', () => {
  const modelsNotices = readFileSync(join(here, 'NOTICES-models.md'), 'utf8');
  expect(modelsNotices).toContain('ONNX Runtime, copyright Microsoft Corporation, MIT');
  expect(modelsNotices).toContain('Permission is hereby granted, free of charge');
  expect(modelsNotices.trimEnd().split('\n').at(-1)).toBe("<!-- ONNX Runtime's own list of others' work follows here -->");

  const listed = shippedPackages([join(app, 'node_modules/@hubnx/phone/phone.ts')], {buildFolder: app});
  const own = {name: '@hubnx/phone', license: 'MIT', text: readFileSync(join(here, 'NOTICES.md'), 'utf8')};
  const page = `<!doctype html><html><meta name="viewport" content="width=device-width">${renderLicenses(listed, [own])}</html>`;

  const androidWith = dressed('licenses/index.html', page, 'android', {models: true});
  const androidWithout = dressed('licenses/index.html', page, 'android', {models: false});
  const iPhoneWith = dressed('licenses/index.html', page, 'ios', {models: true});

  expect(androidWith).toContain('ONNX Runtime, copyright Microsoft Corporation, MIT');
  expect(androidWith).toContain('Permission is hereby granted, free of charge');
  expect(androidWith.indexOf('END OF TERMS AND CONDITIONS')).toBeLessThan(androidWith.indexOf('ONNX Runtime, copyright Microsoft Corporation, MIT'));
  expect(androidWithout).not.toContain('ONNX Runtime');
  expect(iPhoneWith).not.toContain('ONNX Runtime');
  expect(iPhoneWith).not.toMatch(/android/i);

  // Even if `shippedPackages` already picked up NOTICES-models.md from node_modules/@hubnx/phone, only Android with models keeps it (once).
  const both = {...own, notices: [readFileSync(join(here, 'NOTICES-models.md'), 'utf8').trim(), readFileSync(join(here, 'NOTICES.md'), 'utf8').trim()], version: '0.1.0'};
  const bundledPage = `<!doctype html><html><meta name="viewport" content="width=device-width">${renderLicenses([...listed, both])}</html>`;
  const bundledWith = dressed('licenses/index.html', bundledPage, 'android', {models: true});
  expect(bundledWith.split('ONNX Runtime, copyright Microsoft Corporation, MIT')).toHaveLength(2);
  expect(bundledWith.indexOf('END OF TERMS AND CONDITIONS')).toBeLessThan(bundledWith.indexOf('ONNX Runtime, copyright Microsoft Corporation, MIT'));
  expect(dressed('licenses/index.html', bundledPage, 'android', {models: false})).not.toContain('ONNX Runtime');
  expect(dressed('licenses/index.html', bundledPage, 'ios', {models: true})).not.toContain('ONNX Runtime');
});
