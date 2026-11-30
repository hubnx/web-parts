// Every social platform's picture sizes, in the one list hubnx Photo (Resize for every platform) and hubnx Design
// (resize a design) both import. Platforms change their sizes, so each size cites the page it was read on and the day.
// The array's order is the order both apps show it in: most used first.
// Print and other non-platform sizes (letter, A4, posters, slides) belong to hubnx Design's own module, not here.

export type PlatformId = 'instagram' | 'facebook' | 'youtube' | 'x' | 'linkedin' | 'tiktok' | 'pinterest';

/**
 * Stored in documents (hubnx Design keeps it in its files), so once published an id never changes and is never
 * reused. A size the platform changes keeps its id with new numbers; a size it drops stays, marked `retired`.
 */
export type PlatformSizeId = `${PlatformId}.${string}`;

/**
 * The job a size is for. Design offers sizes by job, since an aspect ratio can't tell a 16:9 YouTube thumbnail from
 * a 16:9 X post, and a profile circle must never be offered for a flyer.
 */
export type PlatformSizeKind = 'post' | 'story' | 'cover' | 'thumbnail' | 'profile' | 'ad';

/** A rectangle in the size's own pixels, from its top-left corner. */
export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlatformSource {
  url: string;
  /** The day the number was read on that page, as YYYY-MM-DD. */
  checked: string;
  /** false when no page of the platform's own states it, and the number is the most-cited outside figure. */
  official: boolean;
}

export interface PlatformSize {
  id: PlatformSizeId;
  platform: PlatformId;
  /** English label; translations come from the strings the apps share, once they exist. */
  name: string;
  kind: PlatformSizeKind;
  width: number;
  height: number;
  /** How the platform shows it: a profile picture is cut to the circle inside the square. */
  shape: 'rectangle' | 'circle';
  /**
   * Where the subject must stay to be seen in every view, clear of the platform's own buttons, bars and crops. Where
   * views differ, it's their intersection. Design keeps every text layer and key shape inside it when it re-flows.
   */
  safe: Rectangle;
  /** What some view hides, drawn over (a story's bars) or cropped away (the profile grid's tile), for a guide overlay. */
  covered: readonly Rectangle[];
  minimum?: {width: number; height: number};
  maxBytes?: number;
  source: PlatformSource;
  /** Set to the day the platform stopped offering it; kept so documents that stored the id still open. */
  retired?: string;
}

const megabytes = (count: number) => count * 1024 * 1024;

/** Nothing hidden: the whole picture is safe. */
function allSafe(width: number, height: number): Pick<PlatformSize, 'safe' | 'covered'> {
  return {safe: {x: 0, y: 0, width, height}, covered: []};
}

/** A band hidden along each edge; the safe area is what's left in the middle. */
function edgeBands(width: number, height: number, bands: {top?: number; right?: number; bottom?: number; left?: number}): Pick<PlatformSize, 'safe' | 'covered'> {
  const {top = 0, right = 0, bottom = 0, left = 0} = bands;
  const covered: Rectangle[] = [];
  if (top) covered.push({x: 0, y: 0, width, height: top});
  if (bottom) covered.push({x: 0, y: height - bottom, width, height: bottom});
  if (left) covered.push({x: 0, y: top, width: left, height: height - top - bottom});
  if (right) covered.push({x: width - right, y: top, width: right, height: height - top - bottom});
  return {safe: {x: left, y: top, width: width - left - right, height: height - top - bottom}, covered};
}

/** Shown as the circle inside the square; the safe area is the square inside that circle. */
function circle(side: number): Pick<PlatformSize, 'shape' | 'safe' | 'covered'> {
  const inset = Math.ceil(side * (1 - Math.SQRT1_2) / 2);
  return {shape: 'circle', safe: {x: inset, y: inset, width: side - 2 * inset, height: side - 2 * inset}, covered: []};
}

