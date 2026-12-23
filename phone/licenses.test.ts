// What an app's licenses page (../licenses.ts) says of this package: MIT, Apache and the rest ask for their notices
// wherever their code goes, and a package without its own stops an app's build.

import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterAll, expect, it} from 'vitest';
import {shippedPackages} from '../licenses.ts';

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
  const notices = readFileSync(join(here, 'THIRD-PARTY-NOTICES.md'), 'utf8');
  for (const words of ['Apache Cordova', 'AndroidX', 'END OF TERMS AND CONDITIONS']) expect(notices).toContain(words);
});
