import {describe, expect, it} from 'vitest';
import {escapeHtml} from './html.ts';
import {cardLine, moreFromHubNexus, otherApps, type ListedSlug, type UnreleasedSlug} from './more-from-hub-nexus.ts';

const slugs: ListedSlug[] = ['write', 'music', 'video', 'agent', 'meet', 'typing', 'globe', 'desk'];
const cards = (html: string) => html.match(/<li>/g)?.length ?? 0;
// Every row, each read from a list that isn't its own app's.
const everyApp = slugs.map(slug => otherApps(slug === 'write' ? 'music' : 'write').find(app => app.slug === slug)!);

// The rule each test guards: docs/brand.md › More from Hub Nexus (hubnx-apps), one list every site imports.
describe('More from Hub Nexus', () => {
  it('an unreleased app shows every listed app on its own pages, and no site lists it', () => {
    for (const self of ['photo', 'design', 'pdf'] as UnreleasedSlug[]) {
      expect(otherApps(self).map(app => app.slug)).toEqual(slugs);
      expect(cards(moreFromHubNexus({self}))).toBe(slugs.length);
    }
  });

  it('never lists the site it is on, and lists every other app once', () => {
    for (const self of slugs) {
      const html = moreFromHubNexus({self});
      const others = otherApps(self);
      expect(others.map(app => app.slug)).not.toContain(self);
      expect(others).toHaveLength(slugs.length - 1);
      expect(cards(html)).toBe(slugs.length - 1);
      for (const app of others) expect(html.split(`<strong>${escapeHtml(app.name)}</strong>`)).toHaveLength(2);
    }
  });

  it('names Desk for agencies, before its line, as brand.md words it', () => {
    const desk = otherApps('video').find(app => app.slug === 'desk');
    expect(desk && cardLine(desk)).toBe('For agencies: an AI front desk for the local businesses you serve.');
  });

  it('links every app over https, by its hubnx name', () => {
    expect(everyApp.map(app => app.slug)).toEqual(slugs);
    for (const app of everyApp) {
      expect(app.address).toMatch(/^https:\/\/[a-z.]+\.hubnx\.com(\/|$)/);
      expect(app.name).toMatch(/^hubnx [A-Z][a-z]+$/);
    }
  });

  it('writes each card as a sentence: a capital first letter, one full stop, nothing else changed', () => {
    for (const app of everyApp) {
      const line = cardLine(app);
      expect(line.charAt(0)).toBe(line.charAt(0).toUpperCase());
      expect(line.endsWith('.') && !line.endsWith('..')).toBe(true);
      expect(line.slice(1).toLowerCase()).toContain(app.line.slice(1).toLowerCase());
      expect(app.line.charAt(0)).toBe(app.line.charAt(0).toLowerCase());
    }
  });

  it('carries every name, line and address escaped, so a row may hold any character', () => {
    const html = moreFromHubNexus({self: 'music'});
    for (const app of otherApps('music')) {
      expect(html).toContain(`href="${escapeHtml(app.address)}"`);
      expect(html).toContain(`<span>${escapeHtml(cardLine(app))}</span>`);
    }
  });
});
