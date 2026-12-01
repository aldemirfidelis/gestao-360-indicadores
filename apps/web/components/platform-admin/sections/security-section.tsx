'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LifeBuoy, MonitorSmartphone, ShieldAlert, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmDialog } from '@/components/platform/confirm-dialog';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { useAdmin } from '../admin-context';
import {
  apiErrorMessage,
  auditActionLabel,
  companyDisplayName,
  deviceLabel,
  formatDateTime,
  formatNumber,
  formatRelative,
  resultLabel,
  resultTone,
  userRoleLabel,
} from '../admin-format';
import type { AccessLogRow, SessionsPayload, SupportSession } from '../admin-types';
import { Empty, ErrorBlock, FieldBlock, LoadingBlock, PageIntro, Panel, Pill, SearchField, Segmented, StatTile, useDebouncedValue } from '../admin-ui';

type SecurityTab = 'companies' | 'internal' | 'access' | 'support';

export function SecuritySection() {
  const { setParams, can } = useAdmin();
  const params = useSearchParams();
  const raw = params.get('tab');
  const tab: SecurityTab = raw === 'internal' || raw === 'support' ? raw : raw === 'access' || raw === 'denied' ? 'access' : 'companies';
  const sessions = useQuery({ queryKey: ['platform-admin', 'sessions'], queryFn: () => platformAdminApi<SessionsPayload>('/sessions'), refetchInterval: 60_000 });

  return (
    <div className="space-y-5">
      <PageIntro section="security" />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Sessões de usuários das empresas" value={formatNumber(sessions.data?.companySessions.length ?? 0)} icon={Users} tone="blue" context="Dispositivos com acesso válido agora" />
        <StatTile label="Sessões da equipe interna" value={formatNumber(sessions.data?.adminSessions.length ?? 0)} icon={MonitorSmartphone} tone="purple" context="Acessos ao Portal Admin" />
        <StatTile label="Acessos negados em 24 h" value={formatNumber(sessions.data?.deniedLast24h ?? 0)} icon={ShieldAlert} tone={(sessions.data?.deniedLast24h ?? 0) > 0 ? 'red' : 'gray'} context="Senha errada ou sem permissão" />
        <StatTile label="Suporte em andamento" value={formatNumber(sessions.data?.activeSupport ?? 0)} icon={LifeBuoy} tone={(sessions.data?.activeSupport ?? 0) > 0 ? 'yellow' : 'gray'} context="Sessões somente leitura abertas" />
      </div>

      <Segmented<SecurityTab>
        label="Assunto"
        value={tab}
        onChange={(next) => setParams({ tab: next === 'companies' ? null : next })}
        options={[
          { value: 'companies', label: 'Sessões das empresas' },
          { value: 'internal', label: 'Sessões internas' },
          { value: 'access', label: 'Acessos ao portal', count: sessions.data?.deniedLast24h },
          ...(can('platform.support_mode.start') ? [{ value: 'support' as const, label: 'Modo suporte' }] : []),
        ]}
      />

      {sessions.isError && tab !== 'access' && tab !== 'support' && <ErrorBlock message={apiErrorMessage(sessions.error)} onRetry={() => void sessions.refetch()} />}
      {tab === 'companies' && <CompanySessions data={sessions.data} loading={sessions.isLoading} />}
      {tab === 'internal' && <InternalSessions data={sessions.data} loading={sessions.isLoading} />}
      {tab === 'access' && <AccessLogs />}
      {tab === 'support' && <SupportMode />}
    </div>
  );
}

