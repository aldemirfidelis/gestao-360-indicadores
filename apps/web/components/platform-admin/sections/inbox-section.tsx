'use client';

import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Building2, Lock, Mail, MessageCircle, Paperclip, Phone, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmDialog } from '@/components/platform/confirm-dialog';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { cn } from '@/lib/utils';
import { useAdmin } from '../admin-context';
import {
  apiErrorMessage,
  CLOSED_TICKET_STATUSES,
  formatDateTime,
  formatRelative,
  priorityTone,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  ticketStatusLabel,
  ticketStatusTone,
} from '../admin-format';
import type { ContactMessage, SupportTicket } from '../admin-types';
import { Avatar, Empty, ErrorBlock, KeyValueList, LoadingBlock, PageIntro, Panel, Pill, SearchField, Segmented, useDebouncedValue } from '../admin-ui';

type InboxTab = 'contacts' | 'support';
type ContactFilter = 'all' | 'unread' | 'read';

export function InboxSection() {
  const { inbox, setParams } = useAdmin();
  const params = useSearchParams();
  const tab: InboxTab = params.get('tab') === 'support' ? 'support' : 'contacts';

  return (
    <div>
      <PageIntro
        section="inbox"
        actions={
          <Segmented<InboxTab>
            label="Tipo de mensagem"
            value={tab}
            onChange={(next) => setParams({ tab: next === 'contacts' ? null : next, contact: null, ticket: null, filter: null })}
            options={[
              { value: 'contacts', label: 'Contatos do site', count: inbox?.unreadContacts },
              { value: 'support', label: 'Chamados', count: inbox?.openTickets },
            ]}
          />
        }
      />
      {tab === 'contacts' ? <ContactsInbox /> : <TicketsInbox />}
    </div>
  );
}

