// The files of an iPhone project, from Capacitor's template and an app's settings. Text in, text out.

import {appId, FileKinds, siteHost, type PhoneApp, type Reasons} from '../settings.ts';
import {change, xmlText} from './edit.ts';

/** Capacitor's settings for the app on an iPhone or iPad. */
export function appleConfig(app: PhoneApp): object {
  return {
    appId: appId(app, 'ios'),
    appName: app.name,
    webDir: 'www',
    // Free map and search services ask who calls, and a page at capacitor://localhost has no address to send them.
    appendUserAgent: `${appId(app, 'ios')}/${app.version}`,
    ios: {
      // The page keeps clear of the notch and the home bar itself, by its safe edges.
      contentInset: 'never',
      // An iPad's page would otherwise be told it is on a Mac.
      preferredContentMode: 'mobile',
    },
  };
}

const PhoneTurns = `	<key>UISupportedInterfaceOrientations</key>
	<array>
		<string>UIInterfaceOrientationPortrait</string>
		<string>UIInterfaceOrientationLandscapeLeft</string>
		<string>UIInterfaceOrientationLandscapeRight</string>
	</array>`;
const PhoneStaysUpright = `	<key>UISupportedInterfaceOrientations</key>
	<array>
		<string>UIInterfaceOrientationPortrait</string>
	</array>`;

const documentTypes = (kinds: readonly string[]) => `<array>
		<dict>
			<key>CFBundleTypeName</key>
			<string>Files</string>
			<key>CFBundleTypeRole</key>
			<string>Editor</string>
			<key>LSHandlerRank</key>
			<string>Alternate</string>
			<key>LSItemContentTypes</key>
			<array>
${kinds.map(kind => `\t\t\t\t<string>${kind}</string>\n`).join('')}\t\t\t</array>
		</dict>
	</array>`;

/** What Apple calls each permission's reason. */
const ReasonKeys = {
  location: 'NSLocationWhenInUseUsageDescription',
  photos: 'NSPhotoLibraryAddUsageDescription',
  camera: 'NSCameraUsageDescription',
  microphone: 'NSMicrophoneUsageDescription',
} as const satisfies Record<keyof Reasons, string>;

export function applePlist(template: string, app: PhoneApp): string {
  const file = 'Info.plist';
  const added: Record<string, string> = {
    // Only the system's own encryption, which Apple asks no papers for.
    ITSAppUsesNonExemptEncryption: '<false/>',
    ...Object.fromEntries(Object.entries(app.reasons).map(([what, reason]) => [ReasonKeys[what as keyof Reasons], `<string>${xmlText(reason)}</string>`])),
    // The app gets a copy of its own: `Alternate` leaves the kind's own app the first choice.
    ...(app.opens?.length && {CFBundleDocumentTypes: documentTypes(app.opens.map(kind => FileKinds[kind].apple)), LSSupportsOpeningDocumentsInPlace: '<false/>'}),
  };
  let plist = change(file, template, '<string>armv7</string>', '<string>arm64</string>');
  // An iPhone's sign-in question calls the app by this name, not by the one under its icon. Capacitor's own is its project's: "App".
  plist = change(file, plist, '<string>$(PRODUCT_NAME)</string>', `<string>${xmlText(app.name)}</string>`);
  if (!app.turns) plist = change(file, plist, PhoneTurns, PhoneStaysUpright);
  const lines = Object.entries(added).map(([key, value]) => `\t<key>${key}</key>\n\t${value}\n`);
  return change(file, plist, '</dict>\n</plist>', `${lines.join('')}</dict>\n</plist>`);
}

/** Puts a Swift file of ours in the project: beside each of the four lines about one of its own, one like it. */
function withSwift(project: string, name: string, count: number): string {
  const [like, number] = ['SceneDelegate.swift', '9582B68'];
  const ourNumber = `A${count}${number.slice(2)}`;
  const lines = project.split('\n');
  const about = lines.filter(line => line.includes(like) && line.includes(number));
  if (about.length !== 4 || project.includes(ourNumber)) {
    throw new Error(`project.pbxproj: ${about.length} lines about ${like}, not 4. Has Capacitor changed this file?`);
  }
  const ours = (line: string) => line.replaceAll(like, name).replaceAll(number, ourNumber);
  return lines.flatMap(line => (about.includes(line) ? [line, ours(line)] : [line])).join('\n');
}

/** The project's own file: the version, the oldest iOS, what we ask of Apple, and `parts`, our Swift files. */
export function appleProject(template: string, app: PhoneApp, build: number, parts: readonly string[]): string {
  const file = 'project.pbxproj';
  let project = change(file, template, 'MARKETING_VERSION = 1.0;', `MARKETING_VERSION = ${app.version};`, 2);
  project = change(file, project, 'CURRENT_PROJECT_VERSION = 1;', `CURRENT_PROJECT_VERSION = ${build};`, 2);
  project = change(file, project, 'IPHONEOS_DEPLOYMENT_TARGET = 15.0;', `IPHONEOS_DEPLOYMENT_TARGET = ${app.oldest.ios};`, 4);
  project = change(file, project, 'CODE_SIGN_STYLE = Automatic;', 'CODE_SIGN_ENTITLEMENTS = App/App.entitlements;\n\t\t\t\tCODE_SIGN_STYLE = Automatic;', 2);
  return parts.reduce((so, part, index) => withSwift(so, `${part}.swift`, index), project);
}

/** Capacitor's settings as it left them in the project, with the classes of our own parts for it to start. */
export function withParts(settings: string, parts: readonly string[]): string {
  const read = JSON.parse(settings) as {packageClassList: string[]};
  return JSON.stringify({...read, packageClassList: [...read.packageClassList, ...parts.map(part => `${part}Plugin`)]}, null, 2);
}

function associatedDomains(app: PhoneApp): string {
  const services = [];
  if (app.links?.length !== 0) services.push('applinks');
  if (app.signsIn) services.push('webcredentials');
  if (!services.length) return '';
  return `	<key>com.apple.developer.associated-domains</key>
	<array>
${services.map(service => `\t\t<string>${service}:${siteHost(app)}</string>\n`).join('')}	</array>
`;
}

/** What Apple must allow an app by its name: to open its site's links, to hear when the site's sign-in is over, and to be sent notices. */
export const appleEntitlements = (app: PhoneApp): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${associatedDomains(app)}${app.notices ? '\t<key>aps-environment</key>\n\t<string>production</string>\n' : ''}</dict>
</plist>
`;

/** A colour in each theme, as an asset catalogue holds it. */
export function appleColour({light, dark}: {light: string; dark: string}): string {
  const colour = (hex: string) => {
    const [red, green, blue] = [1, 3, 5].map(at => `0x${hex.slice(at, at + 2).toUpperCase()}`);
    return {'color-space': 'srgb', components: {red, green, blue, alpha: '1.000'}};
  };
  const colors = [
    {idiom: 'universal', color: colour(light)},
    {idiom: 'universal', appearances: [{appearance: 'luminosity', value: 'dark'}], color: colour(dark)},
  ];
  return JSON.stringify({colors, info: {author: 'xcode', version: 1}}, null, 2);
}