const checked = '2026-11-29';
const official = (url: string): PlatformSource => ({url, checked, official: true});
const unofficial = (url: string): PlatformSource => ({url, checked, official: false});

// Instagram: posts are 1080 wide, from 1.91:1 to 3:4 (1080×566 to 1080×1440). Since January 2025 the profile grid
// shows each post as a 3:4 tile cropped from its middle (Adam Mosseri's announcement; no help page states it), so a
// post's safe area is that tile.
const instagramPosts = official('https://help.instagram.com/1631821640426723');
// Meta states no organic story size; its Ads Guide's is used for both Instagram's and Facebook's stories, with its
// safe zone: 14% of the top, 35% of the bottom and 6% of each side kept clear.
const instagramStory = official('https://www.facebook.com/business/ads-guide/update/image/instagram-story');
const facebookStory = official('https://www.facebook.com/business/ads-guide/update/image/facebook-story');
const storyBands = {top: 358, bottom: 896, left: 86, right: 86}; // 14%, 35% and 6% of 1440×2560
const facebookFeed = official('https://www.facebook.com/business/ads-guide/update/image/facebook-feed');
const facebookPage = official('https://www.facebook.com/help/125379114252045');
const youtubeThumbnail = official('https://support.google.com/youtube/answer/72431');
const youtubeChannel = official('https://support.google.com/youtube/answer/10456525');
// X shows a single picture uncropped anywhere from 2:1 to 3:4 (help.x.com/en/using-x/posting-gifs-and-pictures);
// its two recommended sizes are on its ad specifications page.
const xPictures = official('https://business.x.com/en/help/campaign-setup/creative-ad-specifications-old');
const xProfile = official('https://help.x.com/en/managing-your-account/how-to-customize-your-profile');
const linkedinFeed = official('https://www.linkedin.com/help/lms/answer/a426534');
const linkedinLink = official('https://www.linkedin.com/help/linkedin/answer/a563309');
const linkedinProfile = official('https://www.linkedin.com/help/linkedin/answer/a549049');
// TikTok's safe zone is measured from its own ad template (drawn at 720×1280, scaled ×1.5): bands of 240 at the top,
// 660 at the bottom and 120 at each side, and its buttons' column at x 780–960 from y 840 down.
const tiktokPost = official('https://ads.tiktok.com/help/article/video-ads-specifications');

