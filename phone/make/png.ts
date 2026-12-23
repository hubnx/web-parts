// What a PNG says about itself, and the colour at its corner.

import {inflateSync} from 'node:zlib';

const Signature = '89504e470d0a1a0a';

/** The PNG's parts by name, or null for a file that is no PNG or stops before its end. */
function partsOf(bytes: Buffer): Record<string, Buffer[]> | null {
  if (bytes.toString('hex', 0, 8) !== Signature) return null;
  const parts: Record<string, Buffer[]> = {};
  for (let at = 8; at + 12 <= bytes.length && !parts['IEND']; at += bytes.readUInt32BE(at) + 12) {
    (parts[bytes.toString('latin1', at + 4, at + 8)] ??= []).push(bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at)));
  }
  return parts['IEND'] ? parts : null;
}

/** Why a picture can't be the app's icon, or null when it can. Apple refuses one with an alpha channel, however solid. */
export function iconProblem(bytes: Buffer): string | null {
  const parts = partsOf(bytes);
  if (!parts) return 'it is not a whole PNG';
  const [width, height, colourType] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[25]!];
  if (width !== 1024 || height !== 1024) return `it is ${width} × ${height}, not 1024 × 1024`;
  // 4 and 6 are grey and colour with an alpha channel; any other kind can name see-through colours in a tRNS part.
  return colourType === 4 || colourType === 6 || parts['tRNS'] ? 'it has a channel for transparency, which the App Store refuses' : null;
}

/** The colour of the first pixel as `#rrggbb`: what an Android phone fills the icon's far edges with. */
export function cornerColour(bytes: Buffer): string {
  const parts = partsOf(bytes)!;
  const [bits, colourType] = [bytes[24]!, bytes[25]!];
  // A row starts with a byte that says how it was packed; its first pixel, with none before it, is always whole.
  const pixel = inflateSync(Buffer.concat(parts['IDAT'] ?? [])).subarray(1);
  const step = bits === 16 ? 2 : 1;
  const colour = {
    0: () => Array(3).fill(bits < 8 ? ((pixel[0]! >> (8 - bits)) * 255) / (2 ** bits - 1) : pixel[0]!) as number[],
    2: () => [0, step, 2 * step].map(at => pixel[at]!),
    3: () => [...parts['PLTE']![0]!.subarray(3 * (pixel[0]! >> (8 - bits))).subarray(0, 3)],
  }[colourType];
  if (!colour) throw new Error('An icon with transparency has no colour at its corner.');
  return `#${colour().map(part => Math.round(part).toString(16).padStart(2, '0')).join('')}`;
}
