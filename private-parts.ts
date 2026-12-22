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
  private readonly asked = new Set<Node>();
  /** The parts of the page that are in the copy. What is outside <body> isn't, but an SVG <use> may show it. */
  readonly copied = new Set<Node>([...document.querySelectorAll(':root > :not(body), :root > :not(body) *')].filter(part => !isPrivate(part)));
  /**
   * For each element being copied, the innermost last, its children so far: empty boxes for a private one, null for a
   * copied one.
   */
  private readonly children: (Node | null)[][] = [[]];
  /** Each SVG <use> in the copy, and the drawing it shows: the file it is in, if any, and its name. */
  private readonly uses = new Map<Element, {file: string; id: string}>();
  private timesAskedAgain = 0;
  private readonly documentWithoutCode = document.implementation.createHTMLDocument('');

  /** Whether something copied is private, as when it was marked only after its copy was made. */
  areInCopy(): boolean {
    return [...this.copied].some(isPrivate);
  }

  mayCopy(part: Node): boolean {
    if (this.asked.has(part)) {
      // It was moved. Or the library goes in circles, where a form with a field called "nextSibling" can send it.
      if (++this.timesAskedAgain > 10_000) throw new Error('Copying the page goes in circles');
      return false;
    }
    this.asked.add(part);
    const siblings = this.children.at(-1)!;
    if (isPrivate(part) || bringsCode(part)) {
      siblings.push(...emptyBoxes(part));
      return false;
    }
    siblings.push(null);
    this.expectCopy(part);
    // A frame's page is an element of its own in the copy, and is never asked about.
    const page = part.nodeName === 'IFRAME' && (part as HTMLIFrameElement).contentDocument?.documentElement;
    if (page) this.expectCopy(page);
    return true;
  }

  /** The library asks for a part's copy right after `mayCopy`, before the page can. */
  private expectCopy(part: Node): void {
    this.copied.add(part);
    if (part.nodeType === Node.TEXT_NODE) return;
    this.children.push([]);
    // Of a video with nothing to play it copies the poster.
    const {currentSrc, poster} = part as HTMLVideoElement;
    if (part.nodeName === 'VIDEO' ? !currentSrc && poster : CopiedOnPage.test(part.nodeName)) return;
    const own = Reflect.getOwnPropertyDescriptor(part, 'cloneNode');
    const cloneNode = (withChildren?: boolean): Node => {
      if (own) Reflect.defineProperty(part, 'cloneNode', own);
      else Reflect.deleteProperty(part, 'cloneNode');
      const copy = this.copyWithoutCode(part, withChildren);
      if (part.nodeName === 'use') this.uses.set(copy as Element, drawingOf(part as Element));
      return copy;
    };
    Object.defineProperty(part, 'cloneNode', {configurable: true, value: cloneNode});
  }

  /**
   * The page's own code would fill a copy anew, with parts nobody was asked about. A custom element's doesn't run in a
   * document that isn't shown, so copies are made there, but for a video's, which only plays in its own. Handlers such as
   * a picture's `onload` are left off.
   */
  private copyWithoutCode(part: Node, withChildren?: boolean): Node {
    const isVideo = part.nodeName === 'VIDEO';
    const copy = isVideo ? part.cloneNode() : this.documentWithoutCode.importNode(part, withChildren);
    if (isElement(copy)) {
      for (const element of [copy, ...copy.querySelectorAll('*')]) {
        for (const name of element.getAttributeNames()) if (name.startsWith('on')) element.removeAttribute(name);
      }
    }
    if (!isVideo) return document.adoptNode(copy);
    endWaitFor(copy as HTMLVideoElement, part as HTMLVideoElement);
    return copy;
  }

  /** An element's copy, with its children in it: the empty boxes go in between them. */
  keepPlaces(copy: Node): void {
    let next = copy.firstChild;
    for (const box of this.children.pop()!) {
      if (box) copy.insertBefore(box, next);
      else next = next?.nextSibling ?? null;
    }
  }

  /**
   * An SVG <use> shows a drawing from elsewhere, which the library would look for on the page later, and not ask. So it is
   * put in here if it was copied itself, whole; if not, the <use> goes. Until `finish`, each <use> asks for a drawing that no
   * page has, so that the library only fetches the file of one that isn't on this page.
   */
  keepDrawings(drawings: Element, shadowRoots: ShadowRoot[]): void {
    for (const [use, {file, id}] of this.uses) {
      if (!id) continue;
      const named = `#${CSS.escape(id)}`;
      let drawing: Element | null = null;
      for (const root of [document, ...shadowRoots]) drawing ??= root.querySelector(`svg ${named}`);
      if (drawing && !drawings.querySelector(named)) {
        if (![drawing, ...drawing.querySelectorAll('*')].every(part => this.copied.has(part))) {
          use.remove();
          continue;
        }
        drawings.append(this.copyWithoutCode(drawing, true));
      }
      use.setAttribute('href', `${drawing ? '' : file}#none:not(*)`);
    }
  }

  /** Just before the picture is painted. What is marked in a file of drawings goes. */
  finish(picture: Element): void {
    for (const [use, {id}] of this.uses) if (id) use.setAttribute('href', `#${id}`);
    for (const part of picture.querySelectorAll(Marked)) part.remove();
  }
}

