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

/** How many bits a pixel takes, by the PNG's own number for the way it holds colour. */
const bitsOfAPixel = (bytes: Buffer): number => ({0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[bytes[25]!] ?? NaN) * bytes[24]!;

/** The rows as they are packed, each behind a byte that says how: or an error when some are missing. */
function rowsOf(bytes: Buffer, parts: Record<string, Buffer[]>): Buffer {
  const rows = inflateSync(Buffer.concat(parts['IDAT'] ?? []));
  const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (!(rows.length >= height * (1 + Math.ceil((width * bitsOfAPixel(bytes)) / 8)))) throw new Error('PNG pixel data is incomplete.');
  return rows;
}

/** The first pixel's colour (null when it has an alpha channel) and whether it is transparent. */
function corner(bytes: Buffer, parts: Record<string, Buffer[]>): {colour: number[] | null; transparent: boolean} {
  const [bits, colourType] = [bytes[24]!, bytes[25]!];
  // The first pixel, with none before it, is whole however its row is packed.
  const pixel = rowsOf(bytes, parts).subarray(1);
  const [step, trns] = [bits === 16 ? 2 : 1, parts['tRNS']?.[0]];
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

/** What each way of packing took off a byte: the one a pixel to the left, the one above, and the one above that left one. */
const TakenOff = [
  () => 0,
  (left: number) => left,
  (_: number, above: number) => above,
  (left: number, above: number) => (left + above) >> 1,
  (left: number, above: number, aside: number) => {
    const [toLeft, toAbove, toAside] = [Math.abs(above - aside), Math.abs(left - aside), Math.abs(left + above - 2 * aside)];
    return toLeft <= toAbove && toLeft <= toAside ? left : toAbove <= toAside ? above : aside;
  },
];

/** Whether every pixel is the first one's, so there is nothing to see. A picture that comes in several passes isn't looked at. */
function blank(bytes: Buffer, parts: Record<string, Buffer[]>): boolean {
  if (bytes[28] !== 0) return false;
  const [rows, bits] = [rowsOf(bytes, parts), bitsOfAPixel(bytes)];
  const [step, wide] = [Math.max(1, bits / 8), Math.ceil((bytes.readUInt32BE(16) * bits) / 8)];
  let above = Buffer.alloc(wide);
  for (let y = 0; y < bytes.readUInt32BE(20); y++) {
    const from = y * (wide + 1);
    const row = Buffer.from(rows.subarray(from + 1, from + 1 + wide));
    for (let x = 0; x < wide; x++) {
      row[x] = row[x]! + TakenOff[rows[from]!]!(row[x - step] ?? 0, above[x]!, above[x - step] ?? 0);
      if (x >= step ? row[x] !== row[x - step] : y > 0 && row[x] !== above[x]) return false;
    }
    above = row;
  }
  return true;
}

/** Why a picture can't be the app's icon (or its monochrome shape), or null when it can. Apple refuses an icon with an alpha channel; a shape must have a transparent corner and something to see. */
export function iconProblem(bytes: Buffer, kind: 'icon' | 'shape' = 'icon'): string | null {
  const parts = partsOf(bytes);
  if (!parts) return 'it is not a whole PNG';
  const [width, height, colourType] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[25]!];
  if (width !== 1024 || height !== 1024) return `it is ${width} × ${height}, not 1024 × 1024`;
  try {
    if (kind === 'shape') return !corner(bytes, parts).transparent ? 'its corner is not transparent' : blank(bytes, parts) ? 'there is nothing to see in it' : null;
    rowsOf(bytes, parts);
  } catch {
    return 'it is not a whole PNG';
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
