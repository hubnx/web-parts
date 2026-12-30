import {escapeHtml} from './html.ts';

/** Every live, public Hub Nexus app, in the order the sites list them. The one copy: each app's site imports it
 * and never keeps its own, since hand-kept copies drifted (one missed hubnx Meet and worded three rows differently).
 * An app's line is changed here, and every site picks it up at its next build. */
export type ListedSlug = 'write' | 'music' | 'video' | 'photo' | 'design' | 'agent' | 'meet' | 'typing' | 'globe' | 'desk';
/** An app not yet released shows the list on its own pages but isn't on it, since no site names an app before it
 * ships. It moves into ListedSlug, with its row, at its release. */
export type UnreleasedSlug = 'pdf';
export type AppSlug = ListedSlug | UnreleasedSlug;

export interface HubNexusApp {
  slug: ListedSlug;
  name: string;
  address: string;
  /** What it is, starting in lower case and without a final full stop, so it reads after the name or as a card. */
  line: string;
  /** Who it's for, when it isn't everyone: shown before the line ("For agencies: an AI front desk …"). */
  audience?: string;
}

const hubNexusApps: readonly HubNexusApp[] = [
  {slug: 'write', name: 'hubnx Write', address: 'https://www.hubnx.com/apps/write',
    line: 'a free Markdown editor for Mac, Windows and Linux that opens your Obsidian vault as it is'},
  {slug: 'music', name: 'hubnx Music', address: 'https://music.hubnx.com',
    line: 'a free app for Mac, Windows and Linux that makes full songs with vocals on your own computer'},
  {slug: 'video', name: 'hubnx Video', address: 'https://video.hubnx.com',
    line: 'a free video editor for Mac, Windows and Linux that captions your talk, cuts the long pauses and makes vertical shorts'},
  {slug: 'photo', name: 'hubnx Photo', address: 'https://photo.hubnx.com',
    line: 'a free photo editor in your browser that removes backgrounds, enlarges small pictures and resizes for every platform'},
  {slug: 'design', name: 'hubnx Design', address: 'https://design.hubnx.com',
    line: 'a free design app in your browser with templates for posts, flyers, logos and slides, and no watermark on any download'},
  {slug: 'agent', name: 'hubnx Agent', address: 'https://agent.hubnx.com',
    line: 'a free, open-source AI agent for Mac, Windows and Linux that asks before it acts and shows what it did'},
  {slug: 'meet', name: 'hubnx Meet', address: 'https://meet.hubnx.com',
    line: 'a free booking page that people book from without an account; it checks your calendar right before every booking'},
  {slug: 'typing', name: 'hubnx Typing', address: 'https://typing.hubnx.com',
    line: 'free touch-typing practice in your browser that lights the right finger for every key'},
  {slug: 'globe', name: 'hubnx Globe', address: 'https://globe.hubnx.com',
    line: 'a free 3D world map with the MGRS and UTM grids, from space down to any street'},
  {slug: 'desk', name: 'hubnx Desk', address: 'https://desk.hubnx.com',
    line: 'an AI front desk for the local businesses you serve', audience: 'for agencies'},
];

/** Every app but the one asking, for a site that draws the list its own way. */
export function otherApps(self: AppSlug): HubNexusApp[] {
  return hubNexusApps.filter(app => app.slug !== self);
}

/** The words under an app's name on its card: a sentence, its first letter the only one changed. */
export function cardLine(app: HubNexusApp): string {
  const text = app.audience ? `${app.audience}: ${app.line}` : app.line;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** The cards for a site's *More from Hub Nexus* section, under the site's own heading; styled by web-parts.css. */
export function moreFromHubNexus({self}: {self: AppSlug}): string {
  const cards = otherApps(self).map(app =>
    `<li><a href="${escapeHtml(app.address)}"><strong>${escapeHtml(app.name)}</strong></a>` +
    `<span>${escapeHtml(cardLine(app))}</span></li>`);
  return `<div class="more-from-hub-nexus"><ul>${cards.join('')}</ul></div>`;
}
