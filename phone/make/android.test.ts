// Makes a real project from the installed Capacitor's own template, so a new version whose files moved fails here first.

import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import type {PhoneApp} from '../settings.ts';
import {fillBundle, makeAndroidProject, pagesOf} from './android.ts';
import {png} from './png-for-tests.ts';

// Capacitor's own command makes each project: 15 seconds on a busy computer.
vi.setConfig({testTimeout: 60_000});

const app: PhoneApp = {
  slug: 'example',
  name: 'Example',
  version: '2.3.4',
  web: {command: 'true', folder: 'dist'},
  icon: 'icon.png',
  background: {light: '#ffffff', dark: '#101418'},
  oldest: {ios: '18.0', android: 28},
  turns: false,
  reasons: {location: 'Example shows where you stand.'},
  opens: ['pdf', 'image'],
};
const pages = {
  'licenses/index.html': '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><ul class="license-list"><li><details><summary><strong>@hubnx/phone</strong></summary></details></li></ul></html>',
  'index.html': '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head></html>',
  'about/index.html': '<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>About</title></head></html>',
  'assets/main.js': 'const key = "a map key";',
};

const folder = mkdtempSync(join(tmpdir(), 'phone-android-'));
afterAll(() => rmSync(folder, {recursive: true, force: true}));

const put = (place: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(place, name)), {recursive: true});
    writeFileSync(join(place, name), text);
  }
};

function made(settings: PhoneApp, name: string): {work: string; read: (file: string) => string} {
  const builds = join(folder, name);
  mkdirSync(builds);
  const work = makeAndroidProject({app: settings, folder, web: join(folder, 'dist'), builds, build: 412});
  return {work, read: file => readFileSync(join(work, 'android', file), 'utf8')};
}

beforeAll(() => {
  // Android's tools would leave out a name with a dot before it, and an app has no use for one.
  put(join(folder, 'dist'), {...pages, '.well-known/assetlinks.json': '[]'});
  writeFileSync(join(folder, 'icon.png'), png({colour: [47, 69, 184]}));
});