const Marked = '[data-private]';

/** The library copies these in its own way, on the page, where code of their own would run. */
const CopiedOnPage = /^(BODY|CANVAS|IFRAME|VIDEO)$/;

/**
 * The library waits without end for a video's copy to load, and then to find its place. Some never do: one that loads
 * nothing yet (`preload="none"`), and in Firefox one that was loaded before, which it leaves where it is. This has the
 * library go on, with the poster or what there is.
 */
function endWaitFor(copy: HTMLVideoElement, video: HTMLVideoElement): void {
  const goOn = () => {
    if (copy.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) copy.dispatchEvent(new Event('error'));
    copy.dispatchEvent(new Event('seeked'));
  };
  // A camera's picture has no address to load.
  const loadsNothing = !video.currentSrc || (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA && !video.seeking);
  // Not at once: the library asks a frame of its own for the browser's styles, and that has to load.
  setTimeout(goOn, loadsNothing ? 200 : 3000);
  copy.addEventListener('loadeddata', () => setTimeout(() => copy.seeking || goOn(), 200), {once: true});
}

/** What an SVG <use> shows. In a frame its file has the whole address: on the page, the same words can be another file's. */
function drawingOf(use: Element): {file: string; id: string} {
  const [file = '', id = ''] = (use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '').split('#');
  if (!file || use.ownerDocument === document) return {file, id};
  try {
    return {file: new URL(file, use.baseURI).href, id};
  } catch {
    // No address at all.
    return {file: '', id};
  }
}

/**
 * Whether a copy would come with the page's own code after all: that of a custom element which the library copies on the
 * page, or which is from a registry of its own; or a `cloneNode` that can't be replaced.
 */
function bringsCode(part: Node): boolean {
  if (!Object.isExtensible(part) || Reflect.getOwnPropertyDescriptor(part, 'cloneNode')?.configurable === false) return true;
  const page = part.ownerDocument!;
  const {customElementRegistry, namespaceURI, localName} = part as Element & {customElementRegistry?: unknown};
  const hasItsOwn = customElementRegistry && customElementRegistry !== page.defaultView?.customElements;
  if (!hasItsOwn && !CopiedOnPage.test(part.nodeName)) return false;
  if (localName.includes('-') || Object.hasOwn(part, 'cloneNode')) return true;
  // One made from the browser's own is of another kind than a new one.
  const kind = Object.getPrototypeOf(part);
  return ![document, page].some(by => Object.getPrototypeOf(by.createElementNS(namespaceURI, localName)) === kind);
}

/**
 * Marked `data-private`, or shown in something that is. Or showing something marked that can't be kept out by itself: a
 * frame's whole page, a list's option, a video's source.
 */
