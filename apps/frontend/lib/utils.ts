import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Merges conditional class names, with later Tailwind utilities winning. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['second', 60],
  ['minute', 60],
  ['hour', 24],
  ['day', 7],
  ['week', 4.348],
  ['month', 12],
  ['year', Number.POSITIVE_INFINITY],
];

const relativeFormatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "2 minutes ago" — built on Intl rather than a date library. */
export function relativeTime(iso: string): string {
  const deltaSeconds = (Date.parse(iso) - Date.now()) / 1000;
  let value = deltaSeconds;
  for (const [unit, step] of RELATIVE_UNITS) {
    if (Math.abs(value) < step) return relativeFormatter.format(Math.round(value), unit);
    value /= step;
  }
  return relativeFormatter.format(Math.round(value), 'year');
}

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export const formatDateTime = (iso: string) => dateFormatter.format(new Date(iso));

export const formatDuration = (ms: number | null) => {
  if (ms === null) return '—';
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
};

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
