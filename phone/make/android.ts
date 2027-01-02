// Makes the app for Android: a fresh project from Capacitor's template, which Gradle builds on a machine that has
// Google's tools, and then the web files put into what it built. The project leaves with every web file empty, so
// whatever builds it never holds an app's pages, nor a key one of them carries.

import {cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, truncateSync, writeFileSync} from 'node:fs';
import {basename, dirname, join} from 'node:path';
import {appId} from '../settings.ts';
import {packagesFolder, pictureProblem, shellFile} from './app-folder.ts';
import {androidBuild, androidConfig, androidManifest, androidResources} from './android-files.ts';
import {startProject, type Making} from './capacitor.ts';
import {change} from './edit.ts';
import {cornerColour} from './png.ts';
import {answerOf, runLogged} from './run-tool.ts';

/** Where Gradle leaves the app, in the project's folder. */
const Built = 'android/app/build/outputs/bundle/release/app-release.aab';
/** Where the app's pages wait, beside the project and never in it, until it is built. */
export const pagesOf = (builds: string): string => join(builds, 'android-pages');

/** From services.gradle.org/distributions/gradle-8.14.3-bin.zip.sha256, read 2026-12-22. */
const GradleSum = 'bd71102213493060956ec229d946beee57158dbd89d0e62b91bca0fa2c5f3531';

const filesIn = (folder: string): string[] =>
  readdirSync(folder, {recursive: true, encoding: 'utf8'}).filter(name => statSync(join(folder, name)).isFile()).sort();

