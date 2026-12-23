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
