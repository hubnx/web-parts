// Android shows an app's pages with a part that Google Play updates apart from the phone: Chrome up to Android 9, Android
// System WebView since. One older than the pages need showed them as loose pieces (Chrome 101 on an Android 9 phone,
// 2026-12-23), so each page asks first, and an old one gets a plain page that says what to update.

import {oldestWebView, type PhoneApp} from '../settings.ts';

export const AskFile = 'phone-ask.js';
export const UpdateFile = 'phone-update.html';
const Store = 'https://play.google.com/store/apps/details?id=';

/** Runs before all else on each page, in words that any web view knows. The page that says what to update asks too, and goes on to the
 * app where there is nothing to update: a link to it opens it on any phone, and an update can come while it stands open. */
export const askWebView = (app: PhoneApp): string => `(function () {
  var chrome = /Chrome\\/(\\d+)/.exec(navigator.userAgent);
  var old = !!chrome && Number(chrome[1]) < ${oldestWebView(app)}, told = document.documentElement.hasAttribute('data-phone-update');
  if (old !== told) location.replace(told ? '/' : '/${UpdateFile}');
})();
`;

/** It names Google's own two parts and takes nothing from its address, which any other app can choose. */
export const updatePage = ({name}: PhoneApp): string => `<!doctype html>
<html lang="en" data-phone-update>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name}</title>
<script src="/${AskFile}"></script>
<style>
  body { max-width: 34em; margin: 0 auto; padding: 72px 24px 24px; background: #fff; color: #111; font: 18px/1.5 system-ui, sans-serif; }
  h1 { font-size: 26px; line-height: 1.25; }
  a { color: inherit; }
  .button { display: inline-block; padding: 12px 20px; border: 2px solid; border-radius: 10px; font-weight: 600; text-decoration: none; }
  @media (prefers-color-scheme: dark) { body { background: #111; color: #eee; } }
</style>
</head>
<body>
<h1>${name} needs a newer <span>Android System WebView</span></h1>
<p>Your phone shows this app with <span>Android System WebView</span>, and the one it has is too old. Update it in Google Play, then open ${name} again.</p>
<p><a class="button" href="${Store}com.google.android.webview">Update it in Google Play</a></p>
<p hidden>If Chrome is switched off on your phone, update <a href="${Store}com.google.android.webview">Android System WebView</a> instead.</p>
<script>
  if (/Android [0-9]\\b/.test(navigator.userAgent)) {
    var parts = document.querySelectorAll('span');
    for (var i = 0; i < parts.length; i++) parts[i].textContent = 'Chrome';
    document.querySelector('.button').href = '${Store}com.android.chrome';
    document.querySelector('[hidden]').removeAttribute('hidden');
  }
</script>
</body>
</html>
`;
