// On every page of an app (make/pages.ts), and never on the site. The phone's own clock and battery stand over the page's top
// edge, so they are light on a dark page and dark on a light one, whether the phone chose the look or a button of the page did.
// The page says which it has in `color-scheme`, by which the web view paints its fields and its scroll bars too.
// Every page also hides and clears its email fields when the phone says the person is under 13.
(() => {
  if (window !== top) return;
  const page = document.documentElement;
  const theme = matchMedia('(prefers-color-scheme: dark)');
  /** The page's style sheets that are still on their way: an iPhone runs this script before them. */
  const awaited = new Set([...document.querySelectorAll('link[rel="stylesheet"]')].filter(({sheet}) => !sheet));

  /**
   * A page that has both looks leaves it to the phone, and one that says nothing is light, as the web view paints it. Until its style
   * sheets are in, a page has said nothing yet, and is taken for one with both looks.
   */
  function isDark() {
    const style = getComputedStyle(page);
    // An older Android web view begins below the clock, and what is behind that is the phone's.
    if (page.dataset.phone === 'android' && !(parseFloat(style.getPropertyValue('--edge-top')) > 0)) return theme.matches;
    let looks = style.colorScheme;
    if (looks === 'normal') looks = document.querySelector('meta[name="color-scheme"]')?.content ?? (awaited.size ? 'light dark' : 'light');
    return looks.includes('dark') && (theme.matches || !looks.includes('light'));
  }

  let told;
  function tell() {
    const dark = isDark();
    // `DEFAULT` is the phone's own look. An iPhone (26.2) fits that to what is behind the clock, and can stay at white on a light
    // page that came after a dimmed one, so it is always told which.
    const style = page.dataset.phone === 'android' && dark === theme.matches ? 'DEFAULT' : dark ? 'DARK' : 'LIGHT';
    if (style !== told) window.Capacitor.nativePromise('SystemBars', 'setStyle', {style: (told = style)});
  }

  tell();
  // Never the page's first question: Capacitor (8.7.1, Android's MessageHandler) hands a page's message on before it notes which page
  // to answer, so the answer to a new page's first one can go to the page before it. Nothing waits for what `tell` has just asked.
  window.Capacitor.nativePromise('Age', 'group', {}).then(answer => {
    if (answer?.group !== 'under-13') return;
    page.setAttribute('data-under-13', '');
    for (const field of document.querySelectorAll('input[type="email"]')) field.value = '';
  }, () => {});
  new MutationObserver(tell).observe(page, {attributes: true});
  for (const link of awaited) for (const end of ['load', 'error']) link.addEventListener(end, () => (awaited.delete(link), tell()));
  // Nothing is on its way any more, a sheet that had failed before this script ran among them.
  addEventListener('load', () => (awaited.clear(), tell()));
  // An Android phone keeps what it was told, in the look it had then. A page the web view kept comes back to what another one told it.
  theme.addEventListener('change', () => ((told = undefined), tell()));
  addEventListener('pageshow', ({persisted}) => persisted && ((told = undefined), tell()));
})();
