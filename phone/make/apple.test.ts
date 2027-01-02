// Makes a real project from the installed Capacitor's own template, so a new version whose files moved fails here first.

import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import type {PhoneApp} from '../settings.ts';
import {appleColour, applePlist} from './apple-files.ts';
import {makeAppleProject} from './apple.ts';
import {change} from './edit.ts';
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
  oldest: {ios: '18.0', android: 26},
  turns: true,
  reasons: {location: 'Example shows where you & your friends stand.', photos: 'Example adds the pictures you save.', camera: 'Example takes the pictures you add.', microphone: 'Example hears the films you add.'},
  signsIn: true,
  notices: true,
  opens: ['pdf', 'image'],
};

const folder = mkdtempSync(join(tmpdir(), 'phone-shell-'));
afterAll(() => rmSync(folder, {recursive: true, force: true}));

function made(settings: PhoneApp, name: string): (file: string) => string {
  const builds = join(folder, name);
  mkdirSync(builds);
  const project = makeAppleProject({app: settings, folder, web: join(folder, 'dist'), builds, build: 412});
  return file => readFileSync(join(project, file), 'utf8');
}

beforeAll(() => {
  mkdirSync(join(folder, 'dist', 'about'), {recursive: true});
  const page = (title: string) => `<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>${title}</title></head></html>`;
  writeFileSync(join(folder, 'dist', 'index.html'), page('Example'));
  writeFileSync(join(folder, 'dist', 'about', 'index.html'), page('About'));
  writeFileSync(join(folder, 'icon.png'), 'the icon');
});