function isPrivate(part: Node): boolean {
  for (let at: Node | null | undefined = part; at; at = shownIn(at)) {
    if (isElement(at) && Element.prototype.hasAttribute.call(at, 'data-private')) return true;
  }
  if ((part as HTMLIFrameElement).contentDocument?.documentElement?.hasAttribute('data-private')) return true;
  return /^(SELECT|PICTURE|VIDEO|OBJECT)$/.test(part.nodeName) && (part as Element).querySelector(Marked) !== null;
}

/** Its slot, or its parent; for a shadow tree or a frame's page, the element that shows it. */
function shownIn(node: Node): Node | null | undefined {
  const type = ask(node, 'nodeType');
  if (type === Node.DOCUMENT_FRAGMENT_NODE) return (node as ShadowRoot).host;
  if (type === Node.DOCUMENT_NODE) return ask(node as Document, 'defaultView')?.frameElement;
  return ask(node as Element, 'assignedSlot') ?? ask(node, 'parentNode');
}

/** A form answers by the names of its fields: with one called "parentNode" in it, `form.parentNode` is that field. */
function ask<Of extends Node, Name extends keyof Of>(node: Of, name: Name): Of[Name] | undefined {
  return Reflect.get(Object.getPrototypeOf(node), name, node);
}

function isElement(node: Node): node is Element {
  return ask(node, 'nodeType') === Node.ELEMENT_NODE;
}

/** Boxes that show nothing, as large as a private part and in its place. */
function emptyBoxes(part: Node): Node[] {
  if (part.nodeType === Node.TEXT_NODE) return emptyLines(part as Text);
  if (!isElement(part)) return [];
  const element = part as HTMLElement;
  const style = getComputedStyle(element);
  const {display, width, height, overflowY} = style;
  // Nothing moves over for a missing part of a drawing.
  if (display === 'none' || (part as unknown as SVGElement).ownerSVGElement) return [];
  if (part.nodeName === 'BR') return [document.createElement('br')];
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

/** For each line words take, an empty one of preformatted words included, a box as wide that stands where they do. */
function emptyLines(words: Text): Node[] {
  const range = words.ownerDocument.createRange();
  range.selectNodeContents(words);
  const lines = [...range.getClientRects()];
  const boxes = lines.flatMap((line, n) => {
    const box = document.createElement('span');
    setStyles(box, {display: 'inline-block', width: `${line.width}px`, visibility: 'hidden'});
    box.append(NoWords);
    return n > 0 && line.top !== lines[n - 1]!.top ? [document.createElement('br'), box] : [box];
  });
  // A last line break of preformatted words has no width, and what follows starts a line.
  return words.data.endsWith('\n') && lines.at(-1)?.width === 0 ? [...boxes, document.createElement('br')] : boxes;
}

/** A character of no width, by which an empty box stands on a line as words do. */
const NoWords = '\u200b';

/** A table's cell and the label of a <details> have their place by name. */
function emptyBox(element: Element, styles: Record<string, string>): HTMLElement {
  const box = document.createElement(/^(TD|TH|SUMMARY)$/.test(element.nodeName) ? element.nodeName : 'div');
  for (const name of ['colspan', 'rowspan']) {
    const cells = Element.prototype.getAttribute.call(element, name);
    if (cells) box.setAttribute(name, cells);
  }
  setStyles(box, {...styles, visibility: 'hidden'});
  return box;
}

function setStyles(box: HTMLElement, styles: Record<string, string>): void {
  for (const [name, value] of Object.entries(styles)) box.style.setProperty(name, value);
}

/** The margin above or below an element: its own, and that of a first or last child, which reaches through its edge. */
function marginBeyond(element: Element, side: 'top' | 'bottom'): number {
  const own = parseFloat(getComputedStyle(element).getPropertyValue(`margin-${side}`)) || 0;
  const child = side === 'top' ? element.firstElementChild : element.lastElementChild;
  if (!child?.getClientRects().length) return own;
  if (child.getBoundingClientRect()[side] !== element.getBoundingClientRect()[side]) return own;
  // Where margins meet, the largest counts, less the most negative.
  const both = [own, marginBeyond(child, side)];
  return Math.max(0, ...both) + Math.min(0, ...both);
}
