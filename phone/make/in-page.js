// Goes first in the first page of the copy a simulator opens, and in no app people get. It says on the console what went
// wrong while the page opened, and `check.ts` reads it there.
(() => {
  // What stands behind a "?" or "#" may be a key, so it is never said: not of a request, nor in a failed script's words.
  const plain = address => String(address).split(/[?#]/)[0];
  const say = (kind, words = '') => window.webkit.messageHandlers.phoneCheck.postMessage(`PHONE-CHECK ${JSON.stringify({kind, words: String(words).replace(/[?#]\S+/g, '').slice(0, 300)})}`);

  let touched = false;
  addEventListener('pointerdown', () => (touched = true), true);
  const askedFor = what => touched || say('permission', what);

  addEventListener(
    'error',
    ({target, message, filename, lineno}) => {
      if (target instanceof Element) say('blocked', plain(target.src ?? target.href));
      else say('script', `${message} (${plain(filename)}, line ${lineno})`);
    },
    true,
  );
  addEventListener('unhandledrejection', ({reason}) => say('script', reason?.message ?? reason));
  addEventListener('securitypolicyviolation', ({violatedDirective, blockedURI}) => say('blocked', `${plain(blockedURI)} (${violatedDirective})`));

  /** The requests still on their way: the page isn't done before they are. */
  const waiting = new Set();
  /** Follows a request to its end, and names one that was refused or never left. */
  const follow = address => {
    const request = {};
    waiting.add(request);
    return {
      answered({status}) {
        waiting.delete(request);
        // Refused for who asks (a key, an address), which a missing file or a busy server is not.
        if ([401, 403, 498, 499].includes(status)) say('blocked', `${plain(address)} (answered ${status})`);
      },
      /** Without an error where the page gave it up itself. */
      ended(error) {
        waiting.delete(request);
        if (error) say('blocked', `${plain(address)} (${error.message})`);
      },
    };
  };

  const {fetch} = window;
  window.fetch = async (request, options) => {
    const {answered, ended} = follow(request instanceof Request ? request.url : request);
    try {
      const answer = await fetch(request, options);
      answered(answer);
      return answer;
    } catch (error) {
      ended(error?.name !== 'AbortError' && !(options?.signal ?? request?.signal)?.aborted && error);
      throw error;
    }
  };
  // The older way to ask, which many libraries still go.
  const {open} = XMLHttpRequest.prototype;
  XMLHttpRequest.prototype.open = function (...asked) {
    const begun = () => {
      const {answered, ended} = follow(asked[1]);
      const ends = {load: () => answered(this), error: () => ended({message: 'no answer came'}), abort: () => ended(), timeout: () => ended()};
      const end = ({type}) => {
        for (const event in ends) this.removeEventListener(event, end);
        ends[type]();
      };
      for (const event in ends) this.addEventListener(event, end);
    };
    this.addEventListener('loadstart', begun, {once: true});
    return open.apply(this, asked);
  };

  const watch = (holder, name, what) => {
    const real = holder?.[name];
    if (typeof real !== 'function') return;
    holder[name] = function (...asked) {
      askedFor(what);
      return real.apply(this, asked);
    };
  };
  watch(navigator.geolocation, 'getCurrentPosition', 'location');
  watch(navigator.geolocation, 'watchPosition', 'location');
  watch(navigator.mediaDevices, 'getUserMedia', 'camera or microphone');
  watch(window.Notification, 'requestPermission', 'notices');
  /** What the phone sends for the page (`phoneFetch`) is a request like any other. */
  const sent = (address, {resolve, reject}) => {
    const {answered, ended} = follow(address);
    return {resolve: answer => (answered(answer), resolve(answer)), reject: error => (ended(error), reject(error))};
  };
  const {Capacitor} = window;
  const toNative = Capacitor?.toNative;
  if (!toNative) say('script', 'Capacitor is not in the page');
  else {
    Capacitor.toNative = (plugin, method, options, back) => {
      // `ask` is our own parts' word for it (apple/Position.swift), the rest Capacitor's plugins'.
      if (/^(ask|requestPermissions|getCurrentPosition|watchPosition|register)$/.test(method)) askedFor(`${plugin}.${method}`);
      return toNative(plugin, method, options, `${plugin}.${method}` === 'Request.send' ? sent(options.url, back) : back);
    };
  }

  // The Mac has one word for a page: the theme goes dark, for a second picture, and light again. Then the page goes on. The first
  // page opens in the dark, whose light picture comes before that.
  const theme = matchMedia('(prefers-color-scheme: dark)');
  const turned = () => new Promise(done => theme.addEventListener('change', done, {once: true}));
  const lightAgain = async () => {
    do await turned();
    while (!theme.matches);
    await turned();
  };

  /** Takes a step as a press: the app calls it back (apple/SceneDelegate.swift), since a page's own script presses nothing. */
  const press = step =>
    new Promise((done, failed) => {
      window.phonePress = () => void (async () => step())().then(done, failed);
      window.webkit.messageHandlers.press.postMessage('');
    });

  addEventListener('load', async () => {
    let last = 0;
    new PerformanceObserver(() => (last = performance.now())).observe({type: 'resource'});
    /** Until nothing has come for two seconds and nothing is on its way, or 25 seconds have passed. */
    const quiet = async () => {
      const from = (last = performance.now());
      do await new Promise(done => setTimeout(done, 250));
      while ((waiting.size || performance.now() - last < 2000) && performance.now() - from < 25_000);
    };
    await quiet();
    let pictured = lightAgain();
    say('settled', `${innerWidth} × ${innerHeight}`);
    await pictured;
    // Now the app's own steps (`phone.check.js`), each with its pictures after it.
    for (const [name, step] of Object.entries(window.phoneSteps ?? {})) {
      touched = true;
      try {
        await press(step);
      } catch (error) {
        say('script', `${name}: ${error?.message ?? error}`);
      }
      pictured = lightAgain();
      say('step', name);
      await pictured;
    }
    await quiet();
    say('done');
  });
})();
