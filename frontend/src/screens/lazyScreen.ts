import { createElement, use, type ComponentType, type ReactElement } from 'react';

export interface LazyScreen<P extends object> {
  (props: P): ReactElement;
  /** Start (or join) the chunk download; resolves when the screen can render. */
  preload: () => Promise<void>;
}

/**
 * A screen in its own chunk, with a cache React's `lazy` does not expose.
 *
 * Once loaded, the screen renders synchronously - so the shell can prefetch
 * every screen in the background after the first paint, and a click on a
 * prefetched screen never shows a loading state. Before that, it suspends via
 * `use()` on one cached promise, and the nearest `<Suspense>` shows a
 * localized loading line.
 */
export function lazyScreen<P extends object>(load: () => Promise<ComponentType<P>>): LazyScreen<P> {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<void> | null = null;
  const preload = () =>
    (pending ??= load().then((component) => {
      loaded = component;
    }));
  const Screen = (props: P): ReactElement => {
    if (loaded === null) use(preload());
    return createElement(loaded as unknown as ComponentType<P>, props);
  };
  Screen.preload = preload;
  return Screen;
}
