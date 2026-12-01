'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, Copy, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/platform/empty-state';
import { cn } from '@/lib/utils';
import { initials, type Tone } from './admin-format';
import { sectionByKey, type SectionKey } from './admin-sections';

const TONE_CLASS: Record<Tone, string> = {
  green: 'bg-status-green/12 text-status-green ring-status-green/20',
  yellow: 'bg-status-yellow/15 text-amber-700 ring-status-yellow/30 dark:text-amber-300',
  red: 'bg-status-red/12 text-status-red ring-status-red/20',
  blue: 'bg-status-blue/12 text-status-blue ring-status-blue/20',
  purple: 'bg-status-purple/12 text-status-purple ring-status-purple/20',
  gray: 'bg-muted text-muted-foreground ring-border',
};

const DOT_CLASS: Record<Tone, string> = {
  green: 'bg-status-green',
  yellow: 'bg-status-yellow',
  red: 'bg-status-red',
  blue: 'bg-status-blue',
  purple: 'bg-status-purple',
  gray: 'bg-muted-foreground/60',
};

/** Selo de situação: cor + texto (nunca só a cor). */
export function Pill({ tone = 'gray', children, dot = false, className, title }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string; title?: string }) {
  return (
    <span title={title} className={cn('inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-5 ring-1 ring-inset', TONE_CLASS[tone], className)}>
      {dot && <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', DOT_CLASS[tone])} />}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Cabeçalho da seção: título e descrição vêm do registro de seções. */
export function PageIntro({ section, title, description, actions, children }: { section: SectionKey; title?: string; description?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  const meta = sectionByKey(section);
  return (
    <header className="mb-5 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {meta.group && <p className="mb-1 text-xs font-medium text-primary">{meta.group}</p>}
        <h1 className="break-words text-2xl font-semibold leading-tight tracking-[-0.03em] sm:text-[1.75rem]">{title ?? meta.label}</h1>
        <p className="mt-1.5 max-w-[70ch] text-sm leading-relaxed text-muted-foreground">{description ?? meta.description}</p>
        {children}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">{actions}</div>}
    </header>
  );
}

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  icon: Icon,
  id,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  icon?: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;
  id?: string;
}) {
  return (
    <section id={id} className={cn('min-w-0 rounded-2xl border border-border/85 bg-card text-card-foreground shadow-sm', className)}>
      {(title || actions) && (
        <div className="flex min-w-0 flex-col gap-2.5 border-b border-border/70 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex min-w-0 items-start gap-2.5">
            {Icon && <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
            <div className="min-w-0">
              {title && <h2 className="break-words text-[15px] font-semibold leading-snug">{title}</h2>}
              {description && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>}
            </div>
          </div>
          {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn('min-w-0 p-4 sm:p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

/** Indicador do painel: rótulo, valor e uma linha de contexto. */
export function StatTile({
  label,
  value,
  context,
  icon: Icon,
  tone = 'gray',
  onClick,
  actionLabel,
}: {
  label: string;
  value: ReactNode;
  context?: ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: Tone;
  onClick?: () => void;
  actionLabel?: string;
}) {
  const body = (
    <>
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {Icon && (
          <span aria-hidden="true" className={cn('grid size-7 shrink-0 place-items-center rounded-lg ring-1 ring-inset [&_svg]:size-4', TONE_CLASS[tone])}>
            <Icon />
          </span>
        )}
        <span className="min-w-0 flex-1 leading-snug">{label}</span>
      </div>
      <div className="mt-2 break-words text-[1.7rem] font-semibold leading-none tracking-tight">{value}</div>
      {context && <div className="mt-2 text-xs leading-relaxed text-muted-foreground">{context}</div>}
    </>
  );
  const shell = 'flex h-full min-w-0 flex-col rounded-2xl border border-border/85 bg-card p-4 text-left shadow-sm';
  if (!onClick) return <div className={shell}>{body}</div>;
  return (
    <button type="button" onClick={onClick} aria-label={actionLabel} className={cn(shell, 'outline-none transition-colors hover:border-primary/30 hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring')}>
      {body}
    </button>
  );
}

export function KeyValueList({ items, className }: { items: Array<{ label: string; value: ReactNode; hidden?: boolean }>; className?: string }) {
  return (
    <dl className={cn('divide-y divide-border/70 text-sm', className)}>
      {items.filter((item) => !item.hidden).map((item) => (
        <div key={item.label} className="flex min-w-0 items-start justify-between gap-4 py-2 first:pt-0 last:pb-0">
          <dt className="shrink-0 text-muted-foreground">{item.label}</dt>
          <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{item.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function LoadingBlock({ rows = 4, label = 'Carregando…', className }: { rows?: number; label?: string; className?: string }) {
  return (
    <div role="status" aria-label={label} className={cn('space-y-2.5', className)}>
      {Array.from({ length: rows }).map((_, index) => <Skeleton key={index} className="h-11 w-full rounded-xl" />)}
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function LoadingTiles({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-label="Carregando indicadores" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, index) => <Skeleton key={index} className="h-[7.5rem] rounded-2xl" />)}
    </div>
  );
}

export function ErrorBlock({ message, onRetry, busy }: { message: string; onRetry?: () => void; busy?: boolean }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-status-red/25 bg-status-red/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
      <span className="flex items-start gap-2">
        <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-status-red" />
        {message}
      </span>
      {onRetry && <Button size="sm" variant="outline" onClick={onRetry} disabled={busy}>{busy ? 'Tentando…' : 'Tentar novamente'}</Button>}
    </div>
  );
}

export function Empty({ title, description, action, icon }: { title: string; description?: string; action?: ReactNode; icon?: ReactNode }) {
  return <EmptyState title={title} description={description} action={action} icon={icon} className="rounded-xl border-border/80 bg-muted/20 py-8" />;
}

export function SearchField({
  value,
  onChange,
  placeholder = 'Buscar',
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label: string;
  className?: string;
}) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="h-10 rounded-xl pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button type="button" aria-label="Limpar busca" onClick={() => onChange('')} className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
          <X aria-hidden="true" className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/** Controle segmentado: uma opção ativa por vez, com contador opcional. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string; count?: number }>;
  label: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('inline-flex min-w-0 max-w-full flex-wrap gap-1 rounded-xl border bg-muted/40 p-1', className)}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              active ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
            {option.count !== undefined && option.count > 0 && (
              <span className={cn('rounded-full px-1.5 text-[10px] font-semibold leading-4', active ? 'bg-primary text-primary-foreground' : 'bg-muted-foreground/15')}>{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Avatar({ name, className }: { name?: string | null; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('grid size-9 shrink-0 place-items-center rounded-full bg-primary/12 text-xs font-semibold text-primary', className)}>
      {initials(name)}
    </span>
  );
}

export function CopyButton({ value, label = 'Copiar', className }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className={cn('gap-1.5', className)}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        } catch {
          toast.error('Não foi possível copiar. Selecione o texto e copie manualmente.');
        }
      }}
    >
      {copied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
      {copied ? 'Copiado' : label}
    </Button>
  );
}

export function FieldBlock({ id, label, hint, error, required, children, className }: { id?: string; label: string; hint?: ReactNode; error?: string | null; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <label htmlFor={id} className={cn('block text-xs font-medium text-foreground', required && 'field-required')}>{label}</label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : hint ? <p className="text-[11px] leading-relaxed text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Valor que só muda depois de uma pausa na digitação (buscas na API). */
export function useDebouncedValue<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Baixa um texto como arquivo (CSV etc.). */
export function downloadText(content: string, fileName: string, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function csvCell(value: unknown) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}
