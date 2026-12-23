// What an app's pages ask of the phone they run on. In a browser each of these does what the web does; inside the app,
// what the phone does, through in-app.ts, which a browser never loads. Two things need nothing from a page: a link to
// the site opens the app at that page, and `navigator.geolocation` asks the person in the app's own words.

// Outside a page (a unit test, a build) there is no phone either.
const mark = globalThis.document?.documentElement.dataset.phone;

/** The phone whose app this page is in, or null in a browser. Styles ask the same of `<html data-phone="ios">`. */
export const phone = mark === 'ios' || mark === 'android' ? mark : null;

const inApp = phone && import('./in-app.ts');

export type Shared = {title?: string; text?: string; url?: string};

/** Opens the share sheet: the phone's, or a computer's own. False where there is none, and then a Copy button does it. */
export async function share(what: Shared): Promise<boolean> {
  if (what.url) {
    const {protocol, hostname} = new URL(what.url);
    if (protocol !== 'https:' || hostname === 'localhost') throw new Error(`${what.url} opens nowhere but in this app: share the site's address`);
  }
  if (phone === 'android') return (await inApp)!.share(what).then(() => true);
  if (!navigator.share || navigator.canShare?.(what) === false) return false;
  try {
    await navigator.share(what);
  } catch (error) {
    // They closed the sheet, or pressed twice and it is open already: both are answers.
    if (!['AbortError', 'InvalidStateError'].includes((error as Error).name)) throw error;
  }
  return true;
}

/**
 * A request the phone itself sends, without cookies, for a server that answers its own sites' pages alone: an iPhone app's page
 * is at capacitor://localhost, which no server knows. In a browser, and on Android, whose pages keep the site's address, it is `fetch`.
 */
export const phoneFetch: typeof fetch = async (address, options) =>
  phone === 'ios' ? (await inApp)!.phoneFetch(address, options) : fetch(address, options);
