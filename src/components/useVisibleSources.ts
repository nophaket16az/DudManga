import { useSyncExternalStore } from 'react';
import { syncSourcesFrom, type SourceId } from '../services/sources';
import { getSyncAll, getVisibleSources } from '../services/storage';

let visibleSources: SourceId[] | null = null;
let syncAll: boolean | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!visibleSources || syncAll === null) {
    void Promise.all([getVisibleSources(), getSyncAll()]).then(([visible, sync]) => {
      visibleSources ??= visible;
      syncAll ??= sync;
      notify();
    });
  }
  return () => listeners.delete(listener);
}

/** Tells every open screen which sites to show. Saving them is up to the caller. */
export function applyVisibleSources(visible: SourceId[]): void {
  if (visibleSources?.join() === visible.join()) return;
  visibleSources = visible;
  notify();
}

/** Tells every open screen whether titles sync with every site. Saving it is up to the caller. */
export function applySyncAll(on: boolean): void {
  syncAll = on;
  notify();
}

/** The sites that the reader wants to see, or null until the saved choice has been read. */
export function useVisibleSources(): SourceId[] | null {
  return useSyncExternalStore(subscribe, () => visibleSources);
}

/** Whether titles sync with every site, or null until the saved choice has been read. */
export function useSyncAll(): boolean | null {
  return useSyncExternalStore(subscribe, () => syncAll);
}

/** The sites that chapters come from, or null until the saved choices have been read. */
export function useSyncSources(chosen?: readonly SourceId[]): readonly SourceId[] | null {
  const visible = useVisibleSources();
  const sync = useSyncAll();
  return visible && sync !== null ? syncSourcesFrom(visible, sync, chosen) : null;
}
