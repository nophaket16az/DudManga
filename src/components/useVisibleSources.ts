import { useSyncExternalStore } from 'react';
import { syncSourcesFrom, type SourceId } from '../services/sources';
import { getSyncHiddenSources, getVisibleSources } from '../services/storage';

let visibleSources: SourceId[] | null = null;
let syncHidden: boolean | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!visibleSources || syncHidden === null) {
    void Promise.all([getVisibleSources(), getSyncHiddenSources()]).then(([visible, sync]) => {
      visibleSources ??= visible;
      syncHidden ??= sync;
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

/** Tells every open screen whether hidden sites are synced. Saving it is up to the caller. */
export function applySyncHidden(on: boolean): void {
  syncHidden = on;
  notify();
}

/** The sites that the reader wants to see, or null until the saved choice has been read. */
export function useVisibleSources(): SourceId[] | null {
  return useSyncExternalStore(subscribe, () => visibleSources);
}

/** Whether chapters still come from hidden sites, or null until the saved choice has been read. */
export function useSyncHidden(): boolean | null {
  return useSyncExternalStore(subscribe, () => syncHidden);
}

/** The sites that chapters come from, or null until the saved choice has been read. */
export function useSyncSources(): readonly SourceId[] | null {
  const visible = useVisibleSources();
  const sync = useSyncHidden();
  return visible && sync !== null ? syncSourcesFrom(visible, sync) : null;
}
