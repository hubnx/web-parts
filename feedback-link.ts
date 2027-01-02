// Every page's feedback links (the menu's, the footer's) open the report pop-up over the page, with a picture
// of it (feedback-dialog.ts). A modified click, a browser without pop-ups, and the feedback page itself, which
// carries the form, keep to the page. Each app calls this once, from the script its header loads.
//
// A phone that says its user is under 13 has the form without its email field (phone/bars.js), which a picture of the form
// would show. So nobody's report has a picture of it, and nothing in a report may differ for such a phone: that would tell too.

import type {FeedbackApp} from './feedback-report.ts';
import {canPopUp, isPlainClick} from './popup.ts';

/**
 * Whether the page carries the form itself; the pop-up's own doesn't count. Its address doesn't say: a phone's app serves the
 * page at several, and a link can spell each in more ways.
 */
const carriesForm = (): boolean => [...document.querySelectorAll('.feedback-form')].some(form => !form.closest('dialog'));

export function openFeedbackLinksAsPopup(app: FeedbackApp): void {
  document.addEventListener('click', event => {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href="/feedback/"]') : null;
    if (!link || !canPopUp || !isPlainClick(event) || carriesForm()) return;
    event.preventDefault();
    import('./feedback-dialog.ts').then(
      ({openFeedback}) => openFeedback(app),
      error => {
        console.error('FEEDBACK_POPUP_FAILED', error);
        location.href = link.href;
      },
    );
  });
}
