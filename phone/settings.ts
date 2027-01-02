// What an app tells the shell. One file in the app's repository, `phone.config.ts`, gives a `PhoneApp`; everything else
// about its iPhone and Android projects is worked out from it, fresh, at each build.

import {normalize} from 'node:path';

/** The permissions the shell can ask for, each with its reason: the words the phone shows beside its question. */
export type Reasons = {
  /** Where the person is, while the app is open. */
  location?: string;
  /** Adding to their photos, on an iPhone: its share sheet, or a picture held down, offers it. */
  photos?: string;
  /** The camera, and for films the microphone, on an iPhone: a file chooser that takes pictures or films offers to make one. */
  camera?: string;
  microphone?: string;
};

/** A kind of file, by what each phone calls it. */
export const FileKinds = {
  pdf: {apple: 'com.adobe.pdf', android: 'application/pdf'},
  image: {apple: 'public.image', android: 'image/*'},
  video: {apple: 'public.movie', android: 'video/*'},
  audio: {apple: 'public.audio', android: 'audio/*'},
} as const;

export type PhoneApp = {
  /** The app's one word, as in its address: `globe` gives com.hubnx.globe and https://globe.hubnx.com. */
  slug: string;
  /** Its name at Apple, where another app of ours already has the usual one: `phone` gives com.hubnx.example.phone. Google's stays as it is. Neither can ever change once it is out. */
  appleName?: string;
  /** The name under the icon, and in each question the phone asks for the app. */
  name: string;
  /** The version people see, `1.0.0`. The build's own number is the count of commits it was made from. */
  version: string;
  /** The command that makes the web files, and the folder it leaves them in. */
  web: {command: string; folder: string};
  /** A square PNG, 1024 pixels wide, with no transparency: each phone rounds it itself. */
  icon: string;
  /**
   * The icon's shape alone: a PNG of 1024 × 1024 pixels, white on a transparent ground, the shape where it stands in `icon`.
   * Android draws it in the phone's own colour when the person themes their icons. An iPhone doesn't use it.
   */
  iconShape?: string;
  /**
   * Android's own picture of the icon, by the rules of `icon`, for an `icon` whose corners hold something that only an iPhone cuts
   * off: some Android phones show icons as full squares. Without it Android gets `icon`.
   */
  iconAndroid?: string;
  /** The page's own background in each theme, shown while the page opens: `#rrggbb`. */
  background: {light: string; dark: string};
  /**
   * The oldest systems it runs on: iOS as `18.0`, Android as its API level. `webView` is the oldest Chrome its pages work in, since
   * Android shows them with a part that is updated apart from the phone: 114, the first with popovers, where nothing is said.
   */
  oldest: {ios: string; android: number; webView?: number};
  /** Whether it turns with the phone. On a tablet it always does. */
  turns: boolean;
  /** One entry for each permission it needs, and none for the rest: the shell leaves out what isn't here. */
  reasons: Reasons;
  /** Whether people sign in on an iPhone, in the phone's own browser: `signIn` in phone.ts. */
  signsIn?: boolean;
  /** Whether it sends an iPhone notices, by Apple's own way (`notices` in phone.ts). An Android app made here has none. */
  notices?: boolean;
  /** The kinds of file people open with it from other apps: `onOpened` in phone.ts hears each. */
  opens?: readonly (keyof typeof FileKinds)[];
  /**
   * The pages of its site whose links open the app, by their paths: `/flyer/` is that page alone, `/song/*` everything below it.
   * All of them when nothing is said, none with an empty list. An iPhone goes by the site's own file, so there only an empty list counts.
   */
  links?: readonly string[];
  /** Whether its Android app runs its AI models with the phone itself (`models` in phone.ts): ONNX files among its pages. An iPhone's page runs its own. */
  models?: boolean;
};