describe('the Android project', () => {
  it.each([true, false])('includes Play Age Signals in every project (models %s)', models => {
    const {read} = made({...app, models, reasons: {}, opens: []}, `age-${models}`);
    expect(read('app/build.gradle').split("implementation 'com.google.android.play:age-signals:0.0.6'")).toHaveLength(2);
    expect(JSON.parse(read('app/src/main/assets/capacitor.config.json')).loggingBehavior).toBe('none');
    expect(read('app/src/main/assets/capacitor.plugins.json')).toContain('com.hubnx.phone.AgePlugin');
    const age = read('app/src/main/java/com/hubnx/phone/AgePlugin.java');
    expect(age).toContain('@CapacitorPlugin(name = "Age")');
    expect(age).toMatch(/@Override\s+protected void handleOnResume\(\)[^]*?manager\.getApplicableAgeFeatures/);
    expect(age).toMatch(/@PluginMethod\s+public void group\(PluginCall call\)/);
    expect(age).toMatch(/void load\(\)[^]*?Files\.readAllBytes[^]*?catch \(Exception unavailable\) \{\s*kept = new Kept\(null, true\)/);
    expect(age).toMatch(/void group\(PluginCall call\) \{\s*if \(kept\.value\(\) != null\) \{\s*resolve\(call, kept\.value\(\)\);\s*return;/);
    expect(age).toContain('getNoBackupFilesDir()');
    expect(age).toContain('ApplicableAgeFeature.MANDATORY_SHARING');
  });

  it('lets the page join the first Play question before resume or read its result afterwards', () => {
    const age = made(app, 'age-start').read('app/src/main/java/com/hubnx/phone/AgePlugin.java');
    const load = age.slice(age.indexOf('void load()'), age.indexOf('void handleOnResume()'));
    expect(load).toContain('if (!"com.android.vending".equals(context.getPackageManager().getInstallerPackageName(context.getPackageName()))) return;');
    expect(load).toMatch(/if \(pending == null \|\| pending\.answer\.getTask\(\)\.isComplete\(\)\) pending = new Question\(\);\s+question = pending;/);
    expect(age).toContain('final TaskCompletionSource<String> answer = new TaskCompletionSource<>();');
    expect(age).toMatch(/void group\([^]*?if \(question == null\) \{\s+call\.resolve\(\);\s+return;/);
    expect(age).toContain('question.answer.getTask().addOnCompleteListener');
    expect(age).toContain('current.answer.setResult(value)');
  });

  it('passes the Play check to a replacement activity, including a gap between activities', () => {
    const age = made(app, 'age-turn').read('app/src/main/java/com/hubnx/phone/AgePlugin.java');
    expect(age).toContain('private static Question pending;');
    expect(age).toMatch(/boolean started = current\.screen != null;\s+current\.screen = new WeakReference<>\(getActivity\(\)\);\s+if \(started\) return;/);
    expect(age).toMatch(/MANDATORY_SHARING[^]*?var activity = current\.screen\.get\(\);[^]*?activity\.isDestroyed\(\)[^]*?current\.screen = null;\s+return;[^]*?ask\(manager, activity\)/);
    expect(age).toContain('setActivity(activity)');
  });

  it('asks for the whole site by default and adds just the named paths to the same verified filter', () => {
    const file = 'app/src/main/AndroidManifest.xml';
    const usual = made(app, 'all-links').read(file);
    const host = '                <data android:scheme="https" android:host="example.hubnx.com" />';
    expect(usual.match(/android:autoVerify="true"/g)).toHaveLength(1);
    expect(usual).toContain(`${host}
            </intent-filter>`);
    const links = ['/', '/about/', '/about', '/song/*'];
    const named = made({...app, links}, 'named-links').read(file);
    expect(named).toBe(usual.replace(host, `${host}
                <data android:path="/" />
                <data android:path="/about/" />
                <data android:path="/about" />
                <data android:pathPrefix="/song/" />`));
    if (process.platform === 'darwin') execFileSync('xmllint', ['--noout', '-'], {input: named});
  });

  it('leaves Open with and Share alone when no site links open the app', () => {
    const file = 'app/src/main/AndroidManifest.xml';
    const usual = made(app, 'with-links').read(file);
    const verified = /\n +<intent-filter android:autoVerify="true">[^]*?<\/intent-filter>\n/;
    expect(usual).toMatch(verified);
    expect(usual).toContain('android:scheme="content"');
    expect(usual).toContain('android.intent.action.SEND');
    const none = made({...app, links: []}, 'no-links').read(file);
    expect(none).toBe(usual.replace(verified, ''));
  });

  it.each(['/feedback/', '/feedback', '/assets/', '/About/'])('stops when the app has no page for %s', link => {
    expect(() => made({...app, links: ['/about/', link]}, `missing${link.replaceAll('/', '-')}`)).toThrow(`"${link}"`);
  });

  it('needs index.html for a link to the first page', () => {
    const web = join(folder, 'without-index');
    put(web, {'about/index.html': pages['about/index.html']});
    const making = {app: {...app, links: ['/']}, folder, web, builds: join(folder, 'missing-root'), build: 412};
    expect(() => makeAndroidProject(making)).toThrow(/links: "\/".*index\.html/);
  });

  it('carries the app’s settings and our own parts', () => {
    const {work, read} = made(app, 'whole');
    const gradle = read('app/build.gradle');
    for (const line of ['namespace = "com.hubnx.phone"', 'applicationId "com.hubnx.example"', 'versionCode 412', 'versionName "2.3.4"']) expect(gradle).toContain(line);
    expect(read('variables.gradle')).toContain('minSdkVersion = 28');

    const manifest = read('app/src/main/AndroidManifest.xml');
    expect(manifest).toContain('android:name=".PageActivity"');
    expect(manifest).toContain('<data android:scheme="https" android:host="example.hubnx.com" />');
    expect(manifest).toContain('ACCESS_FINE_LOCATION');
    // What a shared file is read through (SharingPlugin.java), as the template has it.
    expect(manifest).toContain('android:authorities="${applicationId}.fileprovider"');
    expect(read('app/src/main/res/xml/file_paths.xml')).toMatch(/<cache-path [^>]*path="\."/);
    expect(JSON.parse(read('app/src/main/assets/capacitor.config.json'))).toMatchObject({appId: 'com.hubnx.example', appendUserAgent: 'com.hubnx.example/2.3.4', server: {hostname: 'example.hubnx.com'}, plugins: {SystemBars: {insetsHandling: 'css'}, CapacitorCookies: {disabled: true}, CapacitorHttp: {disabled: true}}});
    expect(JSON.parse(read('app/src/main/assets/capacitor.plugins.json')).map(({classpath}: {classpath: string}) => classpath)).toEqual(['com.hubnx.phone.SharingPlugin', 'com.hubnx.phone.KeepingPlugin', 'com.hubnx.phone.AgePlugin', 'com.hubnx.phone.OpeningPlugin']);
    const keeping = read('app/src/main/java/com/hubnx/phone/KeepingPlugin.java');
    expect(keeping).toContain('@CapacitorPlugin(name = "Keeping")');
    expect(keeping).toContain('getFilesDir()');
    expect(keeping).toContain('FileChannel.open(part.toPath(), StandardOpenOption.WRITE)');
    expect(keeping).not.toContain('FileOutputStream');
    expect(keeping).toContain('force(true)');
    expect(keeping).toContain('StandardOpenOption.READ');
    expect(keeping).toContain('StandardCopyOption.ATOMIC_MOVE');
    expect(keeping).toContain('.put("size", file.length())');
    expect(keeping).toContain('if (inside == null) throw new IOException');
    expect(read('app/src/main/java/com/hubnx/phone/OpeningPlugin.java')).toContain('.put("size", copy.length())');
    for (const method of ['begin', 'add', 'end', 'drop', 'list', 'open', 'remove']) {
      expect(keeping).toMatch(new RegExp(`@PluginMethod\\s+public void ${method}\\(PluginCall call\\)`));
    }
    const kinds = String.raw`<data android:mimeType="application/pdf" />\s*<data android:mimeType="image/\*" />\s*</intent-filter>`;
    expect(manifest).toMatch(new RegExp(String.raw`action.VIEW" />\s*<category android:name="android.intent.category.DEFAULT" />\s*<data android:scheme="content" />\s*${kinds}`));
    expect(manifest).toMatch(new RegExp(String.raw`action.SEND" />\s*<category android:name="android.intent.category.DEFAULT" />\s*${kinds}`));
    if (process.platform === 'darwin') execFileSync('xmllint', ['--noout', '-'], {input: manifest});
    expect(read('app/src/main/java/com/hubnx/phone/PageActivity.java')).toContain('class PageActivity');

    // All that Gradle needs is in the folder, with no way back to the packages it came from.
    expect(read('capacitor.settings.gradle')).toContain("new File('../capacitor-android')");
    expect(existsSync(join(work, 'capacitor-android', 'build.gradle'))).toBe(true);
    expect(read('gradle/wrapper/gradle-wrapper.properties')).toMatch(/gradle-8\.14\.3-bin\.zip\ndistributionSha256Sum=[0-9a-f]{64}\n/);
  });

  it('shows the app’s own colours and icon, and none of the template’s pictures', () => {
    const {work, read} = made(app, 'looks');
    expect(read('app/src/main/res/values/colors.xml')).toContain('<color name="icon_edge">#2f45b8</color>');
    expect(read('app/src/main/res/values-night/colors.xml')).toContain('<color name="page">#101418</color>');
    expect(read('app/src/main/res/values/bools.xml')).toContain('<bool name="turns">false</bool>');
    expect(read('app/src/main/res/values-sw600dp/bools.xml')).toContain('<bool name="turns">true</bool>');
    const pictures = readdirSync(join(work, 'android', 'app', 'src', 'main', 'res'), {recursive: true, encoding: 'utf8'}).filter(name => name.endsWith('.png'));
    expect(pictures).toEqual(['drawable-nodpi/icon.png']);
    const launcher = read('app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml');
    expect(launcher).toBe(`<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/icon_edge" />
    <foreground>
        <inset android:inset="16.67%">
            <bitmap android:src="@drawable/icon" android:gravity="fill" android:mipMap="true" />
        </inset>
    </foreground>
</adaptive-icon>
`);
    if (process.platform === 'darwin') execFileSync('xmllint', ['--noout', '-'], {input: launcher});
  });

  it('adds a monochrome layer to the adaptive icon when iconShape is set', () => {
    const shape = png({width: 1024, kind: 6, colour: [255, 255, 255], alpha: 0, last: [255, 255, 255, 255]});
    writeFileSync(join(folder, 'shape.png'), shape);
    const {work, read} = made({...app, iconShape: 'shape.png'}, 'monochrome');
    const pictures = readdirSync(join(work, 'android', 'app', 'src', 'main', 'res'), {recursive: true, encoding: 'utf8'}).filter(name => name.endsWith('.png')).sort();
    expect(pictures).toEqual(['drawable-nodpi/icon.png', 'drawable-nodpi/icon_shape.png']);
    expect(readFileSync(join(work, 'android', 'app', 'src', 'main', 'res', 'drawable-nodpi', 'icon_shape.png')).equals(shape)).toBe(true);
    const launcher = read('app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml');
    expect(launcher).toBe(`<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/icon_edge" />
    <foreground>
        <inset android:inset="16.67%">
            <bitmap android:src="@drawable/icon" android:gravity="fill" android:mipMap="true" />
        </inset>
    </foreground>
    <monochrome>
        <inset android:inset="16.67%">
            <bitmap android:src="@drawable/icon_shape" android:gravity="fill" android:mipMap="true" />
        </inset>
    </monochrome>
</adaptive-icon>
`);
    if (process.platform === 'darwin') execFileSync('xmllint', ['--noout', '-'], {input: launcher});
  });

  it('refuses an iconShape that is missing, not a 1024 PNG, or solid at its corner', () => {
    writeFileSync(join(folder, 'not-a-png.png'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    writeFileSync(join(folder, 'small-shape.png'), png({width: 512, kind: 6, colour: [255, 255, 255], alpha: 0}));
    writeFileSync(join(folder, 'solid-rgb.png'), png({width: 1024, kind: 2, colour: [255, 255, 255]}));
    writeFileSync(join(folder, 'solid-rgba.png'), png({width: 1024, kind: 6, colour: [255, 255, 255], alpha: 255}));
    writeFileSync(join(folder, 'empty.png'), png({width: 1024, kind: 6, colour: [255, 255, 255], alpha: 0}));
    for (const [file, reason] of [
      ['empty.png', 'nothing to see'],
      ['missing-shape.png', 'there is no such file'],
      ['not-a-png.png', 'not a whole PNG'],
      ['small-shape.png', '512 × 512'],
      ['solid-rgb.png', 'not transparent'],
      ['solid-rgba.png', 'not transparent'],
    ] as const) {
      expect(() => made({...app, iconShape: file}, `bad-${file}`)).toThrow(new RegExp(`iconShape: ${file.replace('.', '\\.')}: .*${reason}`));
    }
  });

  it('takes Android’s own picture of the icon, and the color at its corner, where the app has one', () => {
    const own = png({width: 1024, colour: [12, 108, 179]});
    writeFileSync(join(folder, 'android.png'), own);
    const {work, read} = made({...app, iconAndroid: 'android.png'}, 'own-icon');
    expect(readFileSync(join(work, 'android', 'app', 'src', 'main', 'res', 'drawable-nodpi', 'icon.png')).equals(own)).toBe(true);
    expect(read('app/src/main/res/values/colors.xml')).toContain('<color name="icon_edge">#0c6cb3</color>');
    expect(made(app, 'same-icon').read('app/src/main/res/values/colors.xml')).toContain('<color name="icon_edge">#2f45b8</color>');
  });

  it('keeps the usual store name when the app has another at Apple', () => {
    const {work, read} = made({...app, appleName: 'phone'}, 'apple-named');
    expect(read('app/build.gradle')).toContain('applicationId "com.hubnx.example"');
    expect(JSON.parse(read('app/src/main/assets/capacitor.config.json'))).toMatchObject({appId: 'com.hubnx.example', appendUserAgent: 'com.hubnx.example/2.3.4'});
    expect(existsSync(join(work, 'android', 'app', 'src', 'main', 'assets', 'public', 'built-as-com.hubnx.example-2.3.4-412'))).toBe(true);
  });

  it('asks for nothing an app gives no reason for', () => {
    const {work, read} = made({...app, reasons: {}, opens: []}, 'plain');
    expect(read('app/src/main/AndroidManifest.xml')).not.toMatch(/LOCATION|mimeType/);
    expect(read('app/src/main/assets/capacitor.plugins.json')).toContain('com.hubnx.phone.KeepingPlugin');
    expect(read('app/src/main/assets/capacitor.plugins.json')).not.toContain('Opening');
    expect(read('app/build.gradle')).not.toContain('onnxruntime');
    expect(read('app/src/main/assets/capacitor.plugins.json')).not.toContain('Models');
    expect(existsSync(join(work, 'android', 'app', 'src', 'main', 'java', 'com', 'hubnx', 'phone', 'ModelsPlugin.java'))).toBe(false);
  });

  it('adds ONNX Runtime and ModelsPlugin only when the settings ask for models', () => {
    const {work, read} = made({...app, models: true}, 'with-models');
    const dep = "implementation 'com.microsoft.onnxruntime:onnxruntime-android:1.28.0'";
    expect(read('app/build.gradle').split(dep)).toHaveLength(2);
    expect(JSON.parse(read('app/src/main/assets/capacitor.plugins.json')).map(({classpath}: {classpath: string}) => classpath)).toContain('com.hubnx.phone.ModelsPlugin');
    const java = read('app/src/main/java/com/hubnx/phone/ModelsPlugin.java');
    expect(java).toContain('@CapacitorPlugin(name = "Models")');
    for (const method of ['open', 'run', 'close']) {
      expect(java).toMatch(new RegExp(`@PluginMethod\\s+public void ${method}\\(PluginCall call\\)`));
    }
    expect(existsSync(join(work, 'android', 'app', 'src', 'main', 'java', 'com', 'hubnx', 'phone', 'ModelsPlugin.java'))).toBe(true);
  });

  // An Intel or AMD computer doesn't show this fault, nor does a phone simulated on one: only an ARM processor lacks the step.
  it('opens a model without the joined step that ONNX Runtime 1.28.0 has no code for on a phone', () => {
    const {read} = made({...app, models: true}, 'arm-models');
    expect(read('app/build.gradle')).toContain('onnxruntime-android:1.28.0');
    const java = read('app/src/main/java/com/hubnx/phone/ModelsPlugin.java');
    expect(java).toContain('options.addConfigEntry("optimization.disable_specified_optimizers", "GeluFusionL2")');
    expect(java).toMatch(/refused\.getCode\(\) != OrtException\.OrtErrorCode\.ORT_NOT_IMPLEMENTED\) throw refused;[^}]+return openSession\(env, path, OrtSession\.SessionOptions\.OptLevel\.BASIC_OPT\)/);
  });

  it('leaves with every web file empty, and gets them back once it is built', () => {
    const {work} = made(app, 'filled');
    const inside = join(work, 'android', 'app', 'src', 'main', 'assets', 'public');
    for (const name of Object.keys(pages)) expect(statSync(join(inside, name)).size).toBe(0);
    // Nor are the pages anywhere else in what goes to the builder.
    expect(execFileSync('grep', ['-rl', '--exclude-dir=node_modules', 'a map key', work, '.'], {cwd: folder, encoding: 'utf8'}).trim().split('\n').filter(name => name.startsWith(work))).toEqual([]);

    // What Gradle would leave: the assets under base/assets, in a zip.
    const [built, bundle, stage] = [join(folder, 'built.aab'), join(folder, 'whole.aab'), join(folder, 'stage')];
    const pack = () => (rmSync(built, {force: true}), execFileSync('zip', ['-q', '-r', '-D', built, 'base'], {cwd: stage}));
    const others = ['phone-edges.css', 'phone-bars.js', 'phone-ask.js', 'phone-update.html', 'cordova.js', 'cordova_plugins.js', 'built-as-com.hubnx.example-2.3.4-411'];
    put(stage, Object.fromEntries([...Object.keys(pages), ...others].map(name => [`base/assets/public/${name}`, ''])));
    pack();
    const waiting = pagesOf(join(folder, 'filled'));
    expect(() => fillBundle(waiting, built, bundle)).toThrow(/another project: built-as-com\.hubnx\.example-2\.3\.4-412, built-as-com\.hubnx\.example-2\.3\.4-411$/);
    expect(existsSync(bundle)).toBe(false);

    put(stage, {'base/assets/public/built-as-com.hubnx.example-2.3.4-412': ''});
    rmSync(join(stage, 'base', 'assets', 'public', 'built-as-com.hubnx.example-2.3.4-411'));
    pack();
    fillBundle(waiting, built, bundle);
    expect(execFileSync('unzip', ['-p', bundle, 'base/assets/public/assets/main.js'], {encoding: 'utf8'})).toBe(pages['assets/main.js']);
    expect(execFileSync('unzip', ['-p', bundle, 'base/assets/public/about/index.html'], {encoding: 'utf8'})).toContain('<html data-phone="android">');
    // Google Play's own check refuses a folder's entry.
    expect(execFileSync('unzip', ['-Z1', bundle], {encoding: 'utf8'})).not.toMatch(/\/$/m);
  });
});
