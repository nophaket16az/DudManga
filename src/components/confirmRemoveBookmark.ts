import type { BookmarkItem } from '../services/types';
import { askAboutTitle } from './TitleDialog';

export function confirmRemoveBookmark(
  item: Pick<BookmarkItem, 'title' | 'coverUrl'>,
  onConfirm: () => void
): void {
  askAboutTitle({
    title: item.title,
    coverUrl: item.coverUrl,
    icon: 'trash',
    question: 'เอาบุ๊กมาร์กออกไหม?',
    body: 'เรื่องนี้จะหายไปจากชั้นหนังสือ',
    note: 'ประวัติการอ่านยังอยู่เหมือนเดิม',
    confirmLabel: 'เอาออก',
    onConfirm,
  });
}
