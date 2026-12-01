'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ChangeEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Building2, Camera, Check, ChevronDown, ChevronRight, ChevronsUpDown, Home, KeyRound, LifeBuoy, LogOut, Menu, Moon, Search, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useAuth } from '@/components/auth/auth-provider';
import { AccordionNavigation } from '@/components/shell/accordion-navigation';
import { isActivePath, visibleAllNavSections } from '@/components/shell/navigation';
import { DemoContactButton } from './demo-contact-card';
import { NotificationsBell } from './notifications-bell';
import { UserAvatar } from '@/components/communication/user-avatar';
import { api } from '@/lib/api';
import { BrandLogo } from '@/components/brand/brand-logo';
import { CompanyLogo } from '@/components/brand/company-logo';
import { InstallAppButton } from '@/components/pwa/pwa-manager';

interface SearchResult {
  id: string;
  type: string;
  label: string;
  description: string;
  href: string;
  status: string;
}

export function Topbar() {
  const { setTheme, resolvedTheme } = useTheme();
  const { user, logout, refreshUser } = useAuth();
  const pathname = usePathname();
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const [shortcutKey, setShortcutKey] = useState('Ctrl');
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const profileRef = useRef<HTMLDivElement | null>(null);
  const sections = visibleAllNavSections(user);
  const section = sections.find((s) => s.items.some((i) => isActivePath(pathname, i.href, i.exact)));
  const profileRole = user?.accessProfile?.name ?? user?.jobTitle;
  const changeTheme = () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');

  useEffect(() => {
    if (/Mac|iPhone|iPad/i.test(navigator.platform)) setShortcutKey('⌘');
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        const target = event.target;
        if (target instanceof HTMLElement && target !== searchInput.current &&
            (target.isContentEditable || target.closest('input, textarea, select, [role="dialog"], [aria-modal="true"]'))) return;
        event.preventDefault();
        searchInput.current?.focus();
        setSearchOpen(true);
        return;
      }
      if (event.key !== 'Escape' || document.querySelector('[data-pwa-install-guide]')) return;
      setSearchOpen(false);
      setProfileOpen(false);
    }
    function handleClickOutside(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Element) || target.closest('[data-pwa-install-guide]')) return;
      if (profileRef.current && !profileRef.current.contains(target)) setProfileOpen(false);
    }
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const globalSearch = useQuery<SearchResult[]>({
    queryKey: ['global-search', user?.companyId, search.trim()],
    queryFn: ({ signal }) => api<SearchResult[]>(`/search?q=${encodeURIComponent(search.trim())}&limit=6`, { signal }),
    enabled: search.trim().length >= 2 && searchOpen,
  });

  const avatarMutation = useMutation({
    mutationFn: (avatarUrl: string | null) => api('/profile/me', { method: 'PATCH', json: { avatarUrl } }),
    onSuccess: async () => {
      await refreshUser();
      toast.success('Foto atualizada');
    },
    onError: (error: Error) => toast.error(error.message || 'Não foi possível atualizar a foto'),
  });

  const passwordMutation = useMutation({
    mutationFn: async () => {
      if (passwordForm.newPassword !== passwordForm.confirmPassword) throw new Error('Digite a senha novamente igual à nova senha.');
      if (passwordForm.newPassword.length < 6) throw new Error('A nova senha precisa ter pelo menos 6 caracteres.');
      return api('/auth/me/password', { method: 'PATCH', json: passwordForm });
    },
    onSuccess: () => {
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast.success('Senha alterada. Entre novamente com a nova senha.');
      void logout();
    },
    onError: (error: Error) => toast.error(error.message || 'Não foi possível alterar a senha'),
  });

  const handleAvatarFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Selecione uma imagem válida.');
      return;
    }
    if (file.size > 1_500_000) {
      toast.error('A imagem deve ter até 1,5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => avatarMutation.mutate(String(reader.result));
    reader.onerror = () => toast.error('Não foi possível ler a imagem.');
    reader.readAsDataURL(file);
  };

  return (
    <header className="relative z-30 grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 border-b border-border/85 bg-card/95 px-3 pb-2 pt-[calc(0.375rem+env(safe-area-inset-top))] text-foreground backdrop-blur sm:min-h-[65px] sm:grid-cols-[auto_minmax(0,auto)_minmax(8rem,1fr)_auto] sm:gap-3 sm:py-2 lg:grid-cols-[minmax(9rem,auto)_minmax(9rem,1fr)_auto] lg:px-7">
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogTrigger asChild>
          <Button variant="ghost" size="icon" className="size-10 rounded-lg text-muted-foreground lg:hidden" aria-label="Abrir menu">
            <Menu className="size-5" />
          </Button>
        </DialogTrigger>
        <DialogContent aria-describedby={undefined} className="workspace-sidebar left-2 top-2 flex h-[calc(100dvh-1rem)] max-h-none w-[min(340px,calc(100vw-1rem))] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-2xl border-white/10 p-0 text-[hsl(var(--shell-foreground))] [&>button]:text-white">
          <DialogHeader className="shrink-0 border-b border-white/12 px-4 py-4">
            <DialogTitle className="flex items-center gap-2 text-sm text-[hsl(var(--shell-foreground))]">
              <span className="sr-only">Menu do Gestão 360</span>
              <BrandLogo variant="horizontal" size="sm" theme="dark" />
              <CompanyLogo imgClassName="h-6 max-w-[80px]" />
            </DialogTitle>
          </DialogHeader>
          <AccordionNavigation mobile onNavigate={() => setMenuOpen(false)} />
        </DialogContent>
      </Dialog>

      <div className="flex min-w-0 items-center gap-2">
        {user?.role === 'SUPER_ADMIN' ? <CompanySwitcher /> : (
          <div className="flex min-w-0 items-center gap-2">
            <BrandLogo variant="icon" size="sm" className="size-7 shrink-0 lg:hidden" />
            <span className="truncate text-sm font-semibold tracking-tight">{user?.activeCompany?.name ?? section?.heading ?? 'Gestão 360'}</span>
          </div>
        )}
      </div>

      <div
        className="relative order-last col-span-full min-w-0 sm:order-none sm:col-span-1 sm:mx-auto sm:w-full sm:max-w-xl"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && searchOpen) {
            searchInput.current?.focus();
            setSearchOpen(false);
          }
          if (event.key === 'ArrowDown' && event.target === searchInput.current && searchOpen) {
            const firstResult = event.currentTarget.querySelector<HTMLAnchorElement>('[data-search-result]');
            if (firstResult) {
              event.preventDefault();
              firstResult.focus();
            }
          }
        }}
      >
        <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={searchInput}
          aria-label="Busca global"
          aria-keyshortcuts="Control+K Meta+K"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setSearchOpen(true);
          }}
          onFocus={() => setSearchOpen(true)}
          type="search"
          name="topbar-search"
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          placeholder="Buscar no Gestão 360"
          className="h-10 rounded-xl border-border bg-muted/60 pl-9 text-base placeholder:text-muted-foreground focus-visible:bg-card focus-visible:ring-[hsl(var(--workspace-accent))] focus-visible:ring-offset-0 sm:text-sm md:pr-14"
        />
        <kbd aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 hidden h-5 -translate-y-1/2 select-none items-center rounded-md border bg-card px-1.5 font-mono text-[10px] text-muted-foreground md:flex">
          {shortcutKey} K
        </kbd>
        </div>
        {searchOpen && search.trim().length >= 2 && (
          <div className="absolute inset-x-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-[0_16px_38px_#10182826]">
            <div className="border-b px-3 py-2 text-xs font-medium text-muted-foreground">
              Resultados da busca
            </div>
            <div className="max-h-[420px] overflow-y-auto p-1">
              {globalSearch.isLoading && (
                <div role="status" className="px-3 py-6 text-center text-sm text-muted-foreground">Buscando...</div>
              )}
              {globalSearch.isError && (
                <div role="alert" className="px-3 py-4 text-center text-sm">
                  <p>Não foi possível concluir a busca.</p>
                  <button type="button" className="mt-2 underline" onClick={() => {
                    searchInput.current?.focus();
                    void globalSearch.refetch();
                  }}>
                    Tentar novamente
                  </button>
                </div>
              )}
              {globalSearch.isSuccess && globalSearch.data.length === 0 && (
                <div role="status" className="px-3 py-6 text-center text-sm text-muted-foreground">Nada encontrado.</div>
              )}
              {globalSearch.data?.map((item) => (
                <Link
                  key={`${item.type}-${item.id}`}
                  href={item.href}
                  data-search-result
                  onClick={() => {
                    setSearchOpen(false);
                    setSearch('');
                  }}
                  className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm outline-none transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{item.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{item.description}</span>
                  </span>
                  <span className="shrink-0 rounded-md bg-muted px-1.5 py-1 text-[10px] font-medium text-muted-foreground">
                    {typeLabel(item.type)}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center gap-0.5 sm:gap-1">
        <Button variant="ghost" size="icon" className="hidden rounded-lg text-muted-foreground lg:inline-flex" aria-label="Ajuda" asChild>
          <Link href="/ajuda" title="Ajuda">
            <LifeBuoy className="h-4 w-4" />
          </Link>
        </Button>
        <NotificationsBell />
        <Button
          variant="ghost"
          size="icon"
          className="hidden rounded-lg text-muted-foreground lg:inline-flex"
          onClick={changeTheme}
          aria-label="Alternar tema"
        >
          {resolvedTheme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
        {user && (
          <div ref={profileRef} className="relative ml-0.5 flex items-center gap-0.5 border-l pl-1.5 sm:ml-1 sm:gap-1 sm:pl-2">
            <button
              type="button"
              onClick={() => setProfileOpen((open) => !open)}
              className="flex min-h-9 items-center gap-2 rounded-lg px-1 outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:px-1.5"
              aria-label="Abrir perfil"
              aria-expanded={profileOpen}
              title="Perfil"
            >
              <UserAvatar name={user.name} avatarUrl={user.avatarUrl} size="sm" />
              <span className="hidden max-w-[8.5rem] truncate text-xs font-medium xl:block">{user.name}</span>
              <ChevronDown aria-hidden="true" className="hidden size-3 text-muted-foreground xl:block" />
            </button>
            <Button variant="ghost" size="icon" className="rounded-lg text-muted-foreground" onClick={logout} aria-label="Sair" title="Sair">
              <LogOut className="h-4 w-4" />
            </Button>
            {user.isDemo && <DemoContactButton />}
            {profileOpen && (
              <div className="absolute right-0 top-11 z-50 max-h-[min(38rem,calc(100dvh-6rem))] w-[min(21rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border bg-popover p-3.5 text-popover-foreground shadow-[0_16px_38px_#10182826]">
                <div className="flex items-start gap-3 border-b border-border/60 pb-3">
                  <UserAvatar name={user.name} avatarUrl={user.avatarUrl} size="lg" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{user.name}</div>
                    <div className="truncate text-xs text-muted-foreground">{user.email}</div>
                    {profileRole && <div className="mt-1 text-xs text-muted-foreground">{profileRole}</div>}
                    {user.activeCompany?.name && <div className="mt-1 truncate text-xs text-muted-foreground">{user.activeCompany.name}</div>}
                  </div>
                </div>

                <div className="mt-2 grid gap-0.5 lg:hidden">
                  <Button variant="ghost" size="sm" className="justify-start gap-2" onClick={changeTheme}>
                    {resolvedTheme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
                    Alternar tema
                  </Button>
                  <Button variant="ghost" size="sm" className="justify-start gap-2" asChild>
                    <Link href="/ajuda" onClick={() => setProfileOpen(false)}><LifeBuoy className="size-4" /> Ajuda</Link>
                  </Button>
                </div>
                <InstallAppButton className="mt-3 w-full justify-start" />

                {!user.isDemo && <><div className="mt-4 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Foto</div>
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border px-3 text-xs font-medium transition-colors hover:bg-accent/35">
                      <Camera className="h-3.5 w-3.5" />
                      Alterar foto
                      <input type="file" accept="image/*" className="hidden" onChange={handleAvatarFile} />
                    </label>
                    {user.avatarUrl && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-3 text-xs"
                        onClick={() => avatarMutation.mutate(null)}
                        disabled={avatarMutation.isPending}
                      >
                        Remover
                      </Button>
                    )}
                  </div>
                </div>

                <form
                  className="mt-4 space-y-2 border-t border-border/60 pt-3"
                  autoComplete="off"
                  onSubmit={(e) => {
                    e.preventDefault();
                    passwordMutation.mutate();
                  }}
                >
                  <details className="group space-y-2">
                    <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md py-1 text-xs font-medium text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                      <KeyRound aria-hidden="true" className="size-4 text-muted-foreground" />
                      Alterar senha
                      <ChevronRight aria-hidden="true" className="ml-auto size-4 text-muted-foreground group-open:rotate-90" />
                    </summary>
                  {/* Campo de usuário oculto: dá ao Chrome um alvo dedicado para
                      associar às senhas deste formulário, evitando que ele
                      preencha automaticamente a busca global (fora do form)
                      com o e-mail salvo do usuário. */}
                  <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
                  <Input
                    type="password"
                    value={passwordForm.currentPassword}
                    onChange={(e) => setPasswordForm((prev) => ({ ...prev, currentPassword: e.target.value }))}
                    placeholder="Senha atual"
                    aria-label="Senha atual"
                    autoComplete="current-password"
                    className="h-8 text-xs"
                  />
                  <Input
                    type="password"
                    value={passwordForm.newPassword}
                    onChange={(e) => setPasswordForm((prev) => ({ ...prev, newPassword: e.target.value }))}
                    placeholder="Nova senha"
                    aria-label="Nova senha"
                    autoComplete="new-password"
                    className="h-8 text-xs"
                  />
                  <Input
                    type="password"
                    value={passwordForm.confirmPassword}
                    onChange={(e) => setPasswordForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                    placeholder="Digite a senha novamente"
                    aria-label="Confirmar nova senha"
                    autoComplete="new-password"
                    className="h-8 text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    className="h-8 w-full text-xs"
                    disabled={passwordMutation.isPending || !passwordForm.currentPassword || !passwordForm.newPassword || !passwordForm.confirmPassword}
                  >
                    {passwordMutation.isPending ? 'Aplicando...' : 'Aplicar'}
                  </Button>
                  </details>
                </form>
</>}              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}

interface SwitcherCompany {
  id: string;
  name: string;
  tradeName: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
}

function CompanySwitcher() {
  const { user, switchCompany } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  const companies = useQuery<SwitcherCompany[]>({
    queryKey: ['platform-companies'],
    queryFn: () => api<SwitcherCompany[]>('/platform/companies'),
    enabled: open && user?.role === 'SUPER_ADMIN',
  });

  if (user?.role !== 'SUPER_ADMIN') return null;

  const activeName = user.activeCompany?.name ?? 'Selecionar empresa';
  const enter = async (companyId: string | null) => {
    setBusy(true);
    try {
      await switchCompany(companyId);
    } catch {
      setBusy(false);
    }
  };

  const list = (companies.data ?? []).filter((c) =>
    [c.name, c.tradeName].filter(Boolean).join(' ').toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-10 min-w-0 max-w-full justify-start gap-2 rounded-lg px-1.5 sm:max-w-[11rem] xl:max-w-[15rem]"
          title="Trocar de empresa (superadministrador)"
        >
          <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate text-xs font-medium">{activeName}</span>
          {user.impersonating && (
            <span className="hidden shrink-0 rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-semibold uppercase text-amber-600 xl:inline">
              Admin
            </span>
          )}
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Trocar de empresa</DialogTitle>
        </DialogHeader>
        <p className="-mt-2 text-xs text-muted-foreground">
          Você entra no contexto da empresa escolhida para administrar todos os seus dados.
        </p>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar empresa..." className="h-9" />
        <button
          type="button"
          disabled={busy}
          onClick={() => enter(null)}
          className="flex items-center gap-2 rounded-md border border-dashed px-3 py-2 text-left text-sm transition-colors hover:bg-accent/35 disabled:opacity-60"
        >
          <Home className="h-4 w-4 text-muted-foreground" />
          <span>Minha empresa de origem</span>
        </button>
        <div className="max-h-[50vh] space-y-1 overflow-y-auto">
          {companies.isLoading && <div className="py-6 text-center text-sm text-muted-foreground">Carregando...</div>}
          {list.map((c) => {
            const isCurrent = user.companyId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                disabled={busy || isCurrent}
                onClick={() => enter(c.id)}
                className="flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors hover:bg-accent/35 disabled:cursor-default disabled:opacity-100"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{c.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{c.tradeName ?? ''}</span>
                </span>
                {isCurrent && <Check className="h-4 w-4 shrink-0 text-primary" />}
              </button>
            );
          })}
          {!companies.isLoading && list.length === 0 && (
            <div className="py-6 text-center text-sm text-muted-foreground">Nenhuma empresa encontrada.</div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function typeLabel(type: string) {
  const labels: Record<string, string> = {
    indicator: 'Indicador',
    org: 'Área',
    action: 'Ação',
    deviation: 'Desvio',
    meeting: 'Reunião',
    user: 'Usuário',
    objective: 'Objetivo estratégico',
    document: 'Documento',
    process: 'Processo',
    project: 'Projeto',
    okr: 'OKR',
    monthly: 'Reunião Mensal',
  };
  return labels[type] ?? type;
}
