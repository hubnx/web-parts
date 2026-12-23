// iPhone and iPad simulators that nobody sees: each made for one run and deleted after it.

import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {xcodeFolder} from './apple.ts';
import {answerOf} from './run-tool.ts';

/** Xcode's own, by its place: `xcrun` looks for it where this Mac's tools are chosen, which may be without an iPhone's. */
const tool = (): string => join(xcodeFolder(), 'usr', 'bin', 'simctl');
const simctl = (...args: string[]): string => answerOf(tool(), args);

/** Ours by name, with the process that made it, so a run that died leaves nothing for good. */
const Ours = /^phone-check-(\d+)$/;

type Listed = {devices: Record<string, {name: string; udid: string}[]>};
type Runtimes = {runtimes: {identifier: string; platform?: string; version: string; isAvailable: boolean}[]};

function alive(process_: number): boolean {
  try {
    process.kill(process_, 0);
    return true;
  } catch {
    return false;
  }
}

function deleteSimulator(id: string): void {
  try {
    simctl('shutdown', id);
  } catch {
    // It wasn't running.
  }
  simctl('delete', id);
}

/** Deletes the simulators of runs that ended before they could. */
export function deleteLeftOver(): void {
  const {devices} = JSON.parse(simctl('list', 'devices', '-j')) as Listed;
  for (const {name, udid} of Object.values(devices).flat()) {
    const maker = Ours.exec(name)?.[1];
    if (maker && !alive(Number(maker))) deleteSimulator(udid);
  }
}

/** The newest iOS this Mac can simulate. */
export function newestSystem(): {id: string; version: string} {
  const {runtimes} = JSON.parse(simctl('list', 'runtimes', '-j')) as Runtimes;
  const newest = runtimes
    .filter(({identifier, isAvailable}) => isAvailable && identifier.includes('.iOS-'))
    .sort((a, b) => b.version.localeCompare(a.version, 'en', {numeric: true}))[0];
  if (!newest) throw new Error('Xcode has no iOS to simulate here: xcodebuild -downloadPlatform iOS fetches one.');
  return {id: newest.identifier, version: newest.version};
}

/** Starts a simulator with no window, lets `use` have it, and deletes it whatever happens. */
export async function withSimulator<Result>(type: string, system: string, use: (id: string) => Promise<Result>): Promise<Result> {
  const id = simctl('create', `phone-check-${process.pid}`, `com.apple.CoreSimulator.SimDeviceType.${type}`, system);
  const stop = () => {
    deleteSimulator(id);
    process.exit(130);
  };
  process.once('SIGINT', stop).once('SIGTERM', stop);
  try {
    simctl('boot', id);
    simctl('bootstatus', id, '-b');
    return await use(id);
  } finally {
    process.off('SIGINT', stop).off('SIGTERM', stop);
    deleteSimulator(id);
  }
}

export const install = (id: string, app: string): string => simctl('install', id, app);
export const setTheme = (id: string, theme: 'light' | 'dark'): string => simctl('ui', id, 'appearance', theme);
export const picture = (id: string, file: string, kind: 'png' | 'bmp'): string => simctl('io', id, 'screenshot', `--type=${kind}`, file);

/** Says yes to the phone's question about the person's position, and gives it one. */
export function placeAt(id: string, app: string, {lat, lon}: {lat: number; lon: number}): void {
  simctl('privacy', id, 'grant', 'location', app);
  simctl('location', id, 'set', `${lat},${lon}`);
}

/** Opens an app and hands over each line it prints. */
export function open(id: string, app: string, hear: (line: string) => void): {close: () => void} {
  const child = spawn(tool(), ['launch', '--console-pty', '--terminate-running-process', id, app], {stdio: ['ignore', 'pipe', 'ignore']});
  createInterface({input: child.stdout}).on('line', hear);
  return {close: () => child.kill()};
}
