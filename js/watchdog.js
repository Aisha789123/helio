// A plain script, loaded apart from the modules, so it still runs when one of
// them fails to load. If the site hasn't started, the loader says so instead
// of waiting forever.
(function () {
  const GIVE_UP_AFTER = 20000; // main.js starts the site by itself after 15 seconds
  let reported = false;

  function started() {
    return document.body.dataset.started === 'true';
  }

  function report(reason) {
    if (reported || started()) return;
    reported = true;
    console.error('Helio could not start:', reason);
    document.querySelector('.loader-mark')?.style.setProperty('animation', 'none');
    const text = document.getElementById('loader-text');
    if (text) text.textContent = 'Something went wrong while loading. Please reload the page.';
  }

  window.addEventListener('error', (event) => report(event.error || event.message));
  window.addEventListener('unhandledrejection', (event) => report(event.reason));
  setTimeout(() => {
    if (document.body.classList.contains('is-loading')) report('still loading after 20 seconds');
  }, GIVE_UP_AFTER);
})();
