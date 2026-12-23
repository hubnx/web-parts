// Tells a page that drew itself from one that didn't, by its picture.

/** The top and bottom tenth hold the phone's own clock and bar, which are there whatever the page did. */
const Edge = 0.1;

/** How much of a picture's middle is one single colour, from 0 to 1. Takes a BMP, whose pixels are not packed. */
export function oneColourShare(bmp: Buffer): number {
  const bits = bmp.length > 54 && bmp.toString('latin1', 0, 2) === 'BM' ? bmp.readUInt16LE(28) : 0;
  if (bits !== 24 && bits !== 32) throw new Error('This is no BMP of whole colours.');
  const [start, width, height] = [bmp.readUInt32LE(10), bmp.readInt32LE(18), Math.abs(bmp.readInt32LE(22))];
  const pixel = bits / 8;
  const row = Math.ceil((width * pixel) / 4) * 4;
  const counts = new Map<number, number>();
  let seen = 0;
  for (let y = Math.ceil(height * Edge); y < height * (1 - Edge); y += 2) {
    for (let x = 0; x < width; x += 2) {
      const colour = bmp.readUIntLE(start + y * row + x * pixel, 3);
      counts.set(colour, (counts.get(colour) ?? 0) + 1);
      seen++;
    }
  }
  // One by one: a photograph has more colours than a function takes arguments.
  let most = 0;
  for (const count of counts.values()) most = Math.max(most, count);
  return most / seen;
}

/** One line of small words is already more than the rest of this. */
export const isBlank = (bmp: Buffer): boolean => oneColourShare(bmp) > 0.998;
