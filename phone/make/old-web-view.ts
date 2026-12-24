// Android shows an app's pages with a part that Google Play updates apart from the phone: Chrome up to Android 9, Android
// System WebView since. One older than the pages need showed them as loose pieces (Chrome 101 on an Android 9 phone,
// 2026-12-23), so each page asks first, and an old one gets a plain page that says what to update.

import {oldestWebView, type PhoneApp} from '../settings.ts';

export const AskFile = 'phone-ask.js';
export const UpdateFile = 'phone-update.html';

/** Runs before all else on each page, in words that any web view knows. */
export const askWebView = (app: PhoneApp): string => `(function () {
  var chrome = /Chrome\\/(\\d+)/.exec(navigator.userAgent);
  if (chrome && Number(chrome[1]) < ${oldestWebView(app)}) location.replace('/${UpdateFile}');
})();
`;

/** It names Google's own two parts and takes nothing from its address, which any other app can choose. */
export const updatePage = ({name, background}: PhoneApp): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name}</title>
<style>
  body { max-width: 34em; margin: 0 auto; padding: 72px 24px 24px; background: ${background.light}; color: #111; font: 18px/1.5 system-ui, sans-serif; }
  h1 { font-size: 26px; line-height: 1.25; }
  a { display: inline-block; padding: 12px 20px; border: 2px solid; border-radius: 10px; color: inherit; font-weight: 600; text-decoration: none; }
  @media (prefers-color-scheme: dark) { body { background: ${background.dark}; color: #eee; } }
</style>
</head>
<body>
<h1>${name} needs a newer <span>Android System WebView</span></h1>
<p>Your phone shows this app with <span>Android System WebView</span>, and the one it has is too old. Update it in Google Play, then open ${name} again.</p>
<p><a href="https://play.google.com/store/apps/details?id=com.google.android.webview">Update it in Google Play</a></p>
<script>
  if (/Android [0-9]\\b/.test(navigator.userAgent)) {
    var parts = document.querySelectorAll('span');
    for (var i = 0; i < parts.length; i++) parts[i].textContent = 'Chrome';
    document.querySelector('a').href = 'https://play.google.com/store/apps/details?id=com.android.chrome';
  }
</script>
</body>
</html>
`;
