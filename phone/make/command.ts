// `phone <command>` in an app's folder.

import {cpSync, rmSync} from 'node:fs';
import {join, relative} from 'node:path';
import {buildsFolder, committed, makeWebFiles, readSettings, SettingsFile} from './app-folder.ts';
import {bundleForPlay} from './android.ts';
import {archiveForAppStore, buildForSimulator} from './apple.ts';
import type {Making} from './capacitor.ts';
import {checkInSimulators, StepsFile, withListener} from './check.ts';
import {newestSystem} from './simulator.ts';

const Help = `phone <command>, in the folder of an app with a phone.config.ts:
  phone ios       makes the app for iPhone and iPad, unsigned, from the commit you are at (needs a Mac with Xcode)
  phone android   makes the app for Android, unsigned, from the commit you are at (needs Java 21 and Google's Android tools;
                  --by '<command>' has that command build it instead, in the project's folder, on another machine say)
  phone check     opens it as it stands, hidden, at iPhone SE, 17 Pro Max and 13-inch iPad sizes: its pictures land in local/phone`;

/** Makes what a store takes with `make`, from the commit the folder is at, and says what it is. */
async function release(folder: string, what: string, make: (making: Making) => Promise<string>): Promise<void> {
  const app = await readSettings(folder);
  const builds = buildsFolder(folder);
  const commit = committed(folder, [SettingsFile, ...[app.icon, app.iconAndroid, app.iconShape].filter(file => file !== undefined)]);
  const made = await make({app, folder, web: makeWebFiles(app, folder), builds, build: commit.build});
  // The build itself may have written into the app's files, or someone committed meanwhile: then this isn't what the commit makes.
  if (committed(folder).id !== commit.id) throw new Error('The folder moved on to another commit while this was made.');
  console.log(`${app.name} ${app.version} (${commit.build}) for ${what}, from ${commit.id}: ${relative(folder, made)}`);
}

async function ios(folder: string, more: readonly string[]): Promise<void> {
  if (more.length) throw new Misused();
  await release(folder, 'iPhone and iPad', archiveForAppStore);
}

async function android(folder: string, more: readonly string[]): Promise<void> {
  const [by, builder, ...rest] = more;
  if (rest.length || (by !== undefined && (by !== '--by' || !builder))) throw new Misused();
  await release(folder, 'Android', making => bundleForPlay(making, builder));
}

async function check(folder: string, more: readonly string[]): Promise<void> {
  if (more.length) throw new Misused();
  const app = await readSettings(folder);
  newestSystem(); // Without a phone to simulate this ends here, not after a build of minutes.
  const builds = buildsFolder(folder);
  const web = join(builds, 'web-to-check');
  rmSync(web, {recursive: true, force: true});
  cpSync(makeWebFiles(app, folder), web, {recursive: true, dereference: true});
  withListener(web, join(folder, StepsFile));
  const pictures = join(builds, 'pictures');
  const faults = await checkInSimulators(app, await buildForSimulator({app, folder, web, builds, build: 1}), pictures);
  console.log(`Pictures: ${relative(folder, pictures)}`);
  if (faults.length) throw new Error(`${faults.length} faults\n${faults.map(fault => `  ${fault}`).join('\n')}`);
}

/** Words after the command that it doesn't take. */
class Misused extends Error {}

const Commands: Record<string, (folder: string, more: readonly string[]) => Promise<void>> = {ios, android, check};

/** Runs a command and returns the exit status. */
export async function main([name = '', ...more]: readonly string[]): Promise<number> {
  const command = Object.hasOwn(Commands, name) ? Commands[name] : undefined;
  try {
    if (!command) throw new Misused();
    await command(process.cwd(), more);
    return 0;
  } catch (error) {
    if (error instanceof Misused) {
      console.error(Help);
      return 2;
    }
    console.error(`phone ${name}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}
