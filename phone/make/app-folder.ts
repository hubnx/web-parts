// The app's own folder: its settings, the commit it stands at, its web files, and where its builds go.

import {spawnSync} from 'node:child_process';
import {existsSync, lstatSync, mkdirSync, readFileSync, statSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {problemsIn, type PhoneApp} from '../settings.ts';
import {iconProblem} from './png.ts';
import {answerOf} from './run-tool.ts';

export const SettingsFile = 'phone.config.ts';

/** Why a setting's picture in `folder` fails `iconProblem`, in words that name both, or null when it passes. */
export function pictureProblem(folder: string, setting: 'icon' | 'iconAndroid' | 'iconShape', file: string): string | null {
  const path = join(folder, file);
  const found = lstatSync(path, {throwIfNoEntry: false});
  // A link is in the commit, but what it leads to may not be.
  const wrong = found?.isSymbolicLink() ? 'it is a link, not the picture itself' : found?.isFile() ? iconProblem(readFileSync(path), setting === 'iconShape' ? 'shape' : 'icon') : 'there is no such file';
  return wrong ? `${setting}: ${file}: ${wrong}` : null;
}

/** The app's settings, or an error that names everything wrong with them. */
export async function readSettings(folder: string): Promise<PhoneApp> {
  const file = join(folder, SettingsFile);
  if (!existsSync(file)) throw new Error(`${SettingsFile}: this folder has none (${folder})`);
  const app = (await import(pathToFileURL(file).href) as {default: PhoneApp}).default;
  const problems = problemsIn(app);
  for (const setting of ['icon', 'iconAndroid', 'iconShape'] as const) {
    const file = app[setting];
    const wrong = file === undefined && setting !== 'icon' ? null : pictureProblem(folder, setting, file ?? '');
    if (wrong) problems.push(wrong);
  }
  if (problems.length) throw new Error(`${SettingsFile}:\n${problems.map(problem => `  ${problem}`).join('\n')}`);
  return app;
}

export type Commit = {id: string; build: number};

/**
 * The commit the folder stands at, and its place in the history, which is the build's number: the stores take a new
 * build only with a higher one. A folder with changes in no commit is refused, since nobody could make that build again;
 * so is one where git knows nothing of the `files` a build takes by name: ignored, say.
 */
export function committed(folder: string, files: readonly string[] = []): Commit {
  const changes = answerOf('git', ['status', '--porcelain', '--untracked-files=all'], folder);
  const unknown = files.filter(file => spawnSync('git', ['--literal-pathspecs', 'ls-files', '--error-unmatch', '--', file], {cwd: folder}).status !== 0);
  if (changes || unknown.length) throw new Error(`These are in no commit, so this build could never be made again:\n${[changes, ...unknown].filter(Boolean).join('\n')}`);
  if (answerOf('git', ['rev-parse', '--is-shallow-repository'], folder) === 'true') {
    throw new Error('This clone has only part of the history, so its count of commits is no build number.');
  }
  return {id: answerOf('git', ['rev-parse', 'HEAD'], folder), build: Number(answerOf('git', ['rev-list', '--count', 'HEAD'], folder))};
}

/** Runs the app's own build, and returns the folder its web files are in. */
export function makeWebFiles(app: PhoneApp, folder: string): string {
  // A disk's clock may run a little behind.
  const began = Date.now() - 1000;
  const {status} = spawnSync(app.web.command, {cwd: folder, shell: true, stdio: 'inherit'});
  if (status !== 0) throw new Error(`"${app.web.command}" ended with ${status}`);
  const web = join(folder, app.web.folder);
  // The time the file came to be there, whatever time it says of itself: an older build's isn't this commit's.
  const index = statSync(join(web, 'index.html'), {throwIfNoEntry: false});
  if (!index || index.ctimeMs < began) throw new Error(`"${app.web.command}" left no new index.html in ${app.web.folder}`);
  return web;
}

/** Where the native projects and builds go: `local/phone` in the app's folder, which git must be told to ignore. */
export function buildsFolder(folder: string): string {
  const builds = join(folder, 'local', 'phone');
  mkdirSync(builds, {recursive: true});
  if (spawnSync('git', ['check-ignore', '-q', builds], {cwd: folder}).status !== 0) {
    throw new Error('local/phone holds what the tools make: add local/ to .gitignore first.');
  }
  return builds;
}

/** This package's own files. */
export const shellFile = (name: string): string => fileURLToPath(new URL(`../${name}`, import.meta.url));

/** The node_modules folder with Capacitor's packages: the app's, where this package is installed beside them, or our own. */
export function packagesFolder(): string {
  for (let folder = shellFile('.'); ; folder = dirname(folder)) {
    const packages = join(folder, 'node_modules');
    if (existsSync(join(packages, '@capacitor', 'cli'))) return packages;
    if (folder === dirname(folder)) throw new Error("Capacitor isn't installed beside @hubnx/phone: run pnpm install with Node 24, since pnpm leaves its command out on an old one.");
  }
}
