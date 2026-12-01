'use client';

import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Inbox,
  KeyRound,
  LogIn,
  RefreshCw,
  ServerCog,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { cn } from '@/lib/utils';
import { useAdmin } from '../admin-context';
import { DailyColumns, RankedBars } from '../admin-charts';
import {
  apiErrorMessage,
  auditActionLabel,
  formatBytes,
  formatDateTime,
  formatNumber,
  formatRelative,
  formatUptime,
  resultLabel,
  resultTone,
  type Tone,
} from '../admin-format';
import type { SectionKey } from '../admin-sections';
import type { DashboardPayload } from '../admin-types';
import { ErrorBlock, KeyValueList, LoadingTiles, PageIntro, Panel, Pill, StatTile } from '../admin-ui';

const ALERT_TARGET: Record<string, { section: SectionKey; params?: Record<string, string>; tone: Tone; icon: typeof Inbox }> = {
  'inbox.unread': { section: 'inbox', params: { tab: 'contacts', filter: 'unread' }, tone: 'blue', icon: Inbox },
  'tickets.open': { section: 'inbox', params: { tab: 'support' }, tone: 'yellow', icon: Inbox },
  'contracts.expiring': { section: 'companies', tone: 'yellow', icon: Building2 },
  'companies.no_admin': { section: 'companies', tone: 'yellow', icon: Users },
  'companies.suspended': { section: 'companies', params: { lifecycle: 'SUSPENDED' }, tone: 'red', icon: Building2 },
  'modules.exceptions': { section: 'modules', tone: 'gray', icon: Building2 },
  'security.denied': { section: 'security', params: { tab: 'denied' }, tone: 'red', icon: KeyRound },
  'migrations.failed': { section: 'system', tone: 'red', icon: ServerCog },
};

function greeting(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(now));
  return hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
}

