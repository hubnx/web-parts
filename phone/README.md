# @hubnx/phone

The shell [Hub Nexus](https://www.hubnx.com)'s apps share on iPhone, iPad and Android. An app gives its settings and its
built web files, and gets an app for each store back. Made on [Capacitor](https://capacitorjs.com) 8. MIT licensed.

The native projects are made fresh at every build, from Capacitor's own templates and the app's settings: nobody edits one
by hand, and none goes into git.

## Use it in an app

**1. Install it by commit**, with Node 24 and pnpm:

```json
"devDependencies": {
  "@hubnx/phone": "github:hubnx/web-parts#<commit SHA>&path:/phone"
}
```

**2. Write `phone.config.ts`** beside `package.json`. A wrong setting stops every command, which then names it.

```ts
import type {PhoneApp} from '@hubnx/phone/settings';

const app: PhoneApp = {
  slug: 'example', // com.hubnx.example, and the links of https://example.hubnx.com
  appleName: 'phone', // only where another app of ours already has com.hubnx.example at Apple: this one is com.hubnx.example.phone there
  name: 'hubnx Example', // under the icon, where 13 letters fit, and in the phone's own questions; letters, numbers and spaces
  version: '1.0.0',
  web: {command: 'pnpm build', folder: 'dist'},
  icon: 'phone/icon.png', // 1024 × 1024 pixels, no transparency
  iconAndroid: 'phone/icon-android.png', // only where `icon` has something in its corners that only an iPhone cuts off; the same rules
  iconShape: 'phone/icon-shape.png', // only for Android's icons in the phone's own color: the sign in white, the rest transparent
  background: {light: '#ffffff', dark: '#101418'}, // the page's own, shown while it opens
  oldest: {ios: '18.0', android: 26}, // and webView, the oldest Chrome its pages work in on Android: 114 unless you say otherwise
  turns: true, // a tablet always turns
  reasons: {location: 'Example shows where you stand on its map.'}, // one for each permission it needs, none for the rest
  signsIn: true, // only where people sign in on an iPhone
  models: true, // only where its Android app has the phone run its AI models: `models`, below
};

export default app;
```

**3. Run it** with `pnpm exec phone <command>`. Everything it makes lands in `local/phone/`, which git must ignore.

| Command | Does | Needs |
|---|---|---|
| `check` | Opens the app as the folder stands, in simulators nobody sees, at iPhone SE, 17 Pro Max and 13-inch iPad sizes, on a phone in its dark look. Leaves a picture of the opening, then a light and a dark one, and fails on a blank screen, a phone's clock that can't be read on one, a script that failed, a blocked request, or a permission asked for before anyone touched anything. Then takes the app's own steps (below) | A Mac with Xcode |
| `ios` | An archive for the App Store, unsigned | A Mac with Xcode |
| `android` | A bundle for Google Play, unsigned | Java 21 and Google's Android tools, whose license is yours to accept: no command here does |

- **`ios` and `android` build a commit, never a changed folder**, and say which. The build's number is the count of commits.
- **The app holds the web build's files**, all but those whose name starts with a dot (`.well-known`): they mean nothing in an app.
  `plugins/`, `cordova.js`, `cordova_plugins.js`, `phone-edges.css` and `phone-bars.js` at its top are the app's own names, and
  are refused; for Android `phone-ask.js` and `phone-update.html` too.
- **`android --by '<command>'`** has your command build it in Gradle's place, on another machine say. It runs in the project's
  folder and must leave `android/app/build/outputs/bundle/release/app-release.aab` there. That folder holds all that Gradle
  needs in `android/` and `capacitor-android/`, and the app's web files by name alone, each one empty: their contents go in
  afterwards, on your own computer.
- **Signing and sending** are the release's own step, for whoever holds the keys.
- **Pictures for the App Store** are among `check`'s: the large iPhone's and the iPad's have the sizes it asks for. It takes none
  with transparency, so turn them to JPEG first: `sips -s format jpeg <picture>.png --out <picture>.jpg`.
- **An app's own steps**: a `phone.check.js` beside the settings has `check` do the app's main job too, with a light and a dark
  picture after each step. A step that throws is a fault. The permissions are given, and the simulated phone stands in Seattle.
  Each step counts as a press, so the phone's own share sheet opens for it too. Nothing can close that sheet, so it comes last,
  in a step that doesn't wait for `share` or `save` to answer.

  ```js
  window.phoneSteps = {
    async here() { // the picture's name
      document.querySelector('.here-button').click();
      while (!document.querySelector('.is-found')) await new Promise(done => setTimeout(done, 200));
    },
  };
  ```

## In a page

On its way into the app, and never on the site, every page gets `<html data-phone="ios">` or `"android"` (attributes there that begin with `data-phone` are the shell's), the whole of the
screen, and four lengths: how far the phone's clock, camera and home bar reach into it.

```css
[data-phone] .header { padding-top: var(--edge-top, 0px); } /* and --edge-right, --edge-bottom, --edge-left */
```

`import {kept, models, notices, onOpened, phone, phoneFetch, save, share, signIn} from '@hubnx/phone'`:

| | In the app | In a browser |
|---|---|---|
| `phone` | `'ios'` or `'android'` | `null` |
| `share({title, text, url, files})` | The phone's share sheet | The browser's own; `false` where there is none for these, for a Copy or a Save button to take over |
| `save(file)` | Always a new file. Android: with the phone's downloads, under its own name, or beside one that has it: `a-list (1).txt`; a picture among them is in its library too. The phone shows nothing of it, so say where it went. iPhone: the share sheet, with Photos and Files in it; `false` when they closed it. Android 8 and 9: the share sheet too, and always `false`, since it never says what became of the file | A download |
| `onOpened(heard)` | Hears each file a person opens with the app from another one, as a promise of it, for the kinds the settings name: `opens: ['pdf', 'image', 'video', 'audio']` | Never calls back |
| `kept` | `list()`, `read(name)`, `write(name, file)` and `remove(name)`: files in the app's own folder, which stay when the phone clears what a page keeps. A write stores the whole file or nothing. `read` gives a `Uint8Array`, or `null` when there is none of that name. `write` takes one or a `Blob`: hand over bytes where you have them, since a nearly full Android phone has no room for a big `Blob`, and leave them unchanged until it settles | `null` |
| `notices` | On an iPhone `state()`, `address()`, `clear()` and `off()`, for its notices (below); on Android `null`: no web view there has any, so an app that lives by them is better one of Google's Trusted Web Activities, whose pages Chrome draws | `null`: the web's own push does it |
| `models` | On Android, where the settings say `models: true`: `open({steps, weights})` opens an ONNX model, its `steps` a file among the app's pages (`'/models/x/model.onnx'`) or bytes, its `weights` such files by the names the model gives them. It has `inputs`, `outputs`, `run(inputs)` and `close()`; numbers cross as bytes, `float32` or `float16`. `null` on an iPhone | `null`: the page runs its own |
| `phoneFetch(address, options)` | On an iPhone, sent by the phone itself: `/api/me` to the app's own site, with its cookies; to any other site without | `fetch` |
| `signIn(start, end)` | On an iPhone, in the phone's own browser over the app (below); `false` when they closed it. None on Android yet | The page goes to `start` |
| `navigator.geolocation` | Asks the person in the app's own words, once `reasons.location` is there | The browser's own |

- **The phone's clock and battery follow the page's look**, light over a dark one and dark over a light one. A page says its look in
  `color-scheme`, as its fields and scroll bars need anyway: `light dark` on `<html>` when it follows the phone, `dark` or `light`
  alone while a button of the app's own chose. So keep that look's colour behind the clock.
- **Name no other phone in an iPhone app**: Apple's App Store rule 2.3.10 is against it. A licenses page made by web-parts'
  `licenses.ts` leaves out there what the Android app alone carries; the rest of your pages' words are yours to check.
- **An iPhone's page is at `capacitor://localhost`**, so a server that answers only its own site's pages refuses it: ask with
  `phoneFetch`, and for what the server answers alone: in the place of `window.fetch` it would ask the site for the app's own files
  too. Android's pages keep the site's address, which has a price: `/api/me` there is asked of the app's own files, never of the
  site, so an app that needs its own server has no Android version yet.
- **A model in an Android app** is run by the phone, outside the page: on a phone with 4 GB the web view has no room for one. ONNX
  Runtime for Android does it, in its version 1.28.0 and no later one: from 1.29.0 on its makers' builds send usage data to them.
  A model in 16 bits that opens on a PC, and on an Android phone simulated on one, may still not open on a phone's ARM processor: try it
  on one.
- **Signing in on an iPhone** goes the site's own way: `signIn('/api/sign-in?back=/me/', '/api/signed-in')`. The phone asks the site
  for `start`, opens the page it redirects to in its own browser, waits for that to come to `end`, asks the site for the whole of
  that address, and opens the page it redirects to in the app. So the site needs nothing new but its name for the app
  (`webcredentials`, below), and other accounts connected this way, a calendar's say, work too. The site's cookies stay with the
  phone: a page learns who is signed in by asking, `phoneFetch('/api/me')`, and `document.cookie` is always empty.
- **The pages' requests name the app** after the browser's own name (`com.hubnx.example/1.0.0`), as free map and search services
  ask of one: an iPhone app's page has no address to send them.
- **Call `share` straight from a press.** A browser's sheet opens only for a few seconds after one, and so does an iPhone app's for
  words and links. In the app a file may take as long as it needs, for `share` and `save` alike.
- **An iPhone ends an app that touches somebody's photos, camera or microphone and never said why.** `reasons.photos` lets the
  share sheet, or a picture held down, put one among their photos; without it the shell leaves both offers out. A file chooser that
  takes pictures offers to make one, which nothing here can leave out: such an app needs `reasons.camera`, and for films
  `reasons.microphone` too.
- **Ask for a permission at a press, never as the page opens**: a person can decide then, and on an iPhone the phone's own part
  takes `navigator.geolocation` over a moment after the page's first script.
- **An iPhone's notices** need `notices: true` in the settings, the push capability on the App ID and Apple's push key on your
  server. `notices.address()` asks the person, so call it at a press, and gives the phone's address, or `null` when they said no.
  Your server sends to it as below, and a press on the notice opens its `page`. An address Apple answers with 410 is gone.
  When the person signs out, `notices.off()` has the phone itself refuse any more, whatever your server still sends, and takes
  down those that still show. Call it too at each start where this phone isn't known to be on for whoever is signed in: another
  person's sign-in may have ended by itself. Tell your server as well: `address()` turns them on again and may give the same
  address, which should belong to one account at a time. `notices.clear()` only takes down those that show.

  ```jsonc
  // POST https://api.push.apple.com/3/device/<address>, by HTTP/2, with apns-topic: com.hubnx.example (its name at Apple) and apns-push-type: alert
  {"aps": {"alert": {"title": "New booking", "body": "Tuesday, 10:00"}, "sound": "default"}, "page": "/bookings/12"}
  ```

- **A film or a sound of the app's own answers a script on an iPhone without a status**: `fetch` gives its bytes, with `status` 0 and
  `ok` false. Ask whether `status >= 400` instead. `<audio>` and `<video>` play it as ever.
- **No service worker in the app** (`if (!phone)`): its files are already there, and Android's would answer every folder with the
  first page.
- **Going back.** Android's back button closes the open dialog or popover, else goes back a page, else puts the app away. A page
  with something else to close cancels the event: `document.addEventListener('phone-back', event => event.preventDefault())`.
  On an iPhone a swipe from the left edge goes back.
- **Links to the site open the app** at that page, once the site names the app in two files, both served as
  `application/json` with no redirect. The first has no ending, so a host that guesses a file's kind from its name has to be told,
  and one that sends `/about` on to `/about/` must leave it alone. On an iPhone `components` says which links: leave out
  `/api/`, where a browser that is signing in passes through, and every page the app doesn't hold, one your server makes for each
  customer say, since such a link would open the app's first page:

  ```jsonc
  // /.well-known/apple-app-site-association (TEAMID: the Apple account's; then the app's name at Apple, with its `appleName` where it has one)
  {"applinks": {"details": [{"appIDs": ["TEAMID.com.hubnx.example"], "components": [{"/": "/api/*", "exclude": true}, {"/": "/*"}]}]},
   "webcredentials": {"apps": ["TEAMID.com.hubnx.example"]}} // for signsIn; Apple's own copy can be a day old
  // /.well-known/assetlinks.json (every SHA-256 fingerprint the Play Console shows: Google signs with more than one key)
  [{"relation": ["delegate_permission/common.handle_all_urls"], "target": {"namespace": "android_app", "package_name": "com.hubnx.example", "sha256_cert_fingerprints": ["AB:CD:…", "12:34:…"]}}]
  ```

  An app names the pages whose links it opens in `links`: `'/flyer/'` is that one page, `'/song/*'` everything below it. With
  nothing said every link to the site opens the app, with an empty list none does. Android needs the list in the app itself:
  before version 15 the site's own file can't leave a page out.

- A link to anywhere else opens in the phone's browser.
- **An old web view gets a plain page that says what to update.** Android shows your pages with Chrome or Android System WebView,
  which Google Play updates apart from the phone. `oldest.webView` is the oldest that shows them right, and 114, the first with
  popovers, is what you get unless you say otherwise: try your site in that one (Chrome for Testing has them from 113 on).
  Once the phone has a newer one, that page goes on to your app.

## The person's age group

California law requires an app to ask the phone for the person's age group when the app first opens on that device.
The shell asks automatically once the first screen appears, and only where the phone says a law requires it.
It keeps the answer on that device. For `under-13` it asks again after 90 days. The page gets the kept answer
at once. The new one takes effect at the next start. If none comes back, the shell tries again then.

Use `await ageGroup()` from `@hubnx/phone`. For `under-13` the shell hides every email field and signs the person
out of the iPhone app on this phone. Offer no sign-in. Everything else still works.
If every page needs an account, use `html[data-under-13]` in the app's styles to show one screen of your own.
Say plainly that the person is signed out on this phone, that they must be at least 13 to have an account, and what stays.
Never ask or encourage anyone to change the age their phone holds (Civil Code § 1798.501(d)(1)(B)).

Turn on *Declared Age Range* for the App ID at Apple.
Google's library has [its own terms](https://developer.android.com/google/play/age-signals/overview#terms-service).
Use the answer only to follow the law, never for advertising, marketing, profiles or statistics.

## Changing it

- **Capacitor stays at 8 for now**: 9 needs Xcode 27, which runs on no Intel Mac.
- The tests make real projects from the installed Capacitor's templates, so a new version whose files moved stops there first.
- `make/in-page.js` goes into the copy that `check` opens, and into no app people get.
- Before a push, `pnpm typecheck && pnpm test` in the repository's root, as GitHub runs them: this folder has a type check of its
  own, which `tsc` in the root passes over.
