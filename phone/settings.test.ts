import {describe, expect, it} from 'vitest';
import {appId, problemsIn, type PhoneApp} from './settings.ts';

const right: PhoneApp = {
  slug: 'example',
  name: 'Example',
  version: '1.0.0',
  web: {command: 'pnpm build', folder: 'dist'},
  icon: 'phone/icon.png',
  background: {light: '#ffffff', dark: '#101418'},
  oldest: {ios: '18.0', android: 26},
  turns: true,
  reasons: {location: 'Example shows where you stand on its map.'},
};

describe('an app’s settings', () => {
  it('pass when they are right, and name the app to the stores', () => {
    expect(problemsIn(right)).toEqual([]);
    expect(appId(right, 'ios')).toBe('com.hubnx.example');
    expect(appId(right, 'android')).toBe('com.hubnx.example');
    const named = {...right, appleName: 'phone'};
    expect(problemsIn(named)).toEqual([]);
    expect(appId(named, 'ios')).toBe('com.hubnx.example.phone');
    expect(appId(named, 'android')).toBe('com.hubnx.example');
    expect(problemsIn({...right, web: {command: 'pnpm build', folder: 'local/phone-web'}, reasons: {location: 'hubnx Example shows where you stand on its map.'}})).toEqual([]);
    expect(problemsIn({...right, models: true})).toEqual([]);
    expect(problemsIn({...right, models: false})).toEqual([]);
  });

  it.each<[string, Partial<PhoneApp>]>([
    ['slug', {slug: 'Example app'}],
    ['slug', {slug: '1example'}],
    ['appleName', {appleName: 'Phone app'}],
    ['appleName', {appleName: '1phone'}],
    ['appleName', {appleName: ''}],
    ['appleName', {appleName: true as never}],
    ['name', {name: 'A name too long for an icon'}],
    ['name', {name: ' Example'}],
    ['name', {name: '$1 & more'}],
    ['version', {version: '1.0'}],
    ['version', {version: '1.0.01'}],
    ['web.command', {web: {command: ' ', folder: 'dist'}}],
    ['web.folder', {web: {command: 'pnpm build', folder: '../elsewhere'}}],
    ['web.folder', {web: {command: 'pnpm build', folder: '/elsewhere'}}],
    ['web.folder', {web: {command: 'pnpm build', folder: './local/phone/ios/www'}}],
    ['web.folder', {web: {command: 'pnpm build', folder: 'local'}}],
    ['web.folder', {web: {command: 'pnpm build', folder: '.'}}],
    ['background.dark', {background: {light: '#ffffff', dark: 'black'}}],
    ['oldest.ios', {oldest: {ios: '18', android: 26}}],
    ['oldest.ios', {oldest: {ios: '15.0', android: 26}}],
    ['oldest.ios', {oldest: {ios: '17.0', android: 26}, signsIn: true}],
    ['oldest.android', {oldest: {ios: '18.0', android: 24}}],
    ['oldest.webView', {oldest: {ios: '18.0', android: 26, webView: 11}}],
    ['oldest.webView', {oldest: {ios: '18.0', android: 26, webView: 114.5}}],
    ['reasons.location', {reasons: {location: 'Location'}}],
    ['reasons.location', {reasons: {location: ''}}],
    ['opens', {opens: ['word' as 'pdf']}],
  ])('are refused, by name, for a wrong %s: %o', (name, wrong) => {
    const problems = problemsIn({...right, ...wrong});
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(new RegExp(`^${name}: `));
  });

  it('accepts pages and whole branches of the site, each named once', () => {
    const links = ['/', '/flyer', '/flyer/', '/Song-1_2.3~/*', '/*'];
    expect(problemsIn({...right, links})).toEqual([]);
    expect(problemsIn({...right, links: []})).toEqual([]);
    expect(problemsIn({...right, links: [...links, '/flyer/']})).toEqual([expect.stringMatching(/^links: .*\/flyer\//)]);
  });

  it.for(['flyer/', '/a b', '/a?b', '/a&b', '/a//b', '/a..b', '/song*', '/a/*/b', '/a/**', 42, null, ['/about/'], Symbol('page')])(
    'refuses the link %j by name', entry => {
      const problems = problemsIn({...right, links: [entry as string]});
      expect(problems).toEqual([expect.stringMatching(/^links: /)]);
      expect(problems[0]).toContain(`"${String(entry)}"`);
    },
  );

  it('are refused for every fault at once', () => {
    expect(problemsIn({...right, slug: '', version: 'one'})).toHaveLength(2);
  });
});
