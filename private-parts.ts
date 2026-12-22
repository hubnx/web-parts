// What a report's picture (page-picture.ts) keeps out of its copy of the page: every part marked `data-private`, with all
// that is in it. None of it is ever copied, so nothing on the page can bring it back. Empty boxes keep its place, so that
// the rest of the picture is where it is on the page.

/** What gives a box its size and its place among its neighbours. None of them paints anything. */
const PlaceStyles = [
  'display', 'position', 'float', 'clear', 'box-sizing', 'width', 'height', 'order', 'flex-grow', 'flex-shrink',
  'flex-basis', 'align-self', 'justify-self', 'grid-row-start', 'grid-row-end', 'grid-column-start', 'grid-column-end',
  'vertical-align', 'font', 'line-height', 'white-space', 'transform', 'transform-origin', 'translate', 'rotate', 'scale',
  ...['top', 'right', 'bottom', 'left'].flatMap(side => [
    side, `margin-${side}`, `padding-${side}`, `border-${side}-width`, `border-${side}-style`,
  ]),
];

/**
 * For one copy of the page. It is made part by part, from <body> down: a part is asked about (`mayCopy`), then each part in
 * it, and then its copy is ready (`keepPlaces`).
 */
export class PrivateParts {
  private readonly copied: Set<Node>;
  /**
   * For each element being copied, the innermost last, its children so far: empty boxes for a private one, null for a
   * copied one.
   */
  private readonly children: (Node | null)[][] = [[]];

  /** <body> itself is never asked about. */
  constructor(body: Element) {
    this.copied = new Set([body]);
  }

  /** Whether something copied is private, as when it was marked only after its copy was made. */
  areInCopy(): boolean {
    return [...this.copied].some(isPrivate);
  }

  mayCopy(part: Node): boolean {
    const siblings = this.children.at(-1)!;
    if (isPrivate(part)) {
      siblings.push(...emptyBoxes(part));
      return false;
    }
    siblings.push(null);
    this.copied.add(part);
    if (part.nodeType !== Node.TEXT_NODE) this.children.push([]);
    // A frame's page is an element of its own in the copy, and is never asked about.
    if (part.nodeName === 'IFRAME' && (part as HTMLIFrameElement).contentDocument?.documentElement) this.children.push([]);
    return true;
  }

  /** An element's copy, with its children in it: the empty boxes go in between them. */
  keepPlaces(copy: Node): void {
    const children = this.children.pop()!;
    // A custom element's own code may have filled its copy first, with parts nobody was asked about.
    const filled = /-/.test(copy.nodeName) ? copy.childNodes.length - children.filter(box => !box).length : 0;
    for (let n = 0; n < filled; n++) copy.firstChild!.remove();
    let next = copy.firstChild;
    for (const box of children) {
      if (box) copy.insertBefore(box, next);
      else next = next?.nextSibling ?? null;
    }
  }

  /**
   * The last look, just before the picture is painted, since some parts come in without being asked about. What an SVG <use>
   * shows is fetched from the page once the copy is made: it stays only when that was copied itself, whole. A file of
   * drawings, or a custom element's own code, can bring in parts that are marked.
   */
  removeUnasked(copy: Element, shadowRoots: ShadowRoot[]): void {
    const roots = [document, ...shadowRoots];
    for (const use of copy.querySelectorAll('use')) {
      const id = (use.getAttribute('href') ?? use.getAttribute('xlink:href'))?.split('#')[1];
      let shown: Element | null = null;
      for (const root of id ? roots : []) shown ??= root.querySelector(`svg #${id}`);
      if (shown && ![shown, ...shown.querySelectorAll('*')].every(part => this.copied.has(part))) use.remove();
    }
    for (const part of copy.querySelectorAll(Marked)) part.remove();
  }
}

const Marked = '[data-private]';

/**
 * Marked `data-private` or in something that is, or showing something marked that can't be kept out by itself: what a slot
 * shows, a frame's whole page, a list's option, a video's source.
 */
function isPrivate(part: Node): boolean {
  if ((part as Element | Text).assignedSlot?.closest(Marked)) return true;
  if (part.nodeType === Node.TEXT_NODE) return Boolean(part.parentElement?.closest(Marked));
  const element = part as Element;
  // A form answers by the names of its fields: with one called "closest" in it, its own `closest` is that field.
  if (Element.prototype.closest.call(element, Marked)) return true;
  if ((element as HTMLIFrameElement).contentDocument?.documentElement?.hasAttribute('data-private')) return true;
  return /^(SELECT|PICTURE|VIDEO|OBJECT)$/.test(element.nodeName) && element.querySelector(Marked) !== null;
}

