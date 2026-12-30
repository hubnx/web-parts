// Makes the app for iPhone and iPad: a fresh project from Capacitor's template, then Xcode's build of it.

import {appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {shellFile} from './app-folder.ts';
import {appleColour, appleConfig, appleEntitlements, applePlist, appleProject, withParts} from './apple-files.ts';
import {startProject, type Making} from './capacitor.ts';
import {EdgesFile} from './pages.ts';
import {answerOf, runLogged} from './run-tool.ts';

/** Our own Swift parts: three in every app, and one for each permission an app gives a reason for. Apple refuses the code of one without. */
const Always = ['Request', 'Sharing', 'Keeping'];
const PartFor = {location: 'Position'} as const;

/** Xcode's folder: the one this Mac uses, unless that is only the command line tools, which build no iPhone app. */
export function xcodeFolder(): string {
  const chosen = process.env.DEVELOPER_DIR ?? answerOf('xcode-select', ['-p']);
  return existsSync(join(chosen, 'Platforms', 'iPhoneOS.platform')) ? chosen : '/Applications/Xcode.app/Contents/Developer';
}

/** Makes the project afresh and returns its folder. */
export function makeAppleProject(making: Making): string {
  const {app, folder, build} = making;
  const parts = [...Always, ...(Object.keys(PartFor) as (keyof typeof PartFor)[]).filter(what => app.reasons[what]).map(what => PartFor[what]), ...(app.signsIn ? ['SignIn'] : []), ...(app.notices ? ['Notices'] : []), ...(app.opens?.length ? ['Opening'] : [])];
  const work = startProject(making, 'ios', appleConfig(app), ['--packagemanager', 'SPM']);
  const project = join(work, 'ios', 'App');
  const inApp = (name: string) => join(project, 'App', name);
  const rewrite = (file: string, change: (text: string) => string) => writeFileSync(file, change(readFileSync(file, 'utf8')));
  rewrite(inApp('Info.plist'), plist => applePlist(plist, app));
  rewrite(join(project, 'App.xcodeproj', 'project.pbxproj'), text => appleProject(text, app, build, parts));
  rewrite(inApp('capacitor.config.json'), settings => withParts(settings, parts));
  for (const part of parts) cpSync(shellFile(`apple/${part}.swift`), inApp(`${part}.swift`));
  writeFileSync(inApp('App.entitlements'), appleEntitlements(app));
  // Our own take the place of the template's, which must still be there to take.
  for (const [ours, theirs] of [
    [shellFile('apple/SceneDelegate.swift'), 'SceneDelegate.swift'],
    [shellFile('apple/LaunchScreen.storyboard'), 'Base.lproj/LaunchScreen.storyboard'],
    [join(folder, app.icon), 'Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'],
  ] as const) {
    if (!existsSync(inApp(theirs))) throw new Error(`Capacitor's template has no ${theirs} any more.`);
    cpSync(ours, inApp(theirs));
  }
  // Held down, a picture offers to go among the person's photos, and the phone ends an app that never said why.
  if (!app.reasons.photos) appendFileSync(inApp(`public/${EdgesFile}`), 'img { -webkit-touch-callout: none; }\n');
  mkdirSync(inApp('Assets.xcassets/Background.colorset'));
  writeFileSync(inApp('Assets.xcassets/Background.colorset/Contents.json'), appleColour(app.background));
  return project;
}

/** Runs Xcode's build on a project made above. */
export function xcodebuild(project: string, args: readonly string[], builds: string): Promise<void> {
  const xcode = xcodeFolder();
  return runLogged(join(xcode, 'usr', 'bin', 'xcodebuild'), [
    '-project', join(project, 'App.xcodeproj'), '-scheme', 'App',
    '-derivedDataPath', join(builds, 'xcode'),
    // Signing is the release's own step, by whoever holds the keys.
    'CODE_SIGNING_ALLOWED=NO', 'COMPILER_INDEX_STORE_ENABLE=NO',
    ...args,
  ], {log: join(builds, 'xcodebuild.log'), env: {DEVELOPER_DIR: xcode}});
}

/** Signs an app in nobody's name, so that what it asks of Apple is written in it: the store's own signature takes it from there. */
function signForNobody(built: string, entitlements: string): void {
  const sign = (...more: string[]) => answerOf('codesign', ['--force', '--sign', '-', ...more]);
  const frameworks = join(built, 'Frameworks');
  for (const name of existsSync(frameworks) ? readdirSync(frameworks) : []) sign(join(frameworks, name));
  sign('--entitlements', entitlements, '--generate-entitlement-der', built);
}

/** The app as the App Store takes it, all but the store's signature: an archive, whose path it returns. */
export async function archiveForAppStore(making: Making): Promise<string> {
  const {app, builds, build} = making;
  const archive = join(builds, `${app.slug}-${app.version}-${build}.xcarchive`);
  rmSync(archive, {recursive: true, force: true});
  const project = makeAppleProject(making);
  await xcodebuild(project, ['-configuration', 'Release', '-destination', 'generic/platform=iOS', '-archivePath', archive, 'archive'], builds);
  const built = join(archive, 'Products', 'Applications', 'App.app');
  if (!existsSync(built)) throw new Error(`Xcode said it was done, and left no app in ${archive}`);
  signForNobody(built, join(project, 'App', 'App.entitlements'));
  return archive;
}

/** The app for this Mac's simulators, whose path it returns. */
export async function buildForSimulator(making: Making): Promise<string> {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
  await xcodebuild(makeAppleProject(making), ['-configuration', 'Debug', '-sdk', 'iphonesimulator', '-destination', 'generic/platform=iOS Simulator', `ARCHS=${arch}`, 'build'], making.builds);
  const built = join(making.builds, 'xcode', 'Build', 'Products', 'Debug-iphonesimulator', 'App.app');
  if (!existsSync(built)) throw new Error(`Xcode said it was done, and left no app at ${built}`);
  return built;
}