function CompanySessions({ data, loading }: { data?: SessionsPayload; loading: boolean }) {
  const queryClient = useQueryClient();
  const { can } = useAdmin();
  const [search, setSearch] = useState('');
  const [target, setTarget] = useState<{ id: string; label: string; all?: string } | null>(null);
  const revoke = useMutation({
    mutationFn: (value: { id: string; all?: string }) => value.all
      ? platformAdminApi(`/users/${value.all}/revoke-sessions`, { method: 'POST' })
      : platformAdminApi(`/sessions/company/${value.id}/revoke`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Sessão encerrada. A pessoa precisará entrar de novo.');
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'sessions'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível encerrar a sessão.')),
  });
  const term = search.trim().toLowerCase();
  const rows = useMemo(() => (data?.companySessions ?? []).filter((session) => !term || [session.user.name, session.user.email, session.user.company?.name, session.user.company?.tradeName, session.ip].some((value) => (value ?? '').toLowerCase().includes(term))), [data?.companySessions, term]);
  const canManage = can('platform.users.manage');

  return (
    <Panel title="Sessões abertas nas empresas" description="Cada linha é um dispositivo conectado. Encerrar desconecta só aquele dispositivo." bodyClassName="p-0 sm:p-0">
      <div className="border-b border-border/70 p-3"><SearchField value={search} onChange={setSearch} label="Buscar sessões" placeholder="Pessoa, e-mail, empresa ou IP" /></div>
      {loading && <LoadingBlock className="p-3" />}
      {data && rows.length === 0 && <div className="p-3"><Empty title="Nenhuma sessão encontrada" /></div>}
      <ul className="divide-y divide-border/70">
        {rows.map((session) => (
          <li key={session.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{session.user.name} <span className="font-normal text-muted-foreground">· {companyDisplayName(session.user.company ?? null) || 'Empresa'}</span></p>
              <p className="truncate text-xs text-muted-foreground">{session.user.email}{session.user.role ? ` · ${userRoleLabel(session.user.role)}` : ''}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{deviceLabel(session.userAgent)} · {session.ip ?? 'IP não informado'} · entrou {formatRelative(session.createdAt)}</p>
            </div>
            {canManage && (
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="outline" onClick={() => setTarget({ id: session.id, label: `${session.user.name} (${deviceLabel(session.userAgent)})` })}>Encerrar</Button>
                <Button size="sm" variant="ghost" onClick={() => setTarget({ id: session.id, label: `todas as sessões de ${session.user.name}`, all: session.user.id })}>Encerrar todas</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Encerrar sessão?"
        description={target ? `Encerrar ${target.label}. Quem estiver usando precisará entrar de novo.` : undefined}
        confirmLabel="Encerrar"
        destructive
        onConfirm={async () => {
          if (target) await revoke.mutateAsync(target).catch(() => undefined);
        }}
      />
    </Panel>
  );
}

function InternalSessions({ data, loading }: { data?: SessionsPayload; loading: boolean }) {
  const queryClient = useQueryClient();
  const { can, me, logout } = useAdmin();
  const [target, setTarget] = useState<{ id: string; label: string } | null>(null);
  const revoke = useMutation({
    mutationFn: (id: string) => platformAdminApi<{ ok: boolean; current: boolean }>(`/sessions/internal/${id}/revoke`, { method: 'POST' }),
    onSuccess: (result) => {
      if (result.current) {
        void logout();
        return;
      }
      toast.success('Sessão interna encerrada.');
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'sessions'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível encerrar a sessão.')),
  });
  const canManage = can('platform.internal_users.manage');
  return (
    <Panel title="Sessões da equipe interna" description="Quem está com o Portal Admin aberto e em qual dispositivo." bodyClassName="p-0 sm:p-0">
      {loading && <LoadingBlock className="p-3" />}
      {data && data.adminSessions.length === 0 && <div className="p-3"><Empty title="Nenhuma sessão interna aberta" /></div>}
      <ul className="divide-y divide-border/70">
        {(data?.adminSessions ?? []).map((session) => {
          const current = session.id === me.sessionId;
          return (
            <li key={session.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">{session.user.name}{current && <Pill tone="green">Esta sessão</Pill>}</p>
                <p className="truncate text-xs text-muted-foreground">{session.user.email}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{deviceLabel(session.userAgent)} · {session.ip ?? 'IP não informado'} · última atividade {formatRelative(session.lastSeenAt ?? session.createdAt)}</p>
              </div>
              {canManage && <Button size="sm" variant="outline" onClick={() => setTarget({ id: session.id, label: current ? 'esta sessão (você sairá do portal)' : `a sessão de ${session.user.name}` })}>Encerrar</Button>}
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Encerrar sessão interna?"
        description={target ? `Encerrar ${target.label}.` : undefined}
        confirmLabel="Encerrar"
        destructive
        onConfirm={async () => {
          if (target) await revoke.mutateAsync(target.id).catch(() => undefined);
        }}
      />
    </Panel>
  );
}

function AccessLogs() {
  const [result, setResult] = useState('DENIED');
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const [take, setTake] = useState(50);
  const logs = useQuery({
    queryKey: ['platform-admin', 'access-logs', result, q, take],
    queryFn: () => {
      const query = new URLSearchParams({ take: String(take) });
      if (result) query.set('result', result);
      if (q) query.set('q', q);
      return platformAdminApi<{ rows: AccessLogRow[]; total: number }>(`/access-logs?${query.toString()}`);
    },
    placeholderData: (previous) => previous,
  });
  return (
    <Panel title="Acessos ao Portal Admin" description="Entradas, saídas, trocas de senha e tentativas negadas na área administrativa." bodyClassName="p-0 sm:p-0">
      <div className="grid gap-2 border-b border-border/70 p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <SearchField value={search} onChange={setSearch} label="Buscar acessos" placeholder="E-mail, IP ou mensagem" />
        <NativeSelect aria-label="Resultado" className="h-10 rounded-xl" value={result} onChange={(event) => setResult(event.target.value)}>
          <option value="DENIED">Somente negados</option>
          <option value="SUCCESS">Somente com sucesso</option>
          <option value="">Todos</option>
        </NativeSelect>
      </div>
      {logs.isLoading && <LoadingBlock className="p-3" />}
      {logs.isError && <div className="p-3"><ErrorBlock message={apiErrorMessage(logs.error)} onRetry={() => void logs.refetch()} /></div>}
      {logs.data && logs.data.rows.length === 0 && <div className="p-3"><Empty title={result === 'DENIED' ? 'Nenhuma tentativa negada' : 'Nenhum acesso encontrado'} /></div>}
      <ul className="divide-y divide-border/70">
        {(logs.data?.rows ?? []).map((row) => (
          <li key={row.id} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-center sm:gap-3">
            <Pill tone={resultTone(row.result)}>{resultLabel(row.result)}</Pill>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{auditActionLabel(row.action)} · {row.userEmail ?? 'E-mail não identificado'}</p>
              <p className="break-words text-xs text-muted-foreground">{[row.message, row.path, row.ip, deviceLabel(row.userAgent)].filter(Boolean).join(' · ')}</p>
            </div>
            <time dateTime={row.createdAt} title={formatDateTime(row.createdAt)} className="shrink-0 text-xs text-muted-foreground">{formatRelative(row.createdAt)}</time>
          </li>
        ))}
      </ul>
      {logs.data && logs.data.total > logs.data.rows.length && (
        <div className="border-t p-3 text-center">
          <Button size="sm" variant="outline" onClick={() => setTake((value) => Math.min(value + 50, 200))} disabled={take >= 200 || logs.isFetching}>
            {take >= 200 ? 'Refine a busca para ver mais' : `Carregar mais (${formatNumber(logs.data.total - logs.data.rows.length)} restantes)`}
          </Button>
        </div>
      )}
    </Panel>
  );
}

function SupportMode() {
  const queryClient = useQueryClient();
  const { companies } = useAdmin();
  const [form, setForm] = useState({ companyId: '', reason: 'Diagnóstico técnico', justification: '', minutes: '60' });
  const [endTarget, setEndTarget] = useState<SupportSession | null>(null);
  const sessions = useQuery({ queryKey: ['platform-admin', 'support-sessions'], queryFn: () => platformAdminApi<SupportSession[]>('/support-sessions') });
  const start = useMutation({
    mutationFn: () => platformAdminApi('/support-sessions', { method: 'POST', json: { companyId: form.companyId, reason: form.reason.trim(), justification: form.justification.trim(), minutes: Number(form.minutes), readOnly: true } }),
    onSuccess: () => {
      toast.success('Modo suporte iniciado e registrado na auditoria.');
      setForm((current) => ({ ...current, justification: '' }));
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'support-sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'sessions'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível iniciar o modo suporte.')),
  });
  const end = useMutation({
    mutationFn: (id: string) => platformAdminApi(`/support-sessions/${id}/end`, { method: 'PATCH' }),
    onSuccess: () => {
      toast.success('Modo suporte encerrado.');
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'support-sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'sessions'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível encerrar.')),
  });
  const valid = form.companyId && form.reason.trim().length >= 3 && form.justification.trim().length >= 10;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid && !start.isPending) start.mutate();
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <Panel title="Iniciar modo suporte" description="Registra um acesso somente leitura a uma empresa, com motivo e prazo. Tudo fica na auditoria." icon={KeyRound}>
        <form onSubmit={submit} className="space-y-3.5">
          <FieldBlock id="support-company" label="Empresa" required>
            <NativeSelect id="support-company" className="h-10 rounded-xl" value={form.companyId} onChange={(event) => setForm({ ...form, companyId: event.target.value })}>
              <option value="">Selecione</option>
              {companies.map((company) => <option key={company.id} value={company.id}>{companyDisplayName(company)}</option>)}
            </NativeSelect>
          </FieldBlock>
          <FieldBlock id="support-reason" label="Motivo" required>
            <Input id="support-reason" value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} />
          </FieldBlock>
          <FieldBlock id="support-justification" label="Justificativa" required hint="Ao menos 10 caracteres. Ex.: chamado #, pedido do cliente, erro investigado.">
            <Textarea id="support-justification" rows={3} value={form.justification} onChange={(event) => setForm({ ...form, justification: event.target.value })} />
          </FieldBlock>
          <FieldBlock id="support-minutes" label="Duração">
            <NativeSelect id="support-minutes" className="h-10 rounded-xl" value={form.minutes} onChange={(event) => setForm({ ...form, minutes: event.target.value })}>
              {[15, 30, 60, 120, 240].map((minutes) => <option key={minutes} value={minutes}>{minutes < 60 ? `${minutes} minutos` : `${minutes / 60} hora(s)`}</option>)}
            </NativeSelect>
          </FieldBlock>
          <Button type="submit" className="w-full" disabled={!valid || start.isPending}>{start.isPending ? 'Iniciando…' : 'Iniciar somente leitura'}</Button>
        </form>
      </Panel>
      <Panel title="Histórico do modo suporte" bodyClassName="p-0 sm:p-0">
        {sessions.isLoading && <LoadingBlock className="p-3" />}
        {sessions.isError && <div className="p-3"><ErrorBlock message={apiErrorMessage(sessions.error)} onRetry={() => void sessions.refetch()} /></div>}
        {sessions.data && sessions.data.length === 0 && <div className="p-3"><Empty title="Nenhum modo suporte registrado" /></div>}
        <ul className="divide-y divide-border/70">
          {(sessions.data ?? []).map((session) => (
            <li key={session.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {session.companyName ?? 'Empresa'}
                  <Pill tone={session.state === 'ACTIVE' ? 'yellow' : 'gray'} dot>{session.state === 'ACTIVE' ? 'Em andamento' : session.state === 'EXPIRED' ? 'Expirado' : 'Encerrado'}</Pill>
                </p>
                <p className="break-words text-xs text-muted-foreground">{session.reason} · {session.justification}</p>
                <p className="text-xs text-muted-foreground">{session.adminEmail} · {formatDateTime(session.createdAt)}{session.state === 'ACTIVE' ? ` · até ${formatDateTime(session.expiresAt)}` : ''}</p>
              </div>
              {session.state === 'ACTIVE' && <Button size="sm" variant="outline" onClick={() => setEndTarget(session)}>Encerrar</Button>}
            </li>
          ))}
        </ul>
      </Panel>
      <ConfirmDialog
        open={endTarget !== null}
        onOpenChange={(open) => !open && setEndTarget(null)}
        title="Encerrar modo suporte?"
        description={endTarget ? `${endTarget.companyName ?? 'Empresa'} · iniciado por ${endTarget.adminEmail}.` : undefined}
        confirmLabel="Encerrar"
        onConfirm={async () => {
          if (endTarget) await end.mutateAsync(endTarget.id).catch(() => undefined);
        }}
      />
    </div>
  );
}
