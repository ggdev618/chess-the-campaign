/** How long the page waits for this before it goes on without a narrator, in milliseconds. */
const PATIENCE = 5000;
const TRIED = 'isolated';

/** Closes the website off from other sites, which the narrator needs (see public/isolated.js). On the first visit the page has to load twice. */
export async function isolate(): Promise<void> {
  if (globalThis.crossOriginIsolated || !navigator.serviceWorker) return;
  try {
    if (sessionStorage.getItem(TRIED)) return;
    sessionStorage.setItem(TRIED, 'yes');
    const ready = navigator.serviceWorker.register(new URL('isolated.js', document.baseURI)).then(() => navigator.serviceWorker.ready);
    const there = await Promise.race([ready.then(() => true), new Promise<false>((done) => { setTimeout(() => done(false), PATIENCE); })]);
    if (!there) return;
    location.reload();
    await new Promise(() => {});
  } catch { /* A private window may not allow it. Everything else still works. */ }
}