describe('the iPhone project', () => {
  it.each([true, false])('includes Declared Age Range with or without the other entitlements (enabled %s)', enabled => {
    const read = made(enabled ? app : {...app, signsIn: false, notices: false, links: [], reasons: {}}, `age-${enabled}`);
    expect(read('App/App.entitlements')).toMatch(/<key>com\.apple\.developer\.declared-age-range<\/key>\s*<true\/>/);
    expect(read('App.xcodeproj/project.pbxproj').split('\n').filter(line => line.includes('Age.swift'))).toHaveLength(4);
    expect(read('App/SceneDelegate.swift')).toContain('name: "phoneCheck"');
    expect(read('App/SceneDelegate.swift')).toMatch(/override func viewDidAppear\([^}]*AgePlugin\.start\(in: self\)/);
    expect(JSON.parse(read('App/capacitor.config.json'))).toMatchObject({loggingBehavior: 'none', packageClassList: expect.arrayContaining(['AgePlugin'])});
    const age = read('App/Age.swift');
    expect(age).toContain('class AgePlugin');
    expect(age).toContain('isExcludedFromBackup = true');
    expect(age).toContain('#available(iOS 26.2, *)');
    expect(age).toContain('isEligibleForAgeFeatures');
    expect(age).toContain('requestAgeRange(ageGates: 13, 16, 18, in:');
    expect(age).toContain('@objc func group(_ call: CAPPluginCall)');
    const group = age.slice(age.indexOf('@objc func group'));
    expect(group).toContain('guard #available(iOS 26.2, *) else { return call.resolve() }');
    expect(group).toMatch(/var value = Self\.kept\.value\s+if value == nil \{\s+if Self\.answer == nil \{\s+await withCheckedContinuation \{ Self\.waiting\.append\(\$0\) \}/);
    expect(age).toMatch(/func start\([^]*?answer = Task \{[^]*?waiting\.forEach \{ \$0\.resume\(\) \}\s+waiting\.removeAll\(\)/);
    expect(group).toMatch(/value = await Self\.answer\?\.value\s+\}\s+guard let value, value != Self\.declined/);
    expect(age).toMatch(/override func load\(\)[^]*?Self\.kept\.value == "under-13"[^}]*signOut\(\)/);
    expect(age).toContain('if value == "under-13" { signOut() }');
    expect(age).toContain('Site.session.configuration.httpCookieStorage');
    expect(age).toContain('store.deleteCookie(cookie)');
    expect(age).toContain('unregisterForRemoteNotifications()');
    expect(age).toContain('removeAllDeliveredNotifications()');
  });

  it.each([true, false])('leaves the choice of pages to the site unless links is empty (signsIn %s)', signsIn => {
    const settings = {...app, signsIn};
    const file = 'App/App.entitlements';
    const usual = made(settings, `all-links-${signsIn}`)(file);
    const named = made({...settings, links: ['/about/', '/song/*']}, `named-links-${signsIn}`)(file);
    expect(named).toBe(usual);
    const domains = '\t<key>com.apple.developer.associated-domains</key>\n\t<array>\n';
    const links = '\t\t<string>applinks:example.hubnx.com</string>\n';
    const credentials = '\t\t<string>webcredentials:example.hubnx.com</string>\n';
    expect(usual).toContain(domains + links + (signsIn ? credentials : '') + '\t</array>\n');
    const none = made({...settings, links: []}, `no-links-${signsIn}`)(file);
    expect(none).toBe(usual.replace(signsIn ? links : domains + links + '\t</array>\n', ''));
  });

  it('stops when the app has no page for a link', () => {
    expect(() => made({...app, links: ['/feedback/']}, 'missing')).toThrow('/feedback/');
  });

  it('carries the app’s settings, its web files and our own parts', () => {
    const read = made(app, 'whole');
    const project = read('App.xcodeproj/project.pbxproj');
    expect(project.match(/MARKETING_VERSION = 2\.3\.4;/g)).toHaveLength(2);
    expect(project.match(/CURRENT_PROJECT_VERSION = 412;/g)).toHaveLength(2);
    expect(project.match(/IPHONEOS_DEPLOYMENT_TARGET = 18\.0;/g)).toHaveLength(4);
    expect(project.match(/PRODUCT_BUNDLE_IDENTIFIER = com\.hubnx\.example;/g)).toHaveLength(2);

    const plist = read('App/Info.plist');
    expect(plist).toContain('<string>Example shows where you &amp; your friends stand.</string>');
    expect(plist).toMatch(/<key>NSPhotoLibraryAddUsageDescription<\/key>\s*<string>Example adds the pictures you save\.<\/string>/);
    expect(plist).toMatch(/<key>NSCameraUsageDescription<\/key>\s*<string>Example takes/);
    expect(plist).toMatch(/<key>NSMicrophoneUsageDescription<\/key>\s*<string>Example hears/);
    expect(read('App/public/phone-edges.css')).not.toContain('img');
    expect(plist).toMatch(/<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
    expect(plist).toMatch(/<key>LSItemContentTypes<\/key>\s*<array>\s*<string>com\.adobe\.pdf<\/string>\s*<string>public\.image<\/string>\s*<\/array>/);
    expect(plist).toMatch(/<key>LSSupportsOpeningDocumentsInPlace<\/key>\s*<false\/>/);
    if (process.platform === 'darwin') execFileSync('plutil', ['-lint', '-s', '-'], {input: plist});
    for (const name of ['CFBundleDisplayName', 'CFBundleName']) expect(plist).toMatch(new RegExp(`<key>${name}</key>\\s*<string>Example</string>`));

    expect(read('App/SceneDelegate.swift')).toContain('PageViewController()');
    expect(read('App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')).toBe('the icon');
    expect(read('App/public/about/index.html')).toMatch(/<html data-phone="ios">.*About/);
    expect(read('App/App.entitlements').match(/<string>.*:.*(?=<)/g)).toEqual(['<string>applinks:example.hubnx.com', '<string>webcredentials:example.hubnx.com']);
    expect(project.match(/CODE_SIGN_ENTITLEMENTS = App\/App\.entitlements;/g)).toHaveLength(2);
    expect(project.split('\n').filter(line => line.includes('Position.swift'))).toHaveLength(4);
    expect(read('App/Position.swift')).toContain('class PositionPlugin');
    for (const file of ['Request.swift', 'Keeping.swift', 'SignIn.swift']) expect(project.split('\n').filter(line => line.includes(file))).toHaveLength(4);
    const keeping = read('App/Keeping.swift');
    expect(keeping).toContain('class KeepingPlugin');
    expect(keeping).toContain('.applicationSupportDirectory');
    expect(keeping).toContain('synchronize()');
    expect(keeping).toContain('Darwin.rename(from, to) == 0 ? 0 : errno');
    expect(keeping).toContain('Darwin.fsync');
    expect(keeping).toContain('"size": size');
    expect(read('App/Opening.swift')).toMatch(/let size = .*\.fileSizeKey.*\n.*notifyListeners\("file".*"size": size/);
    expect(keeping).toContain('"drop"');
    expect(keeping).toContain('@objc func drop(_ call: CAPPluginCall)');
    expect(JSON.parse(read('App/capacitor.config.json'))).toMatchObject({appId: 'com.hubnx.example', appendUserAgent: 'com.hubnx.example/2.3.4', packageClassList: ['RequestPlugin', 'SharingPlugin', 'KeepingPlugin', 'AgePlugin', 'PositionPlugin', 'SignInPlugin', 'NoticesPlugin', 'OpeningPlugin'], plugins: {CapacitorCookies: {disabled: true}, CapacitorHttp: {disabled: true}}});
    expect(read('App/Notices.swift')).toContain('extension AppDelegate');
    expect(read('App/AppDelegate.swift')).toContain('class AppDelegate');
    expect(read('App/App.entitlements')).toMatch(/<key>aps-environment<\/key>\s*<string>production<\/string>\s*<\/dict>/);
  });

  it('asks for nothing an app gives no reason for, and has none of its code', () => {
    const read = made({...app, reasons: {}, signsIn: false, notices: false, opens: []}, 'plain');
    expect(read('App/Info.plist')).not.toMatch(/UsageDescription|Document/);
    expect(read('App/public/phone-edges.css')).toMatch(/--edge-top.*img \{ -webkit-touch-callout: none; \}/s);
    expect(read('App.xcodeproj/project.pbxproj')).not.toMatch(/Position|SignIn|Notices|Opening/);
    expect(read('App/App.entitlements')).not.toMatch(/aps|webcredentials/);
    expect(JSON.parse(read('App/capacitor.config.json'))).toMatchObject({packageClassList: ['RequestPlugin', 'SharingPlugin', 'KeepingPlugin', 'AgePlugin']});
  });

  it('uses the app’s own Apple name when set, while keeping its site', () => {
    const read = made({...app, appleName: 'phone'}, 'named');
    expect(read('App.xcodeproj/project.pbxproj').match(/PRODUCT_BUNDLE_IDENTIFIER = com\.hubnx\.example\.phone;/g)).toHaveLength(2);
    expect(JSON.parse(read('App/capacitor.config.json'))).toMatchObject({appId: 'com.hubnx.example.phone', appendUserAgent: 'com.hubnx.example.phone/2.3.4'});
    expect(read('App/App.entitlements').match(/<string>.*:.*(?=<)/g)).toEqual(['<string>applinks:example.hubnx.com', '<string>webcredentials:example.hubnx.com']);
  });

  it('stays upright on a phone that shouldn’t turn, and still turns on an iPad', () => {
    const plist = made({...app, turns: false}, 'upright')('App/Info.plist');
    const [phone, tablet] = [...plist.matchAll(/<key>UISupportedInterfaceOrientations(?:~ipad)?<\/key>\s*<array>([^]*?)<\/array>/g)].map(([, list]) => list!.match(/<string>/g)!.length);
    expect([phone, tablet]).toEqual([1, 4]);
  });

  it('never changes when iconShape or iconAndroid is set', () => {
    writeFileSync(join(folder, 'shape.png'), 'the shape');
    writeFileSync(join(folder, 'android.png'), png({width: 1024, colour: [1, 2, 3]}));
    const build = (settings: PhoneApp, name: string) => {
      const builds = join(folder, name);
      mkdirSync(builds);
      const project = makeAppleProject({app: settings, folder, web: join(folder, 'dist'), builds, build: 412});
      return Object.fromEntries(
        readdirSync(project, {recursive: true, encoding: 'utf8'})
          .filter(file => statSync(join(project, file)).isFile())
          .sort()
          .map(file => [file, readFileSync(join(project, file))]),
      );
    };
    const without = build(app, 'no-shape');
    const withShape = build({...app, iconShape: 'shape.png', iconAndroid: 'android.png'}, 'with-shape');
    expect(Object.keys(withShape).length).toBeGreaterThan(0);
    expect(Object.keys(withShape)).toEqual(Object.keys(without));
    for (const file of Object.keys(without)) expect(withShape[file]!.equals(without[file]!), file).toBe(true);
  });
});

describe('a change to one of Capacitor’s files', () => {
  it('stops when the words have moved', () => {
    expect(() => applePlist('<plist></plist>', app)).toThrow(/Info\.plist: "<string>armv7<\/string>" is there 0 times, not 1/);
    expect(() => change('a file', 'one one', 'one', 'two')).toThrow(/2 times, not 1/);
  });

  it('takes the new words as they are, dollar signs too', () => {
    expect(change('a file', 'price', 'price', "$& $' $1")).toBe("$& $' $1");
  });
});

it('a colour holds both themes', () => {
  const {colors} = JSON.parse(appleColour(app.background)) as {colors: {color: {components: {red: string}}}[]};
  expect(colors.map(({color}) => color.components.red)).toEqual(['0xFF', '0x10']);
});