function num(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function DashboardSection() {
  const { me, navigate, can } = useAdmin();
  const dashboard = useQuery({
    queryKey: ['platform-admin', 'dashboard'],
    queryFn: () => platformAdminApi<DashboardPayload>('/dashboard'),
    refetchInterval: 120_000,
  });

  const firstName = me.name.split(' ')[0];
  const data = dashboard.data;
  const cards = data?.cards ?? {};
  const alerts = (data?.alerts ?? []).filter((alert) => alert.count > 0 && ALERT_TARGET[alert.code]);
  const health = data?.health;
  const logins = (data?.charts.loginsByDay ?? []).map((row) => ({ day: row.day, value: row.logins }));
  const loginsTotal = logins.reduce((sum, row) => sum + row.value, 0);
  const inboxTotal = num(cards.unreadContacts) + num(cards.openTickets);

  return (
    <div className="space-y-5">
      <PageIntro
        section="dashboard"
        title={`${greeting()}, ${firstName}`}
        description={data?.generatedAt ? `Visão geral da plataforma · atualizado ${formatRelative(data.generatedAt)}.` : 'Visão geral da plataforma.'}
        actions={
          <Button variant="outline" size="sm" className="gap-2" onClick={() => void dashboard.refetch()} disabled={dashboard.isFetching}>
            <RefreshCw aria-hidden="true" className={cn('size-4', dashboard.isFetching && 'animate-spin')} />
            Atualizar
          </Button>
        }
      />

      {dashboard.isError && <ErrorBlock message={apiErrorMessage(dashboard.error, 'Não foi possível carregar o painel.')} onRetry={() => void dashboard.refetch()} busy={dashboard.isFetching} />}
      {dashboard.isLoading && <LoadingTiles />}

      {data && (
        <div className={cn('space-y-5 transition-opacity', dashboard.isFetching && 'opacity-80')}>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatTile
              label="Empresas ativas"
              value={formatNumber(cards.activeCompanies)}
              icon={Building2}
              tone="blue"
              context={`de ${formatNumber(cards.totalCompanies)} · ${formatNumber(cards.implementationCompanies)} em implantação · ${formatNumber(cards.trialCompanies)} em teste`}
              onClick={can('platform.companies.view') ? () => navigate('companies') : undefined}
              actionLabel="Empresas ativas: abrir empresas"
            />
            <StatTile
              label="Usuários ativos em 30 dias"
              value={formatNumber(cards.activeUsers30d)}
              icon={Users}
              tone="green"
              context={`de ${formatNumber(cards.totalUsers)} cadastrados · ${formatNumber(cards.activeUsers7d)} nos últimos 7 dias`}
            />
            <StatTile
              label="Entradas hoje"
              value={formatNumber(cards.accessesToday)}
              icon={LogIn}
              tone="purple"
              context={`${formatNumber(cards.accessesMonth)} no mês · ${formatNumber(cards.onlineUsers)} conectados agora`}
            />
            {can('platform.inbox.view') ? (
              <StatTile
                label="Caixa de entrada"
                value={formatNumber(inboxTotal)}
                icon={Inbox}
                tone={inboxTotal > 0 ? 'yellow' : 'gray'}
                context={`${formatNumber(cards.unreadContacts)} contatos não lidos · ${formatNumber(cards.openTickets)} chamados abertos`}
                onClick={() => navigate('inbox')}
                actionLabel="Caixa de entrada: abrir"
              />
            ) : (
              <StatTile label="Erros em 30 dias" value={formatNumber(cards.recentErrors)} icon={AlertTriangle} tone={num(cards.recentErrors) > 0 ? 'red' : 'gray'} context="Ações do portal que terminaram em erro" />
            )}
          </div>

          <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
            <Panel title="Entradas nos últimos 14 dias" description={`${formatNumber(loginsTotal)} entradas de usuários das empresas no período (horário de Brasília).`}>
              {logins.length > 0 ? <DailyColumns data={logins} label="Entradas por dia nos últimos 14 dias" valueLabel="entradas" /> : <p className="text-sm text-muted-foreground">Sem entradas no período.</p>}
            </Panel>

            <Panel title="Precisa de atenção" description={alerts.length ? 'Pendências que pedem uma ação no portal.' : undefined}>
              {alerts.length === 0 ? (
                <div className="flex items-center gap-3 rounded-xl bg-status-green/8 p-4 text-sm">
                  <CheckCircle2 aria-hidden="true" className="size-5 shrink-0 text-status-green" />
                  <span><strong className="font-semibold">Tudo em ordem.</strong> Nenhuma pendência no momento.</span>
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {alerts.map((alert) => {
                    const target = ALERT_TARGET[alert.code];
                    const Icon = target.icon;
                    return (
                      <li key={alert.code}>
                        <button
                          type="button"
                          onClick={() => navigate(target.section, target.params)}
                          className="flex w-full items-center gap-3 rounded-xl border border-transparent px-2.5 py-2.5 text-left text-sm outline-none transition-colors hover:border-border hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1">{alert.label}</span>
                          <Pill tone={target.tone}>{formatNumber(alert.count)}</Pill>
                          <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          </div>

          <div className="grid min-w-0 gap-5 lg:grid-cols-2">
            <Panel title="Empresas por plano" description="Clientes cadastrados em cada pacote comercial.">
              <RankedBars
                label="Empresas por plano"
                valueLabel="empresas"
                rows={(data.charts.companiesByPlan ?? []).map((row) => ({ key: row.planCode, label: row.planName ?? row.planCode, value: row.companies }))}
                emptyText="Nenhuma empresa com plano definido."
              />
            </Panel>
            <Panel title="Empresas que mais entraram em 30 dias" description="Entradas de usuários por empresa.">
              <RankedBars
                label="Entradas por empresa em 30 dias"
                valueLabel="entradas"
                rows={(data.charts.topCompanies ?? []).map((row) => ({ key: row.companyId, label: row.name, value: row.logins }))}
                emptyText="Nenhuma entrada nos últimos 30 dias."
              />
            </Panel>
          </div>

          <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
            {health && (
              <Panel
                title="Saúde da plataforma"
                actions={<Pill tone={health.status === 'ONLINE' ? 'green' : 'red'} dot>{health.status === 'ONLINE' ? 'Operando' : 'Com falha'}</Pill>}
              >
                <KeyValueList
                  items={[
                    { label: 'Versão publicada', value: health.version ?? '—' },
                    { label: 'Servidor no ar há', value: formatUptime(health.uptimeSeconds) },
                    { label: 'Resposta do banco', value: `${formatNumber(health.responseMs)} ms` },
                    { label: 'Tamanho do banco', value: formatBytes(health.databaseSizeBytes) },
                    { label: 'Conexões abertas', value: formatNumber(health.connections), hidden: health.connections === null || health.connections === undefined },
                    { label: 'Migrations aplicadas', value: health.migrations ? `${formatNumber(health.migrations.applied)}${health.migrations.failed ? ` · ${health.migrations.failed} com falha` : ''}` : '—' },
                    { label: 'Memória da API', value: formatBytes(health.memoryRssBytes) },
                  ]}
                />
                {can('platform.database.health') && (
                  <Button variant="ghost" size="sm" className="mt-3 gap-1.5 px-0 text-primary hover:bg-transparent hover:underline" onClick={() => navigate('system')}>
                    Ver detalhes do sistema <ArrowRight aria-hidden="true" className="size-4" />
                  </Button>
                )}
              </Panel>
            )}

            <Panel
              title="Atividade recente no portal"
              actions={can('platform.audit_logs.view') ? <Button variant="ghost" size="sm" onClick={() => navigate('audit')}>Ver auditoria</Button> : undefined}
            >
              {data.recentAudit.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma ação registrada ainda.</p>
              ) : (
                <ol className="space-y-3">
                  {data.recentAudit.map((row) => (
                    <li key={row.id} className="flex min-w-0 items-start gap-3 text-sm">
                      <span aria-hidden="true" className={cn('mt-1.5 size-2 shrink-0 rounded-full', row.result === 'SUCCESS' ? 'bg-status-green' : 'bg-status-red')} />
                      <div className="min-w-0 flex-1">
                        <p className="min-w-0 break-words">
                          <span className="font-medium">{auditActionLabel(row.action)}</span>
                          {row.targetLabel && <span className="text-muted-foreground"> · {row.targetLabel}</span>}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {row.userEmail ?? 'Sistema'} · <time dateTime={row.createdAt} title={formatDateTime(row.createdAt)}>{formatRelative(row.createdAt)}</time>
                        </p>
                      </div>
                      {row.result !== 'SUCCESS' && <Pill tone={resultTone(row.result)}>{resultLabel(row.result)}</Pill>}
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
