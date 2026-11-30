import {describe, expect, it} from 'vitest';
import {platformSize, platformSizes, type PlatformSize, type Rectangle} from './platform-sizes.ts';

const inside = (rectangle: Rectangle, size: PlatformSize) =>
  rectangle.x >= 0 && rectangle.y >= 0 && rectangle.x + rectangle.width <= size.width && rectangle.y + rectangle.height <= size.height;
const overlaps = (a: Rectangle, b: Rectangle) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('every platform size is one a document can store and an app can draw', () => {
  it('gives each size its own id, under its own platform, so a stored id always means one size', () => {
    const ids = platformSizes.map((size) => size.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const size of platformSizes) expect(size.id).toMatch(new RegExp(`^${size.platform}\\.[a-z0-9]+(-[a-z0-9]+)*$`));
  });

  it('finds each size by its id, and nothing for an id it does not know', () => {
    for (const size of platformSizes) expect(platformSize(size.id)).toBe(size);
    expect(platformSize('instagram.not-a-size')).toBeUndefined();
  });

  it('has whole, positive pixel sizes', () => {
    for (const size of platformSizes) {
      expect(Number.isInteger(size.width) && size.width > 0, size.id).toBe(true);
      expect(Number.isInteger(size.height) && size.height > 0, size.id).toBe(true);
    }
  });

  it('keeps the safe area inside the picture, not empty, and clear of everything the platform covers', () => {
    for (const size of platformSizes) {
      expect(inside(size.safe, size), size.id).toBe(true);
      expect(size.safe.width > 0 && size.safe.height > 0, size.id).toBe(true);
      for (const covered of size.covered) {
        expect(inside(covered, size), size.id).toBe(true);
        expect(overlaps(covered, size.safe), `${size.id} covers its own safe area`).toBe(false);
      }
    }
  });

  it('shows a circle only for a square, and keeps its safe area inside that circle', () => {
    for (const size of platformSizes.filter((candidate) => candidate.shape === 'circle')) {
      expect(size.width, size.id).toBe(size.height);
      const radius = size.width / 2;
      const corner = Math.hypot(size.safe.x - radius, size.safe.y - radius);
      expect(corner <= radius, size.id).toBe(true);
    }
  });

  it('never asks for less than the platform\'s own minimum', () => {
    for (const size of platformSizes) {
      if (!size.minimum) continue;
      expect(size.minimum.width <= size.width && size.minimum.height <= size.height, size.id).toBe(true);
    }
  });

  it('cites an https page and the day it was read, which is never in the future', () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const size of platformSizes) {
      expect(size.source.url, size.id).toMatch(/^https:\/\//);
      expect(size.source.checked, size.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(size.source.checked)), size.id).toBe(false);
      expect(size.source.checked <= today, size.id).toBe(true);
    }
  });

  it('keeps Instagram posts within the shapes Instagram accepts, 1.91:1 to 3:4', () => {
    for (const size of platformSizes.filter((candidate) => candidate.platform === 'instagram' && candidate.kind === 'post')) {
      const ratio = size.width / size.height;
      expect(ratio <= 1.91 + 0.01 && ratio >= 3 / 4 - 0.01, size.id).toBe(true);
    }
  });
});
