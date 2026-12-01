import type { Tone360 } from '@g360/shared';
import { cn } from '@/lib/utils';

const TONE_CLASS: Record<Tone360, string> = {
  green: 'pill-green',
  yellow: 'pill-yellow',
  red: 'pill-red',
  blue: 'pill-blue',
  gray: 'pill-gray',
};

const DOT_CLASS: Record<Tone360, string> = {
  green: 'bg-status-green',
  yellow: 'bg-status-yellow',
  red: 'bg-status-red',
  blue: 'bg-status-blue',
  gray: 'bg-status-gray',
};

/** Situação de qualquer registro da Conexão 360 (rótulo e cor vêm da API/shared). */
export function TonePill({ tone, label, className }: { tone: Tone360 | string; label: string; className?: string }) {
  const key = (tone in TONE_CLASS ? tone : 'gray') as Tone360;
  return (
    <span className={cn('pill whitespace-nowrap', TONE_CLASS[key], className)}>
      <span aria-hidden="true" className={cn('inline-block h-2 w-2 rounded-full', DOT_CLASS[key], key === 'red' && 'status-red-pulse')} />
      {label}
    </span>
  );
}
