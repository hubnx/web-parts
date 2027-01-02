// Small whole PNGs for the tests, of one colour, in each of the ways a PNG can hold one.

import {crc32, deflateSync} from 'node:zlib';

function part(name: string, bytes: Buffer): Buffer {
  const named = Buffer.concat([Buffer.from(name, 'latin1'), bytes]);
  const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  size.writeUInt32BE(bytes.length);
  sum.writeUInt32BE(crc32(named));
  return Buffer.concat([size, named, sum]);
}

/**
 * `kind` is the PNG's own number: 0 grey, 2 colour, 3 a table of colours, 4 and 6 the first two with transparency. `packing` is the way
 * its rows are packed, 0 to 4, and `last` the bytes of its last pixel as they stand there, for a picture with something to see.
 */
export function png({width = 4, height = width, kind = 2, bits = 8, colour = [0, 0, 0], alpha = 255, packing = 0, last = [], more = []}: {width?: number; height?: number; kind?: number; bits?: number; colour?: number[]; alpha?: number; packing?: number; last?: number[]; more?: [string, Buffer][]}): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([bits, kind], 8);
  const whole = (values: number[]) => values.flatMap(value => (bits === 16 ? [value, value] : [value]));
  const pixel = kind === 3 ? [1] : whole([...(kind === 0 || kind === 4 ? colour.slice(0, 1) : colour), ...(kind === 4 || kind === 6 ? [alpha] : [])]);
  // One colour over and over: in the top row its first pixel and each other one, then the same for every row below.
  const [none, half] = [pixel.map(() => 0), pixel.map(value => value - (value >> 1))];
  const [top, along, first, rest] = [[pixel, pixel, pixel, pixel], [pixel, none, pixel, none], [pixel, pixel, none, none], [pixel, half, half, none], [pixel, none, none, none]][packing]!;
  const row = (one: number[], others: number[]) => Buffer.from([packing, ...one, ...Array.from({length: width - 1}, () => others).flat()]);
  const below = row(first!, rest!);
  const rows = Buffer.concat([row(top!, along!), ...Array.from({length: height - 1}, () => below)]);
  rows.set(last, rows.length - last.length);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    part('IHDR', header),
    ...(kind === 3 ? [part('PLTE', Buffer.from([9, 9, 9, ...colour]))] : []),
    ...more.map(([name, bytes]) => part(name, bytes)),
    part('IDAT', deflateSync(rows)),
    part('IEND', Buffer.alloc(0)),
  ]);
}