/** Boxes that show nothing, as large as a private part and in its place. */
function emptyBoxes(part: Node): Node[] {
  if (part.nodeType === Node.TEXT_NODE) return emptyLines(part as Text);
  if (part.nodeType !== Node.ELEMENT_NODE) return [];
  if (part.nodeName === 'BR') return [document.createElement('br')];
  const element = part as HTMLElement;
  const style = getComputedStyle(element);
  const {display, width, height, overflowY} = style;
  // Nothing moves over for a missing part of a drawing.
  if (display === 'none' || (part as unknown as SVGElement).ownerSVGElement) return [];
  const box = emptyBox(element, Object.fromEntries(PlaceStyles.map(name => [name, style.getPropertyValue(name)])));
  if (width === 'auto') {
    // In a line of words, an element is as large as what is in it.
    const assigned = element.nodeName === 'SLOT' ? (part as HTMLSlotElement).assignedNodes() : [];
    for (const child of assigned.length ? assigned : (element.shadowRoot ?? element).childNodes) box.append(...emptyBoxes(child));
    return [box];
  }
  setStyles(box, {
    ...(display === 'inline' ? {display: 'inline-block'} : {}),
    // As large as it is, whatever room its neighbours would leave an empty one.
    'min-width': width,
    'max-width': width,
    'min-height': height,
    'max-height': height,
    'margin-top': `${marginBeyond(element, 'top')}px`,
    'margin-bottom': `${marginBeyond(element, 'bottom')}px`,
  });
  // In a line of words, a box stands on it by its own words. One without any (a picture), or that scrolls, stands on its
  // lower edge, as an empty box does.
  const hasWords = display !== 'inline' && (/\S/.test(element.textContent) || element.nodeName === 'INPUT');
  if (hasWords && !/auto|scroll|hidden/.test(overflowY)) {
    if (display.startsWith('inline-')) {
      // A button's words are in its middle; of any other box's, the last line counts.
      const lastLine = display === 'inline-block' && !/^(BUTTON|INPUT|SELECT)$/.test(element.nodeName);
      setStyles(box, {display: 'inline-flex', 'align-items': lastLine ? 'flex-end' : 'center'});
    }
    box.append(NoWords);
  }
  return [box];
}

/** For each line words take, a box as wide that stands where they do. */
function emptyLines(words: Text): Node[] {
  const range = words.ownerDocument.createRange();
  range.selectNodeContents(words);
  const lines = [...range.getClientRects()].filter(({width}) => width > 0);
  return lines.flatMap((line, n) => {
    const box = document.createElement('span');
    setStyles(box, {display: 'inline-block', width: `${line.width}px`, visibility: 'hidden'});
    box.append(NoWords);
    return n > 0 && line.top !== lines[n - 1]!.top ? [document.createElement('br'), box] : [box];
  });
}

/** A character of no width, by which an empty box stands on a line as words do. */
const NoWords = '\u200b';

/** A table's cell and the label of a <details> have their place by name. */
function emptyBox(element: Element, styles: Record<string, string>): HTMLElement {
  const box = document.createElement(/^(TD|TH|SUMMARY)$/.test(element.nodeName) ? element.nodeName : 'div');
  for (const name of ['colspan', 'rowspan']) {
    const cells = element.getAttribute(name);
    if (cells) box.setAttribute(name, cells);
  }
  setStyles(box, {...styles, visibility: 'hidden'});
  return box;
}

function setStyles(box: HTMLElement, styles: Record<string, string>): void {
  for (const [name, value] of Object.entries(styles)) box.style.setProperty(name, value);
}

/** The margin above or below an element: its own, or that of a first or last child, which reaches through its edge. */
function marginBeyond(element: Element, side: 'top' | 'bottom'): number {
  const own = parseFloat(getComputedStyle(element).getPropertyValue(`margin-${side}`)) || 0;
  const child = side === 'top' ? element.firstElementChild : element.lastElementChild;
  if (!child?.getClientRects().length) return own;
  const reachesThrough = child.getBoundingClientRect()[side] === element.getBoundingClientRect()[side];
  return reachesThrough ? Math.max(own, marginBeyond(child, side)) : own;
}
