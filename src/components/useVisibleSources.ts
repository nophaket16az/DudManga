import { useSyncExternalStore } from 'react';
import type { SourceId } from '../services/sources';
import { getVisibleSources } from '../services/storage';

let current: SourceId[] | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!current) {
    void getVisibleSources().then((saved) => {
      if (!current) applyVisibleSources(saved);
    });
  }
  return () => listeners.delete(listener);
}

/** Tells every open screen which sites to show. Saving them is up to the caller. */
export function applyVisibleSources(visible: SourceId[]): void {
  if (current?.join() === visible.join()) return;
  current = visible;
  listeners.forEach((listener) => listener());
}

/** The sites that the reader wants to see, or null until the saved choice has been read. */
export function useVisibleSources(): SourceId[] | null {
  return useSyncExternalStore(subscribe, () => current);
}
