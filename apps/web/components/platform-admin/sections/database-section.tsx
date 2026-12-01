'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { dbAdminNav, DB_ADMIN_BASE } from '@/components/database-admin/nav';
import { cn } from '@/lib/utils';
import { useAdmin } from '../admin-context';
import { LoadingBlock, PageIntro } from '../admin-ui';


/**
 * Só as telas que operam com escopo por empresa verificável. Editor SQL,
 * estrutura, índices e diagnóstico global estão desligados na API para o
 * Portal Admin e não entram no pacote da página.
 */
const PAGES = {
  overview: dynamic(() => import('@/app/(app)/settings/database/page'), { loading: () => <LoadingBlock rows={6} /> }),
  tables: dynamic(() => import('@/app/(app)/settings/database/tables/page'), { loading: () => <LoadingBlock rows={6} /> }),
  records: dynamic(() => import('@/app/(app)/settings/database/records/page'), { loading: () => <LoadingBlock rows={6} /> }),
  'import-export': dynamic(() => import('@/app/(app)/settings/database/import-export/page'), { loading: () => <LoadingBlock rows={6} /> }),
  backups: dynamic(() => import('@/app/(app)/settings/database/backups/page'), { loading: () => <LoadingBlock rows={6} /> }),
  audit: dynamic(() => import('@/app/(app)/settings/database/audit/page'), { loading: () => <LoadingBlock rows={6} /> }),
} as const;

type DatabaseTab = keyof typeof PAGES;

const TableDetail = dynamic(() => import('@/components/database-admin/table-detail-content').then((m) => m.TableDetailContent), { loading: () => <LoadingBlock rows={6} /> });

function tabOf(href: string): DatabaseTab {
  const segment = href.replace(DB_ADMIN_BASE, '').split('/').filter(Boolean)[0] ?? 'overview';
  return segment in PAGES ? (segment as DatabaseTab) : 'overview';
}

export function DatabaseSection() {
  const { setParams } = useAdmin();
  const params = useSearchParams();
  const raw = params.get('dbTab') ?? 'overview';
  const tab: DatabaseTab = raw in PAGES ? (raw as DatabaseTab) : 'overview';
  const table = params.get('table');
  const active = dbAdminNav.find((item) => tabOf(item.href) === tab);
  const Page = PAGES[tab];

  return (
    <div>
      <PageIntro section="databaseAdmin" />
      <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-[17rem_minmax(0,1fr)]">
        <nav aria-label="Banco de dados" className="xl:sticky xl:top-0 xl:self-start">
          <ul className="flex gap-1.5 overflow-x-auto rounded-2xl border bg-card p-1.5 xl:flex-col xl:overflow-visible">
            {dbAdminNav.map((item) => {
              const Icon = item.icon;
              const itemTab = tabOf(item.href);
              const selected = itemTab === tab && !table;
              return (
                <li key={item.href} className="shrink-0">
                  <button
                    type="button"
                    aria-current={selected ? 'page' : undefined}
                    onClick={() => setParams({ dbTab: itemTab === 'overview' ? null : itemTab, table: null }, { push: true })}
                    className={cn(
                      'flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                      selected ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span className="min-w-0">
                      <span className="block whitespace-nowrap font-medium leading-tight xl:whitespace-normal">{item.label}</span>
                      <span className="hidden text-[11px] text-muted-foreground xl:block">{item.description}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <section aria-label={active?.label ?? 'Banco de dados'} className="min-w-0 rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
          {table ? <TableDetail table={table} onBack={() => setParams({ table: null })} /> : <Page />}
        </section>
      </div>
    </div>
  );
}
