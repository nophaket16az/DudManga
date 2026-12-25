import { useSyncExternalStore } from 'react';
import { hideTitle, unhideTitle } from '../services/hiddenTitles';
import { getHiddenTitles, saveHiddenTitles } from '../services/storage';
import type { HiddenTitle } from '../services/types';
import { askAboutTitle } from './TitleDialog';

const NONE: HiddenTitle[] = [];
let current: HiddenTitle[] | null = null;
const listeners = new Set<() => void>();

function publish(next: HiddenTitle[]): void {
  current = next;
  listeners.forEach((listener) => listener());
}

async function load(): Promise<void> {
  if (current) return;
  const saved = await getHiddenTitles();
  if (!current) publish(saved);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  void load();
  return () => listeners.delete(listener);
}

async function change(update: (hidden: HiddenTitle[]) => HiddenTitle[]): Promise<void> {
  await load();
  publish(update(current ?? NONE));
  await saveHiddenTitles(current ?? NONE);
}

/** The blacklist, newest first. Every open screen follows it. */
export function useHiddenTitles(): HiddenTitle[] {
  return useSyncExternalStore(subscribe, () => current ?? NONE);
}

export function showTitleAgain(item: Pick<HiddenTitle, 'title' | 'seriesUrl' | 'canonicalKey' | 'linkedSources'>): void {
  void change((hidden) => unhideTitle(hidden, item));
}

export function confirmHideTitle(item: Omit<HiddenTitle, 'hiddenAt'>): void {
  askAboutTitle({
    title: item.title,
    coverUrl: item.coverUrl,
    icon: 'eye-off',
    question: 'ซ่อนเรื่องนี้ไหม?',
    body: 'จะไม่ขึ้นในหน้าอัปเดตล่าสุด หมวดหมู่ และค้นหา',
    note: 'เลิกซ่อนได้ทุกเมื่อในหน้าตั้งค่า',
    confirmLabel: 'ซ่อน',
    onConfirm: () => void change((hidden) => hideTitle(hidden, item)),
  });
}
