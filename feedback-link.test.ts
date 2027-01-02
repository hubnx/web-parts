import {afterEach, expect, it, vi} from 'vitest';
import {renderFeedbackForm} from './feedback-form.ts';
import type {FeedbackApp} from './feedback-report.ts';

const dialog = vi.hoisted(() => ({openFeedback: vi.fn()}));
vi.mock('./feedback-dialog.ts', () => dialog);
vi.mock('./popup.ts', () => ({canPopUp: true, isPlainClick: () => true}));

const app: FeedbackApp = {key: 'typing', name: 'Finger Trainer', support: 'typing@hubnx.com'};

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

/** Presses a feedback link on a page with these forms, each in the page or in a pop-up; whether the page kept the press for the pop-up. */
async function press(...forms: ('page' | 'dialog')[]): Promise<boolean> {
  let listener!: (event: unknown) => void;
  class StandIn {
    closest = (selector: string) => (selector === 'a[href="/feedback/"]' ? {href: '/feedback/'} : null);
  }
  vi.stubGlobal('Element', StandIn);
  vi.stubGlobal('document', {
    addEventListener: (_: string, listen: typeof listener) => (listener = listen),
    querySelectorAll: (selector: string) =>
      (renderFeedbackForm('feedback').includes(`class="${selector.slice(1)}"`) ? forms : []).map(where => ({closest: (around: string) => (around === where ? {} : null)})),
  });
  const {openFeedbackLinksAsPopup} = await import('./feedback-link.ts');
  openFeedbackLinksAsPopup(app);
  const preventDefault = vi.fn();
  listener({target: new StandIn(), preventDefault});
  return preventDefault.mock.calls.length > 0;
}

it('opens the pop-up over a page, with a picture of it, also when it was open before', async () => {
  expect(await press()).toBe(true);
  await vi.waitFor(() => expect(dialog.openFeedback).toHaveBeenCalledExactlyOnceWith(app));
  expect(await press('dialog')).toBe(true);
});

it('takes no picture of a page that carries the form itself, whatever its address', async () => {
  expect(await press('page')).toBe(false);
  await new Promise(resolve => setImmediate(resolve));
  expect(dialog.openFeedback).not.toHaveBeenCalled();
});
