import {spawnSync} from 'node:child_process';
import {copyFileSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, expect, test} from 'vitest';

/** What an app's release check hears from release-commit.sh, tried on a small repository with its own remote. */
let folder: string;
let copy: string;

function git(...args: string[]): string {
  const result = spawnSync('git', ['-C', copy, ...args], {encoding: 'utf8'});
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}
const check = () => spawnSync('sh', [join(copy, 'release-commit.sh')], {encoding: 'utf8'});
const save = (message: string) => git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qam', message);

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'web-parts-release-'));
  copy = join(folder, 'copy');
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', join(folder, 'remote')]);
  spawnSync('git', ['init', '-q', '-b', 'main', copy]);
  copyFileSync(new URL('./release-commit.sh', import.meta.url), join(copy, 'release-commit.sh'));
  copyFileSync(new URL('./.gitignore', import.meta.url), join(copy, '.gitignore'));
  git('add', '.');
  save('first');
  git('remote', 'add', 'origin', join(folder, 'remote'));
  git('push', '-q', 'origin', 'main');
});
afterEach(() => rmSync(folder, {recursive: true, force: true}));

test('a clean, pushed copy: its commit, for the release to name', () => {
  const result = check();
  expect(result).toMatchObject({status: 0, stdout: `${git('rev-parse', '--short', 'HEAD')}\n`, stderr: ''});
});

test("Finder's own file doesn't stop a release", () => {
  writeFileSync(join(copy, '.DS_Store'), '');
  expect(check().status).toBe(0);
});

test('a changed file, or one in no commit, is refused by name, even where git is set to hide such files', () => {
  git('config', 'status.showUntrackedFiles', 'no');
  writeFileSync(join(copy, 'popup.ts'), 'export {};\n');
  const result = check();
  expect(result).toMatchObject({status: 1, stdout: ''});
  expect(result.stderr).toMatch(/^WEB_PARTS_NOT_CLEAN: .*\n\?\? popup\.ts\n$/);
});

test('a commit that was never pushed is refused', () => {
  writeFileSync(join(copy, 'release-commit.sh'), `${spawnSync('cat', [join(copy, 'release-commit.sh')], {encoding: 'utf8'}).stdout}\n`);
  save('not pushed');
  const result = check();
  expect(result).toMatchObject({status: 1, stdout: ''});
  expect(result.stderr).toMatch(/^WEB_PARTS_NOT_PUSHED: /);
});

test("a git hook's own repository in the environment changes nothing", () => {
  const result = spawnSync('sh', [join(copy, 'release-commit.sh')], {encoding: 'utf8', env: {...process.env, GIT_DIR: join(folder, 'remote')}});
  expect(result).toMatchObject({status: 0, stdout: `${git('rev-parse', '--short', 'HEAD')}\n`});
});
