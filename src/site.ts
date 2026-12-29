import { el } from './ui/dom.ts';

/** Whether this is the public website (`npm run build:site`). It has no server of its own: the narrator runs in the browser, and two players talk through public relays. */
export const SITE = import.meta.env?.MODE === 'site';

/** Where the source code is, if this is on somebody's GitHub Pages. The licenses say that whoever plays must be able to get it. */
export function sourceAddress({ hostname, pathname }: { hostname: string; pathname: string }): string | undefined {
  const owner = /^([\w-]+)\.github\.io$/.exec(hostname)?.[1];
  const project = pathname.split('/')[1];
  return owner && project ? `https://github.com/${owner}/${project}` : undefined;
}
export function sourceLink(): HTMLElement[] {
  const href = sourceAddress(location);
  return href ? [el('a', { class: 'source', href, target: '_blank', rel: 'noopener' }, 'Source code')] : [];
}
