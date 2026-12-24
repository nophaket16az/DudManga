export const COLORS = {
  bg: '#0B0D12',
  surface: '#151922',
  surfaceElevated: '#1D2432',
  border: '#252E3F',
  accent: '#4BDD9E',
  accentDark: '#1E8E5E',
  accentSoft: 'rgba(75, 221, 158, 0.14)',
  text: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  /** Laid over the cover of a title that has been read, in the library and the widget. */
  readVeil: 'rgba(72, 76, 84, 0.72)',
  danger: '#EF4444',
  warning: '#F59E0B',
  badgeManhwa: '#2563EB',
  badgeManga: '#D97706',
  badgeManhua: '#DB2777',
} as const;

export function getTypeBadgeColor(type?: string): string {
  const normalized = (type ?? '').trim().toLowerCase();
  if (normalized.includes('manhwa')) return COLORS.badgeManhwa;
  if (normalized.includes('manhua')) return COLORS.badgeManhua;
  if (normalized.includes('manga')) return COLORS.badgeManga;
  return COLORS.accentDark;
}
