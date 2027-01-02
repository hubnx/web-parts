import {describe, expect, it} from 'vitest';
import {png} from './png-for-tests.ts';
import {cornerColour, iconProblem} from './png.ts';

describe('an icon', () => {
  it('passes at 1024 pixels with no transparency', () => {
    expect(iconProblem(png({width: 1024}))).toBeNull();
    expect(iconProblem(png({width: 1024, kind: 3, more: [['tEXt', Buffer.from('tRNS')]]}))).toBeNull();
  });

  it('is refused at another size, by its size', () => {
    expect(iconProblem(png({width: 512}))).toContain('512 × 512');
    expect(iconProblem(png({width: 1024, height: 1000}))).toContain('1024 × 1000');
  });

  it('is refused when it can hold transparency, in either of a PNG’s two ways', () => {
    expect(iconProblem(png({width: 1024, kind: 6}))).toContain('transparency');
    expect(iconProblem(png({width: 1024, kind: 4}))).toContain('transparency');
    expect(iconProblem(png({width: 1024, kind: 3, more: [['tRNS', Buffer.from([0])]]}))).toContain('transparency');
  });

  it('is refused when it is no PNG, or not a whole one', () => {
    for (const bytes of [Buffer.alloc(0), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), png({width: 1024}).subarray(0, -1), png({width: 1024}).subarray(0, 33)]) {
      expect(iconProblem(bytes)).toBe('it is not a whole PNG');
    }
  });

  it('has a colour at its corner, however the PNG holds it', () => {
    const colour = [47, 69, 184];
    for (const [kind, bits] of [[2, 8], [2, 16], [3, 8]] as const) expect(cornerColour(png({kind, bits, colour}))).toBe('#2f45b8');
    expect(cornerColour(png({kind: 0, colour: [200]}))).toBe('#c8c8c8');
  });
});

describe('an icon shape', () => {
  it('passes at 1024 pixels when its corner is transparent and something shows, however the PNG holds it', () => {
    for (const options of [
      {width: 1024, kind: 6, bits: 8, colour: [255, 255, 255], alpha: 0, last: [255, 255, 255, 255]},
      {width: 1024, kind: 6, bits: 16, colour: [255, 255, 255], alpha: 0, last: Array(8).fill(255) as number[]},
      {width: 1024, kind: 4, bits: 8, colour: [255], alpha: 0, last: [255, 255]},
      {width: 1024, kind: 4, bits: 16, colour: [255], alpha: 0, last: Array(4).fill(255) as number[]},
      {width: 1024, kind: 3, colour: [255, 255, 255], last: [0], more: [['tRNS', Buffer.from([255, 0])]] as [string, Buffer][]},
      {width: 1024, kind: 0, colour: [200], last: [0], more: [['tRNS', Buffer.from([0, 200])]] as [string, Buffer][]},
      {width: 1024, kind: 2, colour: [10, 20, 30], last: [0, 0, 0], more: [['tRNS', Buffer.from([0, 10, 0, 20, 0, 30])]] as [string, Buffer][]},
    ]) {
      expect(iconProblem(png(options), 'shape')).toBeNull();
      expect(iconProblem(png({...options, last: []}), 'shape')).toBe('there is nothing to see in it');
    }
  });

  it('is looked at whole, in every way its rows can be packed', () => {
    for (const packing of [0, 1, 2, 3, 4]) {
      const empty = {width: 1024, kind: 6, colour: [255, 255, 255], alpha: 0, packing};
      expect(iconProblem(png(empty), 'shape'), `${packing}`).toBe('there is nothing to see in it');
      expect(iconProblem(png({...empty, last: [0, 0, 0, 255]}), 'shape'), `${packing}`).toBeNull();
    }
  });

  it('is refused when its corner is not transparent', () => {
    for (const options of [
      {width: 1024, kind: 2, colour: [255, 255, 255]},
      {width: 1024, kind: 6, colour: [255, 255, 255], alpha: 255},
      {width: 1024, kind: 6, colour: [255, 255, 255], alpha: 128},
      {width: 1024, kind: 6, bits: 16, colour: [255, 255, 255], alpha: 1},
      {width: 1024, kind: 4, colour: [255], alpha: 255},
      {width: 1024, kind: 3, colour: [255, 255, 255]},
      {width: 1024, kind: 3, colour: [255, 255, 255], more: [['tRNS', Buffer.from([0, 255])]] as [string, Buffer][]},
      {width: 1024, kind: 0, colour: [200], more: [['tRNS', Buffer.from([0, 199])]] as [string, Buffer][]},
    ]) expect(iconProblem(png(options), 'shape')).toContain('transparent');
  });

  it('is refused at another size or when it is no whole PNG', () => {
    expect(iconProblem(png({width: 512, kind: 6, alpha: 0}), 'shape')).toContain('512 × 512');
    expect(iconProblem(Buffer.from('not a png'), 'shape')).toBe('it is not a whole PNG');
    expect(iconProblem(png({width: 1024, kind: 6, alpha: 0}).subarray(0, -1), 'shape')).toBe('it is not a whole PNG');
    const broken = Buffer.from(png({width: 1024, kind: 6, alpha: 0}));
    const at = broken.indexOf('IDAT') + 5;
    broken[at] = broken[at]! ^ 0xff;
    expect(iconProblem(broken, 'shape')).toBe('it is not a whole PNG');
    const fewerRows = png({width: 1024, height: 1000});
    fewerRows.writeUInt32BE(1024, 20);
    for (const kind of ['icon', 'shape'] as const) expect(iconProblem(fewerRows, kind)).toBe('it is not a whole PNG');
  });
});
