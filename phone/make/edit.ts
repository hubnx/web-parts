// Small changes to the files Capacitor makes.

/**
 * Changes words in a file Capacitor made, and stops when they aren't there as often as expected. A new version of
 * Capacitor may move them, and a change that quietly did nothing would ship an app without its permission or its version.
 */
export function change(file: string, text: string, from: string, to: string, times = 1): string {
  const found = text.split(from).length - 1;
  if (found !== times) {
    throw new Error(`${file}: "${from}" is there ${found} times, not ${times}. Has Capacitor changed this file?`);
  }
  return text.replaceAll(from, () => to);
}

/** Words as XML carries them, in a property list or an Android resource. */
export const xmlText = (words: string): string => words.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
