// Small whole PNGs for the tests, of one colour, in each of the ways a PNG can hold one.

import {crc32, deflateSync} from 'node:zlib';

function part(name: string, bytes: Buffer): Buffer {
  const named = Buffer.concat([Buffer.from(name, 'latin1'), bytes]);
  const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  size.writeUInt32BE(bytes.length);
  sum.writeUInt32BE(crc32(named));
  return Buffer.concat([size, named, sum]);
}

/** `kind` is the PNG's own number: 0 grey, 2 colour, 3 a table of colours, 4 and 6 the first two with transparency. */
export function png({width = 4, height = width, kind = 2, bits = 8, colour = [0, 0, 0], alpha = 255, more = []}: {width?: number; height?: number; kind?: number; bits?: number; colour?: number[]; alpha?: number; more?: [string, Buffer][]}): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([bits, kind], 8);
  const whole = (values: number[]) => values.flatMap(value => (bits === 16 ? [value, value] : [value]));
  const pixel = kind === 3 ? [1] : whole([...(kind === 0 || kind === 4 ? colour.slice(0, 1) : colour), ...(kind === 4 || kind === 6 ? [alpha] : [])]);
  const row = Buffer.from([0, ...Array.from({length: width}, () => pixel).flat()]);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    part('IHDR', header),
    ...(kind === 3 ? [part('PLTE', Buffer.from([9, 9, 9, ...colour]))] : []),
    ...more.map(([name, bytes]) => part(name, bytes)),
    part('IDAT', deflateSync(Buffer.concat(Array.from({length: height}, () => row)))),
    part('IEND', Buffer.alloc(0)),
  ]);
}
