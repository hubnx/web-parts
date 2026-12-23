// What a simulator's picture says: whether the page drew itself, and whether the phone's own clock over it can be read.

/** The top and bottom tenth hold the phone's own clock and bar, which are there whatever the page did. */
const Edge = 0.1;

/** How often each colour comes in a part of a picture, given in shares of the whole. Takes a BMP, whose pixels are not packed. */
function coloursIn(bmp: Buffer, {top = 0, bottom = 1, right = 1}): Map<number, number> {
  const bits = bmp.length > 54 && bmp.toString('latin1', 0, 2) === 'BM' ? bmp.readUInt16LE(28) : 0;
  if (bits !== 24 && bits !== 32) throw new Error('This is no BMP of whole colours.');
  const [start, width, tall] = [bmp.readUInt32LE(10), bmp.readInt32LE(18), bmp.readInt32LE(22)];
  const height = Math.abs(tall);
  const pixel = bits / 8;
  const row = Math.ceil((width * pixel) / 4) * 4;
  const counts = new Map<number, number>();
  for (let y = Math.ceil(height * top); y < height * bottom; y += 2) {
    for (let x = 0; x < width * right; x += 2) {
      // Below zero the rows go down from the top, above it up from the foot.
      const colour = bmp.readUIntLE(start + (tall < 0 ? y : height - 1 - y) * row + x * pixel, 3);
      counts.set(colour, (counts.get(colour) ?? 0) + 1);
    }
  }
  return counts;
}

/** How much of a picture's middle is one single colour, from 0 to 1. */
export function oneColourShare(bmp: Buffer): number {
  // One by one: a photograph has more colours than a function takes arguments.
  let [most, seen] = [0, 0];
  for (const count of coloursIn(bmp, {top: Edge, bottom: 1 - Edge}).values()) [most, seen] = [Math.max(most, count), seen + count];
  return most / seen;
}

/** One line of small words is already more than the rest of this. */
export const isBlank = (bmp: Buffer): boolean => oneColourShare(bmp) > 0.998;

/** How bright a colour is, from 0 to 1, as the web's rules for contrast count it. */
function brightness(colour: number): number {
  const [blue, green, red] = [colour & 255, (colour >> 8) & 255, colour >> 16].map(part => (part <= 10 ? part / 3294 : ((part / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** A clock covers more of its strip than this, 2.2% on the largest iPhone, and a line or a speck of the page less. */
const LeastClock = 0.01;

/**
 * The contrast, from 1 to 21, of the phone's own clock with what is behind it, in the strip `share` of the picture's height at its
 * top. The left third says it: every phone writes there, and an iPhone's black camera is past it.
 */
export function clockContrast(bmp: Buffer, share: number): number {
  const counts = [...coloursIn(bmp, {bottom: share, right: 1 / 3})];
  const [behind] = counts.reduce((most, one) => (one[1] > most[1] ? one : most));
  const under = brightness(behind) + 0.05;
  const contrasts = counts.map(([colour, count]) => ({contrast: Math.max((brightness(colour) + 0.05) / under, under / (brightness(colour) + 0.05)), count}));
  let left = LeastClock * counts.reduce((sum, [, count]) => sum + count, 0);
  return contrasts.sort((a, b) => b.contrast - a.contrast).find(({count}) => (left -= count) <= 0)!.contrast;
}
