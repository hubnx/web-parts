// The script every page of an app carries, in a made-up page: what the phone's clock is told to look like, and when.

import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {expect, it, onTestFinished, vi} from 'vitest';

type Page = {scheme: string; meta?: string; dark?: boolean; phone?: string; edge?: string; sheets?: (object | null)[]};

/** A page that says it has these looks, on a phone that is light or dark. */
function madeUpPage(page: Page, age: Promise<unknown> = Promise.resolve()) {
  const told: string[] = [];
  const heard: Record<string, (event: object) => void> = {};
  const group = vi.fn((_method: string, _options: object) => age);
  const marks = new Map<string, string>();
  const emails = [{value: ''}, {value: ''}];
  const links = (page.sheets ?? [{}]).map((sheet, at) => ({sheet, addEventListener: (event: string, hears: () => void) => (heard[`sheet ${at} ${event}`] = hears)}));
  // The answer to a page's first question never comes: an Android phone can send it to the page before.
  let asked = 0;
  const window = {Capacitor: {nativePromise: (plugin: string, method: string, options: {style?: string}) => {
    const answer = plugin === 'Age' ? group(method, options) : Promise.resolve(told.push(`${plugin}.${method} ${options.style}`));
    return asked++ ? answer : new Promise(() => {});
  }}};
  runInNewContext(readFileSync(new URL('./bars.js', import.meta.url), 'utf8'), {
    window, top: window,
    document: {
      documentElement: {dataset: {phone: page.phone ?? 'ios'}, setAttribute: marks.set.bind(marks)},
      querySelector: () => (page.meta ? {content: page.meta} : null),
      querySelectorAll: (selector: string) => selector === 'input[type="email"]' ? emails : selector === 'link[rel="stylesheet"]' ? links : [],
    },
    getComputedStyle: () => ({colorScheme: page.scheme, getPropertyValue: () => page.edge ?? '0px'}),
    matchMedia: () => ({get matches() { return Boolean(page.dark); }, addEventListener: (_: string, hears: () => void) => (heard['theme'] = hears)}),
    MutationObserver: class { constructor(hears: () => void) { heard['page'] = hears; } observe() {} },
    addEventListener: (event: string, hears: (event: object) => void) => (heard[event] = hears),
  });
  /** The page changes so, and hears of it. */
  const change = (what: string, to: Partial<Page>, event = {}) => (Object.assign(page, to), heard[what]!(event));
  return {told, change, group, marks, emails};
}

it.each(['under-13', '13-15', undefined, 'refused'])('asks once and clears email fields only for a child under 13 (%s)', async result => {
  const age = result === 'refused' ? Promise.reject(new Error('refused')) : Promise.resolve(result && {group: result});
  const {group, marks, emails, change} = madeUpPage({scheme: 'light'}, age);
  for (const field of emails) field.value = 'typed@example.com';
  expect(marks.size).toBe(0);
  await age.catch(() => {});
  change('pageshow', {}, {persisted: true});
  expect(group).toHaveBeenCalledExactlyOnceWith('group', {});
  expect([...marks.keys()]).toEqual(result === 'under-13' ? ['data-under-13'] : []);
  for (const field of emails) expect(field.value).toBe(result === 'under-13' ? '' : 'typed@example.com');
});

it.each(['ios', 'android'])('clears email with the phone first or the page first, even after ageGroup times out (%s)', async phone => {
  let reply!: (value: object) => void;
  const age = new Promise<object>(done => { reply = done; });
  vi.resetModules();
  vi.stubGlobal('document', {documentElement: {dataset: {phone}}});
  vi.doMock('@capacitor/core', () => ({
    Capacitor: {isPluginAvailable: () => false},
    registerPlugin: (name: string) => name === 'Age' ? {group: () => age} : {},
  }));
  onTestFinished(() => {
    vi.doUnmock('@capacitor/core');
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const {ageGroup} = await import('./phone.ts');
  await vi.dynamicImportSettled();
  vi.useFakeTimers();
  const open = () => madeUpPage({scheme: 'light', phone}, age);
  const first = open();
  const reading = ageGroup();
  await vi.advanceTimersByTimeAsync(5000);
  expect(await reading).toBeNull();
  first.emails[0]!.value = 'typed@example.com';
  expect(first.marks.size).toBe(0);
  reply({group: 'under-13'});
  await age;
  const next = open();
  next.emails[0]!.value = 'kept@example.com';
  expect(await ageGroup()).toBe('under-13');
  for (const page of [first, next]) {
    expect(page.group).toHaveBeenCalledExactlyOnceWith('group', {});
    expect(page.marks.has('data-under-13')).toBe(true);
    expect(page.emails[0]!.value).toBe('');
  }
});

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

it.each([
  ['both looks', {scheme: 'light dark'}, ['LIGHT'], ['DARK']],
  ['its own dark one', {scheme: 'dark'}, ['LIGHT', 'DARK'], ['DARK']],
  ['its own light one', {scheme: 'only light'}, ['LIGHT'], ['DARK', 'LIGHT']],
  ['nothing to say of it', {scheme: 'normal'}, ['LIGHT'], ['DARK', 'LIGHT']],
])('takes a page whose style sheet isn’t in yet for the phone’s own look, and is right once it is: one with %s', (_, page, onLight, onDark) => {
  for (const [dark, styles] of [[false, onLight], [true, onDark]] as const) {
    const {told, change} = madeUpPage({scheme: 'normal', sheets: [null], dark});
    expect(told).toEqual([`SystemBars.setStyle ${styles[0]}`]);
    change('sheet 0 load', page);
    expect(told).toEqual(styles.map(style => `SystemBars.setStyle ${style}`));
  }
});

it.each(['sheet 1 error', 'load'])('is right over a light page one of whose style sheets never comes, once that is known (%s)', end => {
  const {told, change} = madeUpPage({scheme: 'normal', sheets: [null, null], dark: true});
  change('sheet 0 load', {});
  expect(told).toEqual(['SystemBars.setStyle DARK']);
  change(end, {});
  change('pageshow', {}, {persisted: true});
  expect(told.slice(1)).toEqual(['SystemBars.setStyle LIGHT', 'SystemBars.setStyle LIGHT']);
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