export const platformSizes: readonly PlatformSize[] = [
  {id: 'instagram.post-4x5', platform: 'instagram', name: 'Post, portrait 4:5', kind: 'post', width: 1080, height: 1350, shape: 'rectangle',
    ...edgeBands(1080, 1350, {left: 34, right: 34}), minimum: {width: 320, height: 400}, source: instagramPosts},
  {id: 'instagram.story', platform: 'instagram', name: 'Story or reel', kind: 'story', width: 1440, height: 2560, shape: 'rectangle',
    ...edgeBands(1440, 2560, storyBands), minimum: {width: 500, height: 889}, maxBytes: megabytes(30), source: instagramStory},
  {id: 'instagram.post-1x1', platform: 'instagram', name: 'Post, square', kind: 'post', width: 1080, height: 1080, shape: 'rectangle',
    ...edgeBands(1080, 1080, {left: 135, right: 135}), minimum: {width: 320, height: 320}, source: instagramPosts},
  {id: 'instagram.post-3x4', platform: 'instagram', name: 'Post, portrait 3:4', kind: 'post', width: 1080, height: 1440, shape: 'rectangle',
    ...allSafe(1080, 1440), minimum: {width: 320, height: 427}, source: instagramPosts},
  {id: 'tiktok.post', platform: 'tiktok', name: 'Photo or video cover', kind: 'story', width: 1080, height: 1920, shape: 'rectangle',
    safe: {x: 120, y: 240, width: 660, height: 1020},
    covered: [
      {x: 0, y: 0, width: 1080, height: 240},
      {x: 0, y: 1260, width: 1080, height: 660},
      {x: 0, y: 240, width: 120, height: 1020},
      {x: 960, y: 240, width: 120, height: 1020},
      {x: 780, y: 840, width: 180, height: 420},
    ],
    minimum: {width: 540, height: 960}, maxBytes: megabytes(20), source: tiktokPost},
  // YouTube recommends 3840×2160 since 2026; 1280×720 still works. The duration badge covers about the bottom-right
  // 750×300 (an outside measurement), so the safe area keeps text above the bottom band where the badge and progress
  // bar sit.
  {id: 'youtube.thumbnail', platform: 'youtube', name: 'Video thumbnail', kind: 'thumbnail', width: 3840, height: 2160, shape: 'rectangle',
    safe: {x: 0, y: 0, width: 3840, height: 1860}, covered: [{x: 3090, y: 1860, width: 750, height: 300}],
    minimum: {width: 640, height: 360}, maxBytes: megabytes(50), source: youtubeThumbnail},
  {id: 'facebook.post-4x5', platform: 'facebook', name: 'Post, portrait 4:5', kind: 'post', width: 1440, height: 1800, shape: 'rectangle',
    ...allSafe(1440, 1800), minimum: {width: 600, height: 750}, maxBytes: megabytes(30), source: facebookFeed},
  {id: 'facebook.story', platform: 'facebook', name: 'Story or reel', kind: 'story', width: 1440, height: 2560, shape: 'rectangle',
    ...edgeBands(1440, 2560, storyBands), minimum: {width: 500, height: 889}, maxBytes: megabytes(30), source: facebookStory},
  {id: 'x.post-landscape', platform: 'x', name: 'Post, landscape', kind: 'post', width: 1200, height: 628, shape: 'rectangle',
    ...allSafe(1200, 628), maxBytes: megabytes(5), source: xPictures},
  {id: 'x.post-square', platform: 'x', name: 'Post, square', kind: 'post', width: 1200, height: 1200, shape: 'rectangle',
    ...allSafe(1200, 1200), maxBytes: megabytes(5), source: xPictures},
  {id: 'linkedin.post-landscape', platform: 'linkedin', name: 'Post, landscape', kind: 'post', width: 1200, height: 627, shape: 'rectangle',
    ...allSafe(1200, 627), source: linkedinLink},
  {id: 'linkedin.post-square', platform: 'linkedin', name: 'Post, square', kind: 'post', width: 1200, height: 1200, shape: 'rectangle',
    ...allSafe(1200, 1200), minimum: {width: 360, height: 360}, maxBytes: megabytes(5), source: linkedinFeed},
  // Pins taller than 2:3 may be cut off in feeds, so 2:3 is the safe shape.
  {id: 'pinterest.pin', platform: 'pinterest', name: 'Pin', kind: 'post', width: 1000, height: 1500, shape: 'rectangle',
    ...allSafe(1000, 1500), maxBytes: megabytes(20), source: official('https://help.pinterest.com/en/business/article/pinterest-product-specs')},
  {id: 'instagram.post-landscape', platform: 'instagram', name: 'Post, landscape', kind: 'post', width: 1080, height: 566, shape: 'rectangle',
    ...edgeBands(1080, 566, {left: 328, right: 328}), minimum: {width: 320, height: 168}, source: instagramPosts},
  // Under 600×315, a shared link's picture shows as a small thumbnail instead.
  {id: 'facebook.post-landscape', platform: 'facebook', name: 'Link or post, landscape', kind: 'post', width: 1200, height: 630, shape: 'rectangle',
    ...allSafe(1200, 630), minimum: {width: 600, height: 315}, maxBytes: megabytes(8), source: official('https://developers.facebook.com/docs/sharing/webmasters/images')},
  {id: 'linkedin.post-portrait', platform: 'linkedin', name: 'Post, portrait 4:5', kind: 'post', width: 720, height: 900, shape: 'rectangle',
    ...allSafe(720, 900), minimum: {width: 360, height: 450}, maxBytes: megabytes(5), source: linkedinFeed},
  // A TV shows all of it, a computer the full-width middle strip, a phone only the centred 1546×423.
  {id: 'youtube.banner', platform: 'youtube', name: 'Channel banner', kind: 'cover', width: 2560, height: 1440, shape: 'rectangle',
    ...edgeBands(2560, 1440, {top: 508, bottom: 508, left: 507, right: 507}), minimum: {width: 2048, height: 1152}, maxBytes: megabytes(6), source: youtubeChannel},
  // Phones show a centred 2.4:1 crop; the help page's "16:9" for computers can't fit 851×315, so only the phone's crop
  // is trusted here.
  {id: 'facebook.cover', platform: 'facebook', name: 'Page cover', kind: 'cover', width: 851, height: 315, shape: 'rectangle',
    ...edgeBands(851, 315, {left: 48, right: 47}), minimum: {width: 400, height: 150}, source: facebookPage},
  // The profile picture covers the header's bottom left; no page gives its size, so the safe area doesn't exclude it.
  {id: 'x.header', platform: 'x', name: 'Header', kind: 'cover', width: 1500, height: 500, shape: 'rectangle',
    ...edgeBands(1500, 500, {top: 60, bottom: 60}), source: xProfile},
  // The profile photo covers the bottom left here too, by an amount no page gives.
  {id: 'linkedin.personal-cover', platform: 'linkedin', name: 'Profile cover', kind: 'cover', width: 1584, height: 396, shape: 'rectangle',
    ...allSafe(1584, 396), maxBytes: megabytes(8), source: linkedinProfile},
  {id: 'linkedin.company-cover', platform: 'linkedin', name: 'Company page cover', kind: 'cover', width: 1512, height: 256, shape: 'rectangle',
    ...allSafe(1512, 256), maxBytes: megabytes(3), source: linkedinLink},
  {id: 'facebook.event-cover', platform: 'facebook', name: 'Event cover', kind: 'cover', width: 1920, height: 1005, shape: 'rectangle',
    ...allSafe(1920, 1005), source: unofficial('https://sproutsocial.com/insights/facebook-event-cover-photos/')},
  {id: 'instagram.profile', platform: 'instagram', name: 'Profile picture', kind: 'profile', width: 320, height: 320,
    ...circle(320), source: unofficial('https://learn.g2.com/instagram-profile-picture-size')},
  {id: 'facebook.profile', platform: 'facebook', name: 'Profile picture', kind: 'profile', width: 320, height: 320,
    ...circle(320), source: facebookPage},
  {id: 'youtube.profile', platform: 'youtube', name: 'Profile picture', kind: 'profile', width: 800, height: 800,
    ...circle(800), maxBytes: megabytes(15), source: unofficial('https://www.capcut.com/resource/youtube-profile-picture-size')},
  {id: 'x.profile', platform: 'x', name: 'Profile picture', kind: 'profile', width: 400, height: 400,
    ...circle(400), source: xProfile},
  {id: 'linkedin.profile', platform: 'linkedin', name: 'Profile picture', kind: 'profile', width: 400, height: 400,
    ...circle(400), maxBytes: megabytes(8), source: linkedinProfile},
  {id: 'linkedin.logo', platform: 'linkedin', name: 'Company logo', kind: 'profile', width: 400, height: 400, shape: 'rectangle',
    ...allSafe(400, 400), minimum: {width: 268, height: 268}, maxBytes: megabytes(3), source: linkedinLink},
  {id: 'tiktok.profile', platform: 'tiktok', name: 'Profile picture', kind: 'profile', width: 200, height: 200,
    ...circle(200), source: unofficial('https://instasize.com/size-guides/tiktok/profile-photo')},
];

const sizesById = new Map(platformSizes.map((size) => [size.id, size]));

export function platformSize(id: PlatformSizeId): PlatformSize | undefined {
  return sizesById.get(id);
}