/** Makes the project afresh and returns its folder, which holds all that `./gradlew bundleRelease` in `android/` needs. */
export function makeAndroidProject(making: Making): string {
  const {app, folder, builds, build} = making;
  const wrongShape = app.iconShape !== undefined ? pictureProblem(folder, 'iconShape', app.iconShape) : null;
  if (wrongShape) throw new Error(wrongShape);
  const work = startProject(making, 'android', androidConfig(app));
  const main = join(work, 'android', 'app', 'src', 'main');
  const rewrite = (file: string, by: (text: string) => string) => writeFileSync(join(work, 'android', file), by(readFileSync(join(work, 'android', file), 'utf8')));
  rewrite('app/src/main/AndroidManifest.xml', text => androidManifest(text, app));
  rewrite('app/build.gradle', text => androidBuild(text, app, build));
  rewrite('variables.gradle', text => change('variables.gradle', text, 'minSdkVersion = 24', `minSdkVersion = ${app.oldest.android}`));
  // The smaller of Gradle's two downloads, held to its published sum.
  rewrite('gradle/wrapper/gradle-wrapper.properties', text =>
    change('gradle-wrapper.properties', text, 'gradle-8.14.3-all.zip', `gradle-8.14.3-bin.zip\ndistributionSha256Sum=${GradleSum}`));

  // Capacitor's own code comes along, since the packages folder doesn't.
  const [library] = readFileSync(join(work, 'android', 'capacitor.settings.gradle'), 'utf8').match(/new File\('[^']*'\)/) ?? [];
  if (!library) throw new Error("capacitor.settings.gradle names no folder for Capacitor's code. Has Capacitor changed this file?");
  rewrite('capacitor.settings.gradle', text => change('capacitor.settings.gradle', text, library, "new File('../capacitor-android')"));
  cpSync(realpathSync(join(packagesFolder(), '@capacitor', 'android', 'capacitor')), join(work, 'capacitor-android'), {recursive: true});

  const resources = join(main, 'res');
  for (const name of readdirSync(resources)) if (/^(drawable|mipmap)/.test(name)) rmSync(join(resources, name), {recursive: true});
  rmSync(join(resources, 'values', 'ic_launcher_background.xml'));
  const icon = join(folder, app.iconAndroid ?? app.icon);
  for (const [name, text] of Object.entries(androidResources(app, cornerColour(readFileSync(icon))))) {
    mkdirSync(dirname(join(resources, name)), {recursive: true});
    writeFileSync(join(resources, name), text);
  }
  mkdirSync(join(resources, 'drawable-nodpi'));
  cpSync(icon, join(resources, 'drawable-nodpi', 'icon.png'));
  if (app.iconShape !== undefined) cpSync(join(folder, app.iconShape), join(resources, 'drawable-nodpi', 'icon_shape.png'));

  const java = join(main, 'java');
  rmSync(java, {recursive: true});
  cpSync(shellFile('android'), join(java, 'com', 'hubnx', 'phone'), {
    recursive: true,
    // ModelsPlugin imports ONNX Runtime, which isn't in build.gradle unless the app asks for `models`.
    filter: from => Boolean(app.models) || basename(from) !== 'ModelsPlugin.java',
  });
  const parts = ['Sharing', 'Keeping', 'Age', ...(app.opens?.length ? ['Opening'] : []), ...(app.models ? ['Models'] : [])];
  writeFileSync(join(main, 'assets', 'capacitor.plugins.json'), JSON.stringify(parts.map(part => ({pkg: '@hubnx/phone', classpath: `com.hubnx.phone.${part}Plugin`}))));

  const pages = join(main, 'assets', 'public');
  // Its name says which build this is, so that an app built from any other project isn't taken for this one's.
  writeFileSync(join(pages, `built-as-${appId(app, 'android')}-${app.version}-${build}`), '');
  rmSync(pagesOf(builds), {recursive: true, force: true});
  cpSync(pages, pagesOf(builds), {recursive: true});
  for (const name of filesIn(pages)) truncateSync(join(pages, name));
  rmSync(join(work, 'www'), {recursive: true});
  return work;
}

/** Puts the app's pages into what Gradle built, and checks that each is there, whole, and that none is besides. */
export function fillBundle(pages: string, built: string, bundle: string): void {
  const [stage, inside, whole] = [`${bundle}-filling`, 'base/assets/public', 'whole.aab'];
  rmSync(stage, {recursive: true, force: true});
  cpSync(pages, join(stage, inside), {recursive: true});
  const ours = filesIn(pages);
  const theirs = answerOf('unzip', ['-Z1', built, `${inside}/*`]).split('\n').map(name => name.slice(inside.length + 1)).filter(name => name && !name.endsWith('/'));
  const odd = [...ours.filter(name => !theirs.includes(name)), ...theirs.filter(name => !ours.includes(name))];
  if (odd.length) throw new Error(`This was built from another project: ${odd.slice(0, 5).join(', ')}`);

  cpSync(built, join(stage, whole));
  // `-D`: Google Play refuses a bundle in which a folder has an entry of its own.
  answerOf('zip', ['-q', '-r', '-D', '-X', whole, inside], stage);
  const filled = join(stage, 'filled');
  answerOf('unzip', ['-q', join(stage, whole), `${inside}/*`, '-d', filled]);
  const broken = ours.filter(name => !readFileSync(join(filled, inside, name)).equals(readFileSync(join(stage, inside, name))));
  if (broken.length) throw new Error(`These came into the bundle broken: ${broken.join(', ')}`);
  // Only a whole one gets the name an app is handed on by.
  renameSync(join(stage, whole), bundle);
  rmSync(stage, {recursive: true});
}

/** The app as Google Play takes it, all but the signature: a bundle, whose path it returns. `builder` runs in the project's folder. */
export async function bundleForPlay(making: Making, builder = 'cd android && ./gradlew --no-daemon bundleRelease'): Promise<string> {
  const {app, builds, build} = making;
  const work = makeAndroidProject(making);
  await runLogged('bash', ['-c', builder], {folder: work, log: join(builds, 'gradle.log')});
  if (!existsSync(join(work, Built))) throw new Error(`"${builder}" said it was done, and left no ${Built}`);
  const bundle = join(builds, `${app.slug}-${app.version}-${build}.aab`);
  fillBundle(pagesOf(builds), join(work, Built), bundle);
  return bundle;
}
