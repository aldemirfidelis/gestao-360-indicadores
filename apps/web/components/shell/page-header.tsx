import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Props {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: ReactNode;
  summary?: ReactNode;
  children?: ReactNode;
  compact?: boolean;
  highlight?: boolean;
  className?: string;
  breadcrumbs?: Array<{ label: string; href?: string }>;
  tone?: 'neutral' | 'launch' | 'view' | 'admin';
}

const toneClass: Record<NonNullable<Props['tone']>, string> = {
  neutral: 'text-primary',
  launch: 'text-status-blue',
  view: 'text-status-green',
  admin: 'text-status-purple',
};

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  summary,
  children,
  compact = false,
  highlight = false,
  className,
  breadcrumbs,
  tone = 'neutral',
}: Props) {
  return (
    <header
      data-page-header
      className={cn('mb-5 min-w-0', className)}
    >
      <div className={cn(highlight ? 'workspace-hero rounded-2xl px-5 py-5 shadow-sm sm:px-6 sm:py-6' : compact ? 'py-0.5' : 'py-1')}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Caminho da página" className={cn('mb-2.5 flex flex-wrap items-center gap-1 text-xs', highlight ? 'text-white/80' : 'text-muted-foreground')}>
          {breadcrumbs.map((b, index) => (
            <span key={`${b.label}-${index}`} className="inline-flex items-center gap-1">
              {b.href ? (
                <Link href={b.href} className="transition-colors hover:text-foreground">
                  {b.label}
                </Link>
              ) : (
                <span aria-current={index === breadcrumbs.length - 1 ? 'page' : undefined}>{b.label}</span>
              )}
              {index < breadcrumbs.length - 1 && <ChevronRight aria-hidden="true" className="size-3 opacity-60" />}
            </span>
          ))}
        </nav>
      )}
      <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 flex-1">
          {eyebrow && (
            <div className={cn('mb-1.5 text-xs font-medium', highlight ? 'text-indigo-100' : toneClass[tone])}>
              {eyebrow}
            </div>
          )}
          <h1 className={cn('break-words font-semibold leading-tight tracking-[-0.035em]', compact ? 'text-2xl' : 'text-[1.75rem] sm:text-[2rem]', highlight && 'sm:text-[2.25rem]')}>{title}</h1>
          {description && <p className={cn('mt-1.5 max-w-[68ch] text-sm leading-relaxed', highlight ? 'text-indigo-100' : 'text-muted-foreground')}>{description}</p>}
        </div>
        {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 lg:justify-end xl:max-w-[55%]">{actions}</div>}
      </div>
      {children && <div className="mt-4 min-w-0">{children}</div>}
      </div>
      {summary && <div data-page-summary className="mt-4 min-w-0">{summary}</div>}
    </header>
  );
}
