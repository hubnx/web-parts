// The commands as an app runs them, in a small app of its own, with a builder that does nothing but pack.

import {execFileSync, spawnSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {png} from './png-for-tests.ts';

// Each command is a program of its own: a second or two here, and more on a busy machine than the five a test is given.
vi.setConfig({testTimeout: 60_000});

const app = mkdtempSync(join(tmpdir(), 'phone-command-'));
afterAll(() => rmSync(app, {recursive: true, force: true}));
const run = fileURLToPath(new URL('./run.mjs', import.meta.url));
const phone = (...words: string[]) => {
  const {status, stdout, stderr} = spawnSync(process.execPath, [run, ...words], {cwd: app, encoding: 'utf8'});
  return {status, said: `${stdout}${stderr}`};
};
const git = (...words: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...words], {cwd: app, encoding: 'utf8'}).trim();

beforeAll(() => {
  mkdirSync(join(app, 'node_modules', '@hubnx'), {recursive: true});
  symlinkSync(fileURLToPath(new URL('..', import.meta.url)), join(app, 'node_modules', '@hubnx', 'phone'));
  mkdirSync(join(app, 'web'));
  writeFileSync(join(app, 'web', 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head></html>');
  writeFileSync(join(app, 'icon.png'), png({width: 1024}));
  writeFileSync(join(app, '.gitignore'), 'node_modules\nlocal\ndist\n');
  writeFileSync(join(app, 'phone.config.ts'), `import type {PhoneApp} from '@hubnx/phone/settings';
export default {
  slug: 'example', name: 'Example', version: '1.0.0', web: {command: 'rm -rf dist && cp -R web dist', folder: 'dist'}, icon: 'icon.png',
  background: {light: '#ffffff', dark: '#000000'}, oldest: {ios: '18.0', android: 26}, turns: true, reasons: {},
} satisfies PhoneApp;
`);
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'One');
});

describe('phone', () => {
  it('says what it can do when asked for anything else', () => {
    for (const words of [[], ['toString'], ['ios', 'now'], ['android', '--by'], ['android', 'by', 'me']]) expect(phone(...words)).toMatchObject({status: 2, said: expect.stringContaining('phone android')});
  });

  it('makes the app for Android from a commit, and names it', () => {
    // The project's own assets, in the place where Gradle leaves the app.
    const pack = 'mkdir -p base android/app/build/outputs/bundle/release && cp -R android/app/src/main/assets base/ && zip -q -r android/app/build/outputs/bundle/release/app-release.aab base';
    const {status, said} = phone('android', '--by', pack);
    expect(said).toContain(`Example 1.0.0 (1) for Android, from ${git('rev-parse', 'HEAD')}: local/phone/example-1.0.0-1.aab`);
    expect(status).toBe(0);
    expect(execFileSync('unzip', ['-p', join(app, 'local', 'phone', 'example-1.0.0-1.aab'), 'base/assets/public/index.html'], {encoding: 'utf8'})).toContain('data-phone="android"');
  });

  it('says why a build failed, in the builder’s own words', () => {
    expect(phone('android', '--by', 'echo "error: no Java here"; exit 1')).toMatchObject({status: 1, said: expect.stringContaining('error: no Java here')});
    expect(phone('android', '--by', 'true')).toMatchObject({status: 1, said: expect.stringContaining('left no android/app')});
  });

  it('refuses changes that are in no commit, and settings that can’t be', () => {
    cpSync(join(app, 'web', 'index.html'), join(app, 'web', 'more.html'));
    expect(phone('android', '--by', 'true')).toMatchObject({status: 1, said: expect.stringMatching(/in no commit[^]*web\/more\.html/)});
    rmSync(join(app, 'web', 'more.html'));
    const settings = readFileSync(join(app, 'phone.config.ts'), 'utf8');
    writeFileSync(join(app, 'phone.config.ts'), settings.replace("'1.0.0'", "'one'").replace("'icon.png'", "'none.png', iconAndroid: 'small.png', iconShape: 'none-shape.png'"));
    writeFileSync(join(app, 'small.png'), png({width: 512}));
    expect(phone('android')).toMatchObject({status: 1, said: expect.stringMatching(/version: three numbers[^]*none\.png: there is no such file[^]*iconAndroid: small\.png: it is 512 × 512[^]*iconShape: none-shape\.png: there is no such file/)});
    rmSync(join(app, 'small.png'));
    writeFileSync(join(app, 'phone.config.ts'), settings);
  });

  it('refuses what git leaves out: an ignored icon, and web files from an older build', async () => {
    const settings = readFileSync(join(app, 'phone.config.ts'), 'utf8');
    const commit = (text: string) => (writeFileSync(join(app, 'phone.config.ts'), text), git('commit', '-q', '-a', '-m', 'Settings'));
    writeFileSync(join(app, 'local', 'mine.png'), png({width: 1024}));
    commit(settings.replace("'icon.png'", "'local/mine.png'"));
    expect(phone('android', '--by', 'true')).toMatchObject({status: 1, said: expect.stringMatching(/in no commit[^]*local\/mine\.png/)});
    commit(settings.replace("icon: 'icon.png'", "icon: 'icon.png', iconAndroid: 'local/mine.png'"));
    expect(phone('android', '--by', 'true')).toMatchObject({status: 1, said: expect.stringMatching(/in no commit[^]*local\/mine\.png/)});
    writeFileSync(join(app, 'local', 'shape.png'), png({width: 1024, kind: 6, colour: [255, 255, 255], alpha: 0, last: [255, 255, 255, 255]}));
    commit(settings.replace("icon: 'icon.png'", "icon: 'icon.png', iconShape: 'local/shape.png'"));
    expect(phone('android', '--by', 'true')).toMatchObject({status: 1, said: expect.stringMatching(/in no commit[^]*local\/shape\.png/)});
    // Git takes a name for a pattern unless told not to: the first of these is ignored, and the second, which fits it, is in the commit.
    for (const name of ['icon[1].png', 'icon1.png']) writeFileSync(join(app, name), png({width: 1024}));
    writeFileSync(join(app, '.git', 'info', 'exclude'), 'icon\\[1\\].png\n');
    git('add', 'icon1.png');
    commit(settings.replace("'icon.png'", "'icon[1].png'"));
    expect(phone('android', '--by', 'true')).toMatchObject({status: 1, said: expect.stringMatching(/in no commit[^]*icon\[1\]\.png/)});
    symlinkSync(join('local', 'mine.png'), join(app, 'linked.png'));
    git('add', 'linked.png');
    commit(settings.replace("'icon.png'", "'linked.png'"));
    expect(phone('android', '--by', 'true')).toMatchObject({status: 1, said: expect.stringContaining('icon: linked.png: it is a link')});
    commit(settings.replace('rm -rf dist && cp -R web dist', 'true'));
    // Older than the second a disk's clock is given.
    await new Promise(done => setTimeout(done, 1200));
    expect(phone('android', '--by', 'true')).toMatchObject({status: 1, said: expect.stringContaining('left no new index.html in dist')});
    commit(settings);
  });

  it('never writes into the site’s own files, though its web files be links to them', () => {
    const settings = readFileSync(join(app, 'phone.config.ts'), 'utf8');
    writeFileSync(join(app, 'phone.config.ts'), settings.replace('cp -R web dist', 'mkdir dist && ln -s ../web/index.html dist/index.html'));
    git('commit', '-q', '-a', '-m', 'Links');
    phone('android', '--by', 'true');
    expect(readFileSync(join(app, 'web', 'index.html'), 'utf8')).not.toContain('data-phone');
  });
});