/** The app's name to a store, which can never change once it is out. */
export const appId = (app: PhoneApp, phone: 'ios' | 'android'): string =>
  phone === 'ios' && app.appleName ? `com.hubnx.${app.slug}.${app.appleName}` : `com.hubnx.${app.slug}`;

/** The site the app's pages are from, whose links it opens. */
export const siteHost = (app: PhoneApp): string => `${app.slug}.hubnx.com`;

/** The oldest Chrome an Android app shows its pages with; an older one gets a page that says what to update. */
export const oldestWebView = (app: PhoneApp): number => app.oldest.webView ?? 114;

/** An iPhone shows about this many letters under an icon. */
const NameAtMost = 13;
/** Settings reach a command unchecked by any type, so what isn't text is no word. */
const smallWord = (word: unknown): boolean => typeof word === 'string' && /^[a-z][a-z0-9]{1,29}$/.test(word);

/** Everything wrong with an app's settings, each in words, or an empty list. */
export function problemsIn(app: PhoneApp): string[] {
  const problems: string[] = [];
  const need = (right: boolean, words: string) => {
    if (!right) problems.push(words);
  };
  need(smallWord(app.slug), `slug: one word in small letters, not "${app.slug}"`);
  if (app.appleName !== undefined) need(smallWord(app.appleName), `appleName: one word in small letters, not "${app.appleName}"`);
  need(app.name.length > 1 && app.name.length <= NameAtMost, `name: at most ${NameAtMost} letters fit under an icon, "${app.name}" has ${app.name.length}`);
  need(/^[\p{L}\p{N}]([\p{L}\p{N} .'-]*[\p{L}\p{N}])?$/u.test(app.name), `name: letters, numbers and spaces, not "${app.name}"`);
  need(/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(app.version), `version: three numbers such as 1.0.0, not "${app.version}"`);
  need(app.web.command.trim() !== '', 'web.command: the command that makes the web files');
  need(/^(?!\/|\.\.?(\/|$)|local\/?$|local\/phone(\/|$))[\w./-]+$/.test(normalize(app.web.folder)), `web.folder: a folder inside the app's own and not in local/phone, which each build makes anew, not "${app.web.folder}"`);
  for (const [theme, colour] of Object.entries(app.background)) {
    need(/^#[0-9a-f]{6}$/i.test(colour), `background.${theme}: a colour such as #ffffff, not "${colour}"`);
  }
  need(/^\d{2}\.\d$/.test(app.oldest.ios) && Number(app.oldest.ios) >= 16, `oldest.ios: 16.0 or later, not "${app.oldest.ios}"`);
  need(Number.isInteger(app.oldest.android) && app.oldest.android >= 26, `oldest.android: an API level of 26 (Android 8) or later, not ${app.oldest.android}`);
  need(Number.isInteger(oldestWebView(app)) && oldestWebView(app) >= 80, `oldest.webView: a version of Chrome from 80 on, such as 114, not ${oldestWebView(app)}`);
  need(!app.signsIn || Number(app.oldest.ios) >= 17.4, `oldest.ios: 17.4 or later to sign in, not "${app.oldest.ios}"`);
  for (const [what, reason] of Object.entries(app.reasons)) {
    need(/^\p{L}[^]{19,}\.$/u.test(reason), `reasons.${what}: a whole sentence a person can decide on, not "${reason}"`);
  }
  for (const kind of app.opens ?? []) need(Object.hasOwn(FileKinds, kind), `opens: ${Object.keys(FileKinds).join(', ')}, not "${kind}"`);
  const seen = new Set<string>();
  for (const link of app.links ?? []) {
    const entry = String(link);
    need(typeof link === 'string' && /^\/[\w./~-]*$/.test(link.replace(/\/\*$/, '/')) && !link.includes('//') && !link.includes('..'),
      `links: a path such as "/flyer/" or "/song/*", not "${entry}"`);
    need(!seen.has(link), `links: "${entry}" is listed twice`);
    seen.add(link);
  }
  return problems;
}
