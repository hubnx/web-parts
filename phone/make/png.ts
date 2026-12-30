// What a PNG says about itself, and the colour at its corner.

import {inflateSync} from 'node:zlib';

const Signature = '89504e470d0a1a0a';

/** The PNG's parts by name, or null for a file that is no PNG or stops before its end. */
function partsOf(bytes: Buffer): Record<string, Buffer[]> | null {
  if (bytes.toString('hex', 0, 8) !== Signature || bytes.toString('latin1', 12, 16) !== 'IHDR') return null;
  const parts: Record<string, Buffer[]> = {};
  for (let at = 8; at + 12 <= bytes.length && !parts['IEND']; at += bytes.readUInt32BE(at) + 12) {
    if (at + 12 + bytes.readUInt32BE(at) > bytes.length) return null;
    (parts[bytes.toString('latin1', at + 4, at + 8)] ??= []).push(bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at)));
  }
  return parts['IEND'] && parts['IHDR']?.[0]?.length === 13 ? parts : null;
}

/** The first pixel's colour (null when it has an alpha channel) and whether it is transparent. */
function corner(bytes: Buffer, parts: Record<string, Buffer[]>): {colour: number[] | null; transparent: boolean} {
  const [bits, colourType] = [bytes[24]!, bytes[25]!];
  // A row starts with a byte that says how it was packed; its first pixel, with none before it, is always whole.
  const pixel = inflateSync(Buffer.concat(parts['IDAT'] ?? [])).subarray(1);
  const [step, trns] = [bits === 16 ? 2 : 1, parts['tRNS']?.[0]];
  const need = {0: step, 2: 3 * step, 3: 1, 4: 2 * step, 6: 4 * step}[colourType];
  if (need === undefined || pixel.length < need) throw new Error('PNG pixel data is incomplete.');
  const sample = (at: number) => (bits === 16 ? pixel.readUInt16BE(at * 2) : pixel[at]!);
  const index = pixel[0]! >> (8 - bits);
  return {
    0: () => ({colour: Array(3).fill(bits < 8 ? (index * 255) / (2 ** bits - 1) : pixel[0]!) as number[], transparent: Boolean(trns && trns.readUInt16BE(0) === (bits < 8 ? index : sample(0)))}),
    2: () => ({colour: [0, step, 2 * step].map(at => pixel[at]!), transparent: Boolean(trns && [0, 1, 2].every(i => trns.readUInt16BE(i * 2) === sample(i)))}),
    3: () => ({colour: [...parts['PLTE']![0]!.subarray(3 * index, 3 * index + 3)], transparent: trns?.[index] === 0}),
    4: () => ({colour: null, transparent: sample(1) === 0}),
    6: () => ({colour: null, transparent: sample(3) === 0}),
  }[colourType]!();
}

/** Why a picture can't be the app's icon (or its monochrome shape), or null when it can. Apple refuses an icon with an alpha channel; a shape must have a transparent corner. */
export function iconProblem(bytes: Buffer, kind: 'icon' | 'shape' = 'icon'): string | null {
  const parts = partsOf(bytes);
  if (!parts) return 'it is not a whole PNG';
  const [width, height, colourType] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[25]!];
  if (width !== 1024 || height !== 1024) return `it is ${width} × ${height}, not 1024 × 1024`;
  if (kind === 'shape') {
    try { return corner(bytes, parts).transparent ? null : 'its corner is not transparent'; }
    catch { return 'it is not a whole PNG'; }
  }
  // 4 and 6 are grey and colour with an alpha channel; any other kind can name see-through colours in a tRNS part.
  return colourType === 4 || colourType === 6 || parts['tRNS'] ? 'it has a channel for transparency, which the App Store refuses' : null;
}

/** The colour of the first pixel as `#rrggbb`: what an Android phone fills the icon's far edges with. */
export function cornerColour(bytes: Buffer): string {
  const {colour} = corner(bytes, partsOf(bytes)!);
  if (!colour) throw new Error('An icon with transparency has no colour at its corner.');
  return `#${colour.map(part => Math.round(part).toString(16).padStart(2, '0')).join('')}`;
}
