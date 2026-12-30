// The files of an Android project, from Capacitor's template and an app's settings. Text in, text out.

import {appId, FileKinds, siteHost, type PhoneApp} from '../settings.ts';
import {change} from './edit.ts';

/** Capacitor's settings for the app on Android. */
export function androidConfig(app: PhoneApp): object {
  return {
    appId: appId(app, 'android'),
    appName: app.name,
    webDir: 'www',
    appendUserAgent: `${appId(app, 'android')}/${app.version}`,
    // The pages keep the site's own address, so whatever answers only the site (a map's key, a report) answers the app.
    server: {hostname: siteHost(app)},
    plugins: {SystemBars: {insetsHandling: 'css', initialViewportFitValueHint: 'cover'}},
  };
}

const Launcher = `                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
`;
const linkPath = (path: string) => path.endsWith('/*')
  ? `                <data android:pathPrefix="${path.slice(0, -1)}" />\n`
  : `                <data android:path="${path}" />\n`;
const links = (app: PhoneApp) => app.links?.length === 0 ? '' : `
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="${siteHost(app)}" />
${app.links?.map(linkPath).join('') ?? ''}            </intent-filter>
`;
/** *Open with*, for which the other app gives an address of its own, and *Share*. */
const files = (kinds: readonly string[]) => ['VIEW', 'SEND'].map(does => `
            <intent-filter>
                <action android:name="android.intent.action.${does}" />
                <category android:name="android.intent.category.DEFAULT" />
${does === 'VIEW' ? '                <data android:scheme="content" />\n' : ''}${kinds.map(kind => `                <data android:mimeType="${kind}" />\n`).join('')}            </intent-filter>
`).join('');
const Internet = '    <uses-permission android:name="android.permission.INTERNET" />\n';
/** Roughly and exactly: Android wants both named, and lets the person choose. A tablet without GPS may have the app too. */
const Location = `    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-feature android:name="android.hardware.location.gps" android:required="false" />
`;

export function androidManifest(template: string, app: PhoneApp): string {
  const file = 'AndroidManifest.xml';
  let manifest = change(file, template, 'android:name=".MainActivity"', 'android:name=".PageActivity"');
  manifest = change(file, manifest, '        android:roundIcon="@mipmap/ic_launcher_round"\n', '');
  manifest = change(file, manifest, Launcher, `${Launcher}${links(app)}${app.opens?.length ? files(app.opens.map(kind => FileKinds[kind].android)) : ''}`);
  return change(file, manifest, Internet, `${Internet}${app.reasons.location ? Location : ''}`);
}

/**
 * 1.28.0, and no later one unread: from 1.29.0 on the official builds for Android send usage data with a device ID to
 * Microsoft (docs/Privacy.md at their tags, read 2026-12-25).
 */
const OnnxRuntimeVersion = '1.28.0';

export function androidBuild(template: string, app: PhoneApp, build: number): string {
  const file = 'app/build.gradle';
  // Our own classes have one name in every app; the app's own name to the store stays `applicationId`.
  let gradle = change(file, template, `namespace = "${appId(app, 'android')}"`, 'namespace = "com.hubnx.phone"');
  gradle = change(file, gradle, 'versionCode 1\n', `versionCode ${build}\n`);
  gradle = change(file, gradle, 'versionName "1.0"', `versionName "${app.version}"`);
  const anchor = "    implementation project(':capacitor-android')\n";
  const age = "    implementation 'com.google.android.play:age-signals:0.0.6'\n";
  const models = app.models ? `    implementation 'com.microsoft.onnxruntime:onnxruntime-android:${OnnxRuntimeVersion}'\n` : '';
  return change(file, gradle, anchor, anchor + age + models);
}

const xml = (inside: string) => `<?xml version="1.0" encoding="utf-8"?>\n${inside}\n`;
const colours = (named: Record<string, string>) =>
  xml(`<resources>\n${Object.entries(named).map(([name, colour]) => `    <color name="${name}">${colour}</color>`).join('\n')}\n</resources>`);
const turns = (does: boolean) => xml(`<resources>\n    <bool name="turns">${does}</bool>\n</resources>`);
const iconLayer = (tag: string, drawable: string) => `    <${tag}>
        <inset android:inset="16.67%">
            <bitmap android:src="@drawable/${drawable}" android:gravity="fill" android:mipMap="true" />
        </inset>
    </${tag}>`;

/** Every resource the app shows, in the place of the template's, which are Capacitor's own pictures. */
export function androidResources(app: PhoneApp, iconEdge: string): Record<string, string> {
  return {
    'values/colors.xml': colours({page: app.background.light, icon_edge: iconEdge}),
    'values-night/colors.xml': colours({page: app.background.dark}),
    'values/bools.xml': turns(app.turns),
    'values-sw600dp/bools.xml': turns(true),
    'values/styles.xml': xml(`<resources>
    <style name="AppTheme" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="android:windowBackground">@color/page</item>
    </style>
    <style name="AppTheme.NoActionBar" />
    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="windowSplashScreenBackground">@color/page</item>
        <item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>
</resources>`),
    // Phones cut their own shape out of the middle two thirds, so there the whole picture goes.
    'mipmap-anydpi-v26/ic_launcher.xml': xml(`<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/icon_edge" />
${iconLayer('foreground', 'icon')}${app.iconShape !== undefined ? `\n${iconLayer('monochrome', 'icon_shape')}` : ''}
</adaptive-icon>`),
  };
}
