'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, Flag, RefreshCw, ServerCog } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { cn } from '@/lib/utils';
import { useAdmin } from '../admin-context';
import { apiErrorMessage, formatBytes, formatDateTime, formatNumber, formatRelative, formatUptime } from '../admin-format';
import type { DashboardPayload, FeatureFlagRow, MigrationRow, SystemHealth } from '../admin-types';
import { Empty, ErrorBlock, KeyValueList, LoadingBlock, PageIntro, Panel, Pill } from '../admin-ui';

const WEB_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? '1.0.0+dev';

export function SystemSection() {
  const queryClient = useQueryClient();
  const { can } = useAdmin();
  const system = useQuery({
    queryKey: ['platform-admin', 'system'],
    queryFn: () => platformAdminApi<{ health: SystemHealth; migrations: MigrationRow[] }>('/database'),
    enabled: can('platform.database.health'),
    refetchInterval: 60_000,
  });
  const flags = useQuery({
    queryKey: ['platform-admin', 'feature-flags'],
    queryFn: () => platformAdminApi<{ flags: FeatureFlagRow[] }>('/feature-flags'),
    enabled: can('platform.feature_flags.manage'),
  });
  const dashboard = useQuery({
    queryKey: ['platform-admin', 'dashboard'],
    queryFn: () => platformAdminApi<DashboardPayload>('/dashboard'),
    enabled: can('platform.dashboard.view'),
  });
  const sync = useMutation({
    mutationFn: () => platformAdminApi<{ ok: boolean; syncedAt: string }>('/sync-foundation', { method: 'POST' }),
    onSuccess: () => {
      toast.success('Catálogo de módulos e planos sincronizado.');
      void queryClient.invalidateQueries({ queryKey: ['platform-admin'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível sincronizar.')),
  });
  const toggleFlag = useMutation({
    mutationFn: (flag: FeatureFlagRow) => platformAdminApi('/feature-flags', {
      method: 'POST',
      json: { key: flag.key, name: flag.name, description: flag.description ?? null, enabled: !flag.enabled, rolloutPercentage: flag.rolloutPercentage ?? null, environment: flag.environment ?? null, experimental: Boolean(flag.experimental) },
    }),
    onSuccess: () => {
      toast.success('Funcionalidade atualizada.');
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'feature-flags'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  const health = system.data?.health;
  const apiVersion = health?.version ?? null;
  const versionMismatch = Boolean(apiVersion && apiVersion !== WEB_VERSION && !WEB_VERSION.endsWith('+dev'));

  return (
    <div className="space-y-5">
      <PageIntro
        section="system"
        actions={can('platform.internal_users.manage') ? (
          <Button variant="outline" className="gap-2" disabled={sync.isPending} onClick={() => sync.mutate()}>
            <RefreshCw aria-hidden="true" className={cn('size-4', sync.isPending && 'animate-spin')} /> Sincronizar catálogo
          </Button>
        ) : undefined}
      />

      {system.isError && <ErrorBlock message={apiErrorMessage(system.error)} onRetry={() => void system.refetch()} />}
      {system.isLoading && <LoadingBlock rows={6} />}

      {health && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Aplicação" icon={ServerCog} actions={<Pill tone={health.status === 'ONLINE' ? 'green' : 'red'} dot>{health.status === 'ONLINE' ? 'Operando' : 'Com falha'}</Pill>}>
            <KeyValueList
              items={[
                { label: 'Versão do portal (web)', value: WEB_VERSION },
                { label: 'Versão da API', value: apiVersion ?? 'Não informada' },
                { label: 'Ambiente', value: health.environment === 'production' ? 'Produção' : health.environment },
                { label: 'API no ar há', value: formatUptime(health.uptimeSeconds) },
                { label: 'Iniciada em', value: formatDateTime(health.startedAt) },
                { label: 'Node.js', value: health.nodeVersion ?? '—' },
                { label: 'Memória da API', value: `${formatBytes(health.memoryRssBytes)} (heap ${formatBytes(health.heapUsedBytes)})` },
                { label: 'Último catálogo sincronizado', value: dashboard.data?.cards.lastCatalogSyncAt ? formatRelative(dashboard.data.cards.lastCatalogSyncAt) : 'Automático ao iniciar', hidden: !can('platform.dashboard.view') },
              ]}
            />
            {versionMismatch && <p className="mt-3 rounded-xl bg-status-yellow/10 p-3 text-xs">A API e o portal estão em versões diferentes. Confira o último deploy.</p>}
          </Panel>
          <Panel title="Banco de dados" icon={Database} actions={<Pill tone={health.status === 'ONLINE' ? 'green' : 'red'} dot>{health.provider ?? 'PostgreSQL'}</Pill>}>
            <KeyValueList
              items={[
                { label: 'Tempo de resposta', value: `${formatNumber(health.responseMs)} ms` },
                { label: 'Tamanho', value: formatBytes(health.databaseSizeBytes) },
                { label: 'Conexões abertas', value: formatNumber(health.connections) },
                { label: 'Tabelas', value: formatNumber(health.tables) },
                { label: 'Migrations aplicadas', value: formatNumber(health.migrations?.applied) },
                { label: 'Migrations com falha', value: health.migrations?.failed ? <Pill tone="red">{health.migrations.failed}</Pill> : 'Nenhuma' },
                { label: 'Última migration', value: health.migrations?.lastName ? `${health.migrations.lastName} · ${formatRelative(health.migrations.lastAt)}` : '—' },
              ]}
            />
            {health.message && <p className="mt-3 rounded-xl bg-status-red/10 p-3 text-xs">{health.message}</p>}
          </Panel>
        </div>
      )}

      {system.data && (
        <Panel title="Migrations mais recentes" description="Mudanças de estrutura do banco aplicadas no deploy." bodyClassName="p-0 sm:p-0">
          {system.data.migrations.length === 0 ? <div className="p-4"><Empty title="Sem registro de migrations" /></div> : (
            <ul className="divide-y divide-border/70">
              {system.data.migrations.map((migration) => (
                <li key={migration.name} className="flex flex-col gap-1 px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <span className="min-w-0 break-all font-mono text-xs">{migration.name}</span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                    {migration.failed ? <Pill tone="red">Falhou</Pill> : migration.rolledBackAt ? <Pill tone="yellow">Revertida</Pill> : <Pill tone="green">Aplicada</Pill>}
                    {formatDateTime(migration.finishedAt ?? migration.startedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {can('platform.feature_flags.manage') && (
        <Panel title="Funcionalidades experimentais" description="Liga e desliga recursos em teste. As regras por empresa ficam na Central do Portal." icon={Flag} bodyClassName="p-0 sm:p-0">
          {flags.isLoading && <LoadingBlock className="p-4" />}
          {flags.data && flags.data.flags.length === 0 && <div className="p-4"><Empty title="Nenhuma funcionalidade experimental cadastrada" /></div>}
          <ul className="divide-y divide-border/70">
            {(flags.data?.flags ?? []).map((flag) => (
              <li key={flag.key} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{flag.name || flag.key}</p>
                  <p className="break-words text-xs text-muted-foreground">{flag.description || flag.key}{flag.rolloutPercentage != null ? ` · ${flag.rolloutPercentage}% dos acessos` : ''}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Pill tone={flag.enabled ? 'green' : 'gray'} dot>{flag.enabled ? 'Ligada' : 'Desligada'}</Pill>
                  <Button size="sm" variant="outline" disabled={toggleFlag.isPending} onClick={() => toggleFlag.mutate(flag)}>{flag.enabled ? 'Desligar' : 'Ligar'}</Button>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