function ContactsInbox() {
  const queryClient = useQueryClient();
  const { can, setParams } = useAdmin();
  const params = useSearchParams();
  const filter = (['unread', 'read'].includes(params.get('filter') ?? '') ? params.get('filter') : 'all') as ContactFilter;
  const selectedId = params.get('contact');
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const [deleteTarget, setDeleteTarget] = useState<ContactMessage | null>(null);
  const canManage = can('platform.inbox.manage');

  const contacts = useQuery({
    queryKey: ['platform-admin', 'inbox', 'contacts', q, filter],
    queryFn: () => {
      const search = new URLSearchParams();
      if (q) search.set('q', q);
      if (filter !== 'all') search.set('read', filter === 'read' ? 'true' : 'false');
      return platformAdminApi<ContactMessage[]>(`/inbox/contacts?${search.toString()}`);
    },
    placeholderData: (previous) => previous,
  });
  const selected = contacts.data?.find((contact) => contact.id === selectedId) ?? null;

  const markRead = useMutation({
    mutationFn: ({ id, read }: { id: string; read: boolean }) => platformAdminApi(`/inbox/contacts/${id}/read`, { method: 'PATCH', json: { read } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'inbox'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível atualizar a mensagem.')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => platformAdminApi(`/inbox/contacts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Mensagem excluída.');
      setParams({ contact: null });
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'inbox'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível excluir a mensagem.')),
  });

  // Abrir uma mensagem não lida a marca como lida.
  useEffect(() => {
    if (selected && !selected.read && canManage && !markRead.isPending) markRead.mutate({ id: selected.id, read: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  const open = (id: string | null) => setParams({ contact: id }, { push: true });

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <Panel className={cn(selected && 'hidden lg:block')} title="Contatos do site" description="Formulários de contato, demonstração, suporte e LGPD enviados pelo site." bodyClassName="p-0 sm:p-0">
        <div className="flex flex-col gap-2 border-b border-border/70 p-3 sm:flex-row sm:items-center">
          <SearchField value={search} onChange={setSearch} label="Buscar contatos" placeholder="Buscar mensagens" className="flex-1" />
          <Segmented<ContactFilter>
            label="Filtrar contatos"
            value={filter}
            onChange={(next) => setParams({ filter: next === 'all' ? null : next, contact: null })}
            options={[{ value: 'all', label: 'Todas' }, { value: 'unread', label: 'Não lidas' }, { value: 'read', label: 'Lidas' }]}
          />
        </div>
        {contacts.isLoading && <LoadingBlock className="p-3" />}
        {contacts.isError && <div className="p-3"><ErrorBlock message={apiErrorMessage(contacts.error)} onRetry={() => void contacts.refetch()} /></div>}
        {contacts.data && contacts.data.length === 0 && <div className="p-3"><Empty title={filter === 'unread' ? 'Nenhuma mensagem não lida' : 'Nenhuma mensagem encontrada'} /></div>}
        <ul className="divide-y divide-border/70 lg:max-h-[calc(100dvh-20rem)] lg:overflow-y-auto">
          {contacts.data?.map((contact) => (
            <li key={contact.id}>
              <button
                type="button"
                onClick={() => open(contact.id)}
                aria-current={contact.id === selectedId ? 'true' : undefined}
                className={cn(
                  'flex w-full gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/60',
                  contact.id === selectedId && 'bg-primary/5',
                )}
              >
                <span aria-hidden="true" className={cn('mt-2 size-2 shrink-0 rounded-full', contact.read ? 'bg-transparent' : 'bg-primary')} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={cn('min-w-0 truncate text-sm', contact.read ? 'font-medium' : 'font-semibold')}>{contact.name}</span>
                    <time dateTime={contact.createdAt} className="shrink-0 text-xs text-muted-foreground">{formatRelative(contact.createdAt)}</time>
                  </span>
                  <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="truncate">{contact.company}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{contact.requestType}</span>
                  </span>
                  <span className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground">{contact.message}</span>
                  {!contact.read && <span className="sr-only">Não lida</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      <div className={cn('min-w-0 space-y-3', !selected && 'hidden lg:block')}>
        {selected && (
          <Button variant="ghost" className="min-h-10 gap-2 lg:hidden" onClick={() => open(null)}>
            <ArrowLeft aria-hidden="true" className="size-4" /> Voltar às mensagens
          </Button>
        )}
        {selected ? (
          <Panel
            title={<span className="flex items-center gap-3"><Avatar name={selected.name} /> <span className="min-w-0"><span className="block truncate">{selected.name}</span><span className="block truncate text-xs font-normal text-muted-foreground">{[selected.role, selected.company].filter(Boolean).join(' · ')}</span></span></span>}
            actions={<Pill tone="blue">{selected.requestType}</Pill>}
          >
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" className="gap-1.5">
                  <a href={`mailto:${selected.email}?subject=${encodeURIComponent(`Gestão 360 · ${selected.requestType}`)}`}><Mail aria-hidden="true" className="size-4" /> Responder por e-mail</a>
                </Button>
                {selected.phone && (
                  <>
                    <Button asChild size="sm" variant="outline" className="gap-1.5">
                      <a href={`https://wa.me/${selected.phone.replace(/\D/g, '').replace(/^(?!55)(\d{10,11})$/, '55$1')}`} target="_blank" rel="noreferrer"><MessageCircle aria-hidden="true" className="size-4" /> WhatsApp</a>
                    </Button>
                    <Button asChild size="sm" variant="outline" className="gap-1.5">
                      <a href={`tel:${selected.phone.replace(/[^\d+]/g, '')}`}><Phone aria-hidden="true" className="size-4" /> Ligar</a>
                    </Button>
                  </>
                )}
              </div>
              <KeyValueList
                items={[
                  { label: 'E-mail', value: <a href={`mailto:${selected.email}`} className="text-primary hover:underline">{selected.email}</a> },
                  { label: 'Telefone', value: selected.phone || 'Não informado' },
                  { label: 'Empresa', value: selected.company },
                  { label: 'Recebida em', value: formatDateTime(selected.createdAt) },
                ]}
              />
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">Mensagem</p>
                <p className="whitespace-pre-wrap break-words rounded-xl border bg-muted/30 p-3.5 text-sm leading-relaxed">{selected.message}</p>
              </div>
              {canManage && (
                <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
                  <Button size="sm" variant="ghost" disabled={markRead.isPending} onClick={() => markRead.mutate({ id: selected.id, read: !selected.read })}>
                    {selected.read ? 'Marcar como não lida' : 'Marcar como lida'}
                  </Button>
                  <Button size="sm" variant="ghost" className="gap-1.5 text-destructive hover:text-destructive" onClick={() => setDeleteTarget(selected)}>
                    <Trash2 aria-hidden="true" className="size-4" /> Excluir
                  </Button>
                </div>
              )}
            </div>
          </Panel>
        ) : (
          <div className="grid h-48 place-items-center rounded-2xl border border-dashed text-sm text-muted-foreground">Selecione uma mensagem para ler.</div>
        )}
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        title="Excluir mensagem?"
        description={deleteTarget ? `A mensagem de ${deleteTarget.name} (${deleteTarget.email}) será apagada definitivamente.` : undefined}
        confirmLabel="Excluir"
        destructive
        onConfirm={async () => {
          if (deleteTarget) await remove.mutateAsync(deleteTarget.id).catch(() => undefined);
        }}
      />
    </div>
  );
}

function TicketsInbox() {
  const queryClient = useQueryClient();
  const { can, setParams } = useAdmin();
  const params = useSearchParams();
  const selectedId = params.get('ticket');
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const [status, setStatus] = useState('open');
  const [priority, setPriority] = useState('');
  const canManage = can('platform.inbox.manage');

  const tickets = useQuery({
    queryKey: ['platform-admin', 'inbox', 'tickets', q],
    queryFn: () => platformAdminApi<SupportTicket[]>(`/inbox/support-tickets${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    placeholderData: (previous) => previous,
  });
  const rows = useMemo(() => (tickets.data ?? []).filter((ticket) => {
    if (status === 'open' && CLOSED_TICKET_STATUSES.has(ticket.status)) return false;
    if (status !== 'open' && status !== 'all' && ticket.status !== status) return false;
    return !priority || ticket.priority === priority;
  }), [priority, status, tickets.data]);

  const detail = useQuery({
    queryKey: ['platform-admin', 'inbox', 'ticket', selectedId],
    queryFn: () => platformAdminApi<SupportTicket>(`/inbox/support-tickets/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const open = (id: string | null) => setParams({ ticket: id }, { push: true });

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
      <Panel className={cn(selectedId && 'hidden lg:block')} title="Chamados de suporte" description="Abertos pelos usuários das empresas na Central de Atendimento." bodyClassName="p-0 sm:p-0">
        <div className="grid gap-2 border-b border-border/70 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <SearchField value={search} onChange={setSearch} label="Buscar chamados" placeholder="Título, descrição ou solicitante" />
          <NativeSelect aria-label="Situação do chamado" className="h-10 rounded-xl" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="open">Em aberto</option>
            <option value="all">Todos</option>
            {TICKET_STATUSES.map((value) => <option key={value} value={value}>{ticketStatusLabel(value)}</option>)}
          </NativeSelect>
          <NativeSelect aria-label="Prioridade" className="h-10 rounded-xl" value={priority} onChange={(event) => setPriority(event.target.value)}>
            <option value="">Todas as prioridades</option>
            {TICKET_PRIORITIES.map((value) => <option key={value} value={value}>{value}</option>)}
          </NativeSelect>
        </div>
        {tickets.isLoading && <LoadingBlock className="p-3" />}
        {tickets.isError && <div className="p-3"><ErrorBlock message={apiErrorMessage(tickets.error)} onRetry={() => void tickets.refetch()} /></div>}
        {tickets.data && rows.length === 0 && <div className="p-3"><Empty title={status === 'open' ? 'Nenhum chamado em aberto' : 'Nenhum chamado encontrado'} /></div>}
        <ul className="divide-y divide-border/70 lg:max-h-[calc(100dvh-20rem)] lg:overflow-y-auto">
          {rows.map((ticket) => (
            <li key={ticket.id}>
              <button
                type="button"
                onClick={() => open(ticket.id)}
                aria-current={ticket.id === selectedId ? 'true' : undefined}
                className={cn('w-full px-4 py-3 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/60', ticket.id === selectedId && 'bg-primary/5')}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-semibold">{ticket.title}</span>
                  <time dateTime={ticket.createdAt} className="shrink-0 text-xs text-muted-foreground">{formatRelative(ticket.createdAt)}</time>
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{ticket.company?.name ?? 'Empresa'} · {ticket.requesterName}</span>
                <span className="mt-2 flex flex-wrap gap-1.5">
                  <Pill tone={ticketStatusTone(ticket.status)} dot>{ticketStatusLabel(ticket.status)}</Pill>
                  <Pill tone={priorityTone(ticket.priority)}>Prioridade {ticket.priority.toLowerCase()}</Pill>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      <div className={cn('min-w-0 space-y-3', !selectedId && 'hidden lg:block')}>
        {selectedId && (
          <Button variant="ghost" className="min-h-10 gap-2 lg:hidden" onClick={() => open(null)}>
            <ArrowLeft aria-hidden="true" className="size-4" /> Voltar aos chamados
          </Button>
        )}
        {!selectedId && <div className="grid h-48 place-items-center rounded-2xl border border-dashed text-sm text-muted-foreground">Selecione um chamado para atender.</div>}
        {selectedId && detail.isLoading && <LoadingBlock rows={6} />}
        {selectedId && detail.isError && <ErrorBlock message={apiErrorMessage(detail.error, 'Não foi possível abrir o chamado.')} onRetry={() => void detail.refetch()} />}
        {detail.data && selectedId && (
          <TicketDetail
            ticket={detail.data}
            canManage={canManage}
            onChanged={() => {
              void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'inbox'] });
            }}
          />
        )}
      </div>
    </div>
  );
}

function TicketDetail({ ticket, canManage, onChanged }: { ticket: SupportTicket; canManage: boolean; onChanged: () => void }) {
  const [reply, setReply] = useState('');
  const [internal, setInternal] = useState(false);

  useEffect(() => {
    setReply('');
    setInternal(false);
  }, [ticket.id]);

  const update = useMutation({
    mutationFn: (patch: { status?: string; priority?: string }) => platformAdminApi(`/inbox/support-tickets/${ticket.id}`, { method: 'PATCH', json: patch }),
    onSuccess: () => {
      toast.success('Chamado atualizado.');
      onChanged();
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível atualizar o chamado.')),
  });
  const send = useMutation({
    mutationFn: () => platformAdminApi(`/inbox/support-tickets/${ticket.id}/messages`, { method: 'POST', json: { message: reply.trim(), isInternal: internal } }),
    onSuccess: () => {
      toast.success(internal ? 'Nota interna registrada.' : 'Resposta enviada ao solicitante.');
      setReply('');
      onChanged();
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível enviar a resposta.')),
  });

  function onComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && reply.trim() && !send.isPending) {
      event.preventDefault();
      send.mutate();
    }
  }

  const messages = ticket.messages ?? [];
  return (
    <Panel
      title={ticket.title}
      description={`Chamado #${ticket.id.slice(0, 8)} · aberto ${formatRelative(ticket.createdAt)} por ${ticket.requesterName}`}
      actions={<Pill tone={ticketStatusTone(ticket.status)} dot>{ticketStatusLabel(ticket.status)}</Pill>}
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5 text-xs font-medium">
            Situação
            <NativeSelect className="h-10 rounded-xl" value={ticket.status} disabled={!canManage || update.isPending} onChange={(event) => update.mutate({ status: event.target.value })}>
              {TICKET_STATUSES.map((value) => <option key={value} value={value}>{ticketStatusLabel(value)}</option>)}
            </NativeSelect>
          </label>
          <label className="grid gap-1.5 text-xs font-medium">
            Prioridade
            <NativeSelect className="h-10 rounded-xl" value={ticket.priority} disabled={!canManage || update.isPending} onChange={(event) => update.mutate({ priority: event.target.value })}>
              {TICKET_PRIORITIES.map((value) => <option key={value} value={value}>{value}</option>)}
            </NativeSelect>
          </label>
        </div>

        <KeyValueList
          items={[
            { label: 'Empresa', value: <span className="inline-flex items-center gap-1.5"><Building2 aria-hidden="true" className="size-3.5 text-muted-foreground" />{ticket.company?.name ?? '—'}</span> },
            { label: 'Solicitante', value: <a className="text-primary hover:underline" href={`mailto:${ticket.requesterEmail}`}>{ticket.requesterName} · {ticket.requesterEmail}</a> },
            { label: 'Tipo', value: ticket.type ?? '—', hidden: !ticket.type },
            { label: 'Módulo', value: ticket.module ?? '—', hidden: !ticket.module },
            { label: 'Responsável', value: ticket.assignedToUser?.name ?? 'Equipe Gestão 360' },
          ]}
        />

        {ticket.description && <p className="whitespace-pre-wrap break-words rounded-xl border bg-muted/30 p-3.5 text-sm leading-relaxed">{ticket.description}</p>}

        {(ticket.attachments?.length ?? 0) > 0 && (
          <ul className="flex flex-wrap gap-2">
            {ticket.attachments!.map((file) => (
              <li key={file.id}>
                <a href={file.fileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs hover:bg-muted">
                  <Paperclip aria-hidden="true" className="size-3.5" /> {file.fileName}
                </a>
              </li>
            ))}
          </ul>
        )}

        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Conversa</p>
          <ol className="space-y-2.5 rounded-xl border bg-muted/20 p-3">
            {messages.length === 0 && <li className="py-4 text-center text-xs text-muted-foreground">Nenhuma resposta ainda.</li>}
            {messages.map((message) => {
              const fromRequester = Boolean(message.user && message.user.email === ticket.requesterEmail);
              const fromSupport = !message.user;
              return (
                <li key={message.id} className={cn('flex', fromRequester ? 'justify-start' : 'justify-end')}>
                  <div
                    className={cn(
                      'max-w-[88%] rounded-2xl border px-3.5 py-2.5 text-sm shadow-sm',
                      message.isInternal
                        ? 'border-status-yellow/40 bg-status-yellow/10'
                        : fromRequester
                          ? 'bg-card'
                          : 'border-primary/20 bg-primary/8',
                    )}
                  >
                    <p className="mb-1 flex flex-wrap items-center gap-x-2 text-[11px] font-medium text-muted-foreground">
                      {message.isInternal && <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300"><Lock aria-hidden="true" className="size-3" />Nota interna</span>}
                      <span>{message.user?.name ?? message.authorName ?? (fromSupport ? 'Suporte Gestão 360' : 'Solicitante')}</span>
                      <time dateTime={message.createdAt}>{formatDateTime(message.createdAt)}</time>
                    </p>
                    <p className="whitespace-pre-wrap break-words leading-relaxed">{message.message}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>

        {canManage && (
          <form
            className="space-y-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (reply.trim()) send.mutate();
            }}
          >
            <label htmlFor="ticket-reply" className="sr-only">{internal ? 'Nota interna' : 'Resposta ao solicitante'}</label>
            <Textarea
              id="ticket-reply"
              rows={4}
              value={reply}
              onChange={(event) => setReply(event.target.value)}
              onKeyDown={onComposerKey}
              placeholder={internal ? 'Anotação visível só para a equipe interna…' : 'Escreva a resposta ao solicitante…'}
              className={cn('rounded-xl', internal && 'border-status-yellow/50 bg-status-yellow/5')}
            />
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex cursor-pointer select-none items-center gap-2 text-xs">
                <input type="checkbox" checked={internal} onChange={(event) => setInternal(event.target.checked)} className="size-4 accent-[hsl(var(--primary))]" />
                Nota interna (o solicitante não vê nem recebe e-mail)
              </label>
              <Button type="submit" size="sm" className="gap-1.5" disabled={!reply.trim() || send.isPending}>
                <Send aria-hidden="true" className="size-4" />
                {send.isPending ? 'Enviando…' : internal ? 'Registrar nota' : 'Enviar resposta'}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">Ctrl + Enter envia. Respostas ao solicitante também vão por e-mail.</p>
          </form>
        )}
      </div>
    </Panel>
  );
}
