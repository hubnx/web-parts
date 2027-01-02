// Opens the app in hidden simulators at three sizes, takes its pictures, and says what is wrong: a page that stayed blank,
// a request that was blocked, a script that failed, or a permission asked for before anyone touched anything. Then it has
// the page take the app's own steps, if it has any, with a picture after each.

import {cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {appId, type PhoneApp} from '../settings.ts';
import {shellFile} from './app-folder.ts';
import {clockContrast, isBlank} from './blank.ts';
import {change} from './edit.ts';
import {answerOf} from './run-tool.ts';
import {deleteLeftOver, install, newestSystem, open, picture, placeAt, setTheme, withSimulator} from './simulator.ts';

/**
 * The narrowest iPhone our oldest system runs on, and the largest iPhone and iPad, whose pictures the App Store takes (1320 × 2868
 * and 2064 × 2752). `clock`: the strip at the top that the phone keeps for its own clock, as a share of the height.
 */
const Sizes = [
  {name: 'iPhone SE', type: 'iPhone-SE-3rd-generation', clock: 20 / 667},
  {name: 'iPhone 17 Pro Max', type: 'iPhone-17-Pro-Max', clock: 62 / 956},
  {name: 'iPad', type: 'iPad-Pro-13-inch-M4-8GB', clock: 24 / 1376},
];
/** A clock that can't be read has 1.1, as black on a dark page; an iPhone's own choice over a page behind a menu 2.3. */
const LeastContrast = 2;
const SecondsToOpen = 90;
const SecondsForAStep = 60;
/** Where the simulated phone stands: Seattle. */
const Place = {lat: 47.60621, lon: -122.33207};
/** An app's own steps, in its folder: `window.phoneSteps = {async cut() { … }}`, each a picture's name and what to do before it. */
export const StepsFile = 'phone.check.js';

/** Puts the listener first in the first page, so that it hears everything after it, and the app's own steps with it. For a simulator's copy only. */
export function withListener(web: string, steps: string): void {
  const page = join(web, 'index.html');
  const files = {'phone-check.js': shellFile('make/in-page.js'), ...(existsSync(steps) && {[StepsFile]: steps})};
  for (const [name, file] of Object.entries(files)) cpSync(file, join(web, name));
  const scripts = Object.keys(files).map(name => `<script src="/${name}"></script>`).join('');
  writeFileSync(page, change('index.html', readFileSync(page, 'utf8'), '<head>', `<head>${scripts}`));
}

export type Said = {kind: string; words: string};

/** What the listener said in a line the app printed, or null for any other line. */
export function said(line: string): Said | null {
  const at = line.indexOf('PHONE-CHECK {');
  if (at < 0) return null;
  try {
    return JSON.parse(line.slice(line.indexOf('{', at), line.lastIndexOf('}') + 1)) as Said;
  } catch {
    return {kind: 'script', words: `the listener's words came broken: ${line.slice(at, at + 200)}`};
  }
}

const Faults: Record<string, string> = {
  blocked: 'a request was blocked',
  script: 'a script failed',
  permission: 'it asked for a permission before anyone touched it',
};

/** Each fault once, in words. */
export const faultsIn = (lines: readonly Said[]): string[] =>
  [...new Set(lines.filter(({kind}) => kind in Faults).map(({kind, words}) => `${Faults[kind]}: ${words}`))];

/** The picture's file, which stays in the pictures' folder whatever the words are: a step's name comes out of what the app printed. */
export const pictureName = (size: string, screen: string, theme: string): string => `${size.toLowerCase()} ${screen} ${theme}`.replace(/\W+/g, '-');

/** Whether what stands in front on this Mac is the simulators' own app. Its owner changes the rest at will meanwhile. */
const simulatorInFront = (): boolean => answerOf('lsappinfo', ['info', '-only', 'name', answerOf('lsappinfo', ['front'])]).includes('"Simulator"');

/** Checks a built simulator app and returns every fault found. The pictures land in `pictures`. */
export async function checkInSimulators(app: PhoneApp, built: string, pictures: string): Promise<string[]> {
  const wasInFront = simulatorInFront();
  const system = newestSystem();
  const faults: string[] = [];
  rmSync(pictures, {recursive: true, force: true});
  mkdirSync(pictures, {recursive: true});
  deleteLeftOver();
  for (const {name, type, clock} of Sizes) {
    const found = await withSimulator(type, system.id, async id => {
      const lines: Said[] = [];
      const here: string[] = [];
      let read = 0;
      /** The page's next words of one of these kinds, or undefined once the time is up. */
      const next = async (kinds: readonly string[], seconds: number): Promise<Said | undefined> => {
        for (const until = Date.now() + seconds * 1000; Date.now() < until; await wait(200)) {
          while (read < lines.length) if (kinds.includes(lines[read++]!.kind)) return lines[read - 1];
        }
        return undefined;
      };
      /** A picture of the screen in each theme. The light comes back when the next thing is to be done. */
      const take = async (what: string, themes: readonly ('light' | 'dark')[] = ['light', 'dark']) => {
        for (const theme of themes) {
          setTheme(id, theme);
          await wait(2000);
          const file = join(pictures, pictureName(name, what, theme));
          picture(id, `${file}.png`, 'png');
          picture(id, `${file}.bmp`, 'bmp');
          const pixels = readFileSync(`${file}.bmp`);
          if (isBlank(pixels)) here.push(`the "${what}" screen is blank in the ${theme}`);
          if (clockContrast(pixels, clock) < LeastContrast) here.push(`the phone's own clock can't be read on the "${what}" screen in the ${theme}`);
          rmSync(`${file}.bmp`);
        }
        if (!wasInFront && simulatorInFront()) here.push('a simulator came to the front of this Mac');
      };
      // Most people's phones are dark when an app opens, at least in the evening. Once the theme has changed, the page has told the
      // phone its look again: until 2027-01-01 every check began in the light, and passed a clock that was black on a dark first page.
      setTheme(id, 'dark');
      install(id, built);
      if (app.reasons.location) placeAt(id, appId(app, 'ios'), Place);
      const {close} = open(id, appId(app, 'ios'), line => {
        const words = said(line);
        if (words) lines.push(words);
      });
      const opened = await next(['settled'], SecondsToOpen);
      if (!opened) here.push(`the page was not done in ${SecondsToOpen} seconds`);
      await take('opening', ['dark']);
      await take('first');
      for (let last = 'first'; opened; ) {
        // The page hears the light come back, and takes its next step.
        setTheme(id, 'light');
        const words = await next(['step', 'done'], SecondsForAStep);
        if (!words) here.push(`the step after "${last}" was not done in ${SecondsForAStep} seconds`);
        if (words?.kind !== 'step') break;
        await take((last = words.words));
      }
      close();
      return [...new Set(here), ...faultsIn(lines)];
    });
    console.log(`${name}, iOS ${system.version}: ${found.length ? `${found.length} faults` : 'nothing wrong'}`);
    faults.push(...found.map(fault => `${name}: ${fault}`));
  }
  return faults;
}
