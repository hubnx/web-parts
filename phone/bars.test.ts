// The script every page of an app carries, in a made-up page: what the phone's clock is told to look like, and when.

import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {expect, it} from 'vitest';

type Page = {scheme: string; meta?: string; dark?: boolean; phone?: string; edge?: string};

/** A page that says it has these looks, on a phone that is light or dark. */
function madeUpPage(page: Page) {
  const told: string[] = [];
  const heard: Record<string, (event: object) => void> = {};
  const window = {Capacitor: {nativePromise: (plugin: string, method: string, {style}: {style: string}) => told.push(`${plugin}.${method} ${style}`)}};
  runInNewContext(readFileSync(new URL('./bars.js', import.meta.url), 'utf8'), {
    window, top: window,
    document: {documentElement: {dataset: {phone: page.phone ?? 'ios'}}, querySelector: () => (page.meta ? {content: page.meta} : null)},
    getComputedStyle: () => ({colorScheme: page.scheme, getPropertyValue: () => page.edge ?? '0px'}),
    matchMedia: () => ({get matches() { return Boolean(page.dark); }, addEventListener: (_: string, hears: () => void) => (heard['theme'] = hears)}),
    MutationObserver: class { constructor(hears: () => void) { heard['page'] = hears; } observe() {} },
    addEventListener: (event: string, hears: (event: object) => void) => (heard[event] = hears),
  });
  /** The page changes so, and hears of it. */
  const change = (what: string, to: Partial<Page>, event = {}) => (Object.assign(page, to), heard[what]!(event));
  return {told, change};
}

it.each([
  ['both looks', {scheme: 'light dark'}, 'LIGHT', 'DARK'],
  ['both looks, said in a tag', {scheme: 'normal', meta: 'light dark'}, 'LIGHT', 'DARK'],
  ['its own dark one', {scheme: 'dark'}, 'DARK', 'DARK'],
  ['its own light one', {scheme: 'only light'}, 'LIGHT', 'LIGHT'],
  ['nothing to say of it', {scheme: 'normal'}, 'LIGHT', 'LIGHT'],
])('is right over a page with %s, on a light phone and a dark one', (_, page, onLight, onDark) => {
  expect(madeUpPage(page).told).toEqual([`SystemBars.setStyle ${onLight}`]);
  expect(madeUpPage({...page, dark: true}).told).toEqual([`SystemBars.setStyle ${onDark}`]);
  // An Android phone keeps its own look right by itself, and is told only of a page that has another.
  const android = {...page, phone: 'android', edge: '24px'};
  expect(madeUpPage(android).told).toEqual([`SystemBars.setStyle ${onLight === 'LIGHT' ? 'DEFAULT' : onLight}`]);
  expect(madeUpPage({...android, dark: true}).told).toEqual([`SystemBars.setStyle ${onDark === 'DARK' ? 'DEFAULT' : onDark}`]);
});

it('follows a look a button of the page chose, and says nothing twice', () => {
  const {told, change} = madeUpPage({scheme: 'light dark'});
  change('page', {});
  expect(told).toHaveLength(1);
  change('page', {scheme: 'dark'});
  change('page', {scheme: 'light dark'});
  expect(told.slice(1)).toEqual(['SystemBars.setStyle DARK', 'SystemBars.setStyle LIGHT']);
});

it('is the phone’s own over an Android page that begins below it, until that says it doesn’t', () => {
  const {told, change} = madeUpPage({scheme: 'dark', phone: 'android'});
  change('page', {edge: '24px'});
  expect(told).toEqual(['SystemBars.setStyle DEFAULT', 'SystemBars.setStyle DARK']);
});

it('is told again when the phone changes its look, and when a page comes back as it was left', () => {
  const {told, change} = madeUpPage({scheme: 'light dark'});
  change('theme', {dark: true});
  change('pageshow', {}, {persisted: true});
  change('pageshow', {}, {persisted: false});
  expect(told).toEqual(['LIGHT', 'DARK', 'DARK'].map(style => `SystemBars.setStyle ${style}`));
});
