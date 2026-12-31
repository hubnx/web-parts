// What both phones' projects begin with: Capacitor's own template, made afresh from an app's settings and its web files.

import {cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {basename, join} from 'node:path';
import type {PhoneApp} from '../settings.ts';
import {packagesFolder} from './app-folder.ts';
import {dressPages, type Phone} from './pages.ts';
import {answerOf} from './run-tool.ts';

/** An app's settings and folder, its built web files, where builds go, and the build's number. */
export type Making = {app: PhoneApp; folder: string; web: string; builds: string; build: number};

/** Two parts of Capacitor's own that every app gets, and that would give a page's script the site's cookies. */
const LeftOut = {CapacitorCookies: {disabled: true}, CapacitorHttp: {disabled: true}};

/** Makes the project in `builds` and returns its folder. Nothing in it is edited by hand or kept: the settings are the source. */
export function startProject({app, web, builds}: Making, phone: Phone, config: {plugins?: object}, more: readonly string[] = []): string {
  const work = join(builds, phone);
  const packages = packagesFolder();
  rmSync(work, {recursive: true, force: true});
  mkdirSync(work, {recursive: true});
  symlinkSync(packages, join(work, 'node_modules'));
  // Links followed, since what comes next is written into the copy. A web server's own files, `.well-known` say, stay behind:
  // they mean nothing in an app, and Android's tools leave out any name that starts with a dot.
  cpSync(web, join(work, 'www'), {recursive: true, dereference: true, filter: from => from === web || !basename(from).startsWith('.')});
  dressPages(join(work, 'www'), phone, app);
  const versionOf = (name: string) => (JSON.parse(readFileSync(join(packages, name, 'package.json'), 'utf8')) as {version: string}).version;
  const dependencies = Object.fromEntries(['@capacitor/core', `@capacitor/${phone}`].map(name => [name, versionOf(name)]));
  writeFileSync(join(work, 'package.json'), JSON.stringify({name: app.slug, private: true, dependencies}, null, 2));
  // Even a debug build must keep the age group out of Capacitor's log of plugin replies.
  writeFileSync(join(work, 'capacitor.config.json'), JSON.stringify({...config, loggingBehavior: 'none', plugins: {...config.plugins, ...LeftOut}}, null, 2));
  answerOf(process.execPath, [join(packages, '@capacitor', 'cli', 'bin', 'capacitor'), 'add', phone, ...more], work);
  return work;
}
