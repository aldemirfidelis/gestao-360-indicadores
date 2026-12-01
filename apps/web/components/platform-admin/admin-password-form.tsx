'use client';

import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Check, Eye, EyeOff, KeyRound, LogOut, X } from 'lucide-react';
import { toast } from 'sonner';
import { BrandLogo } from '@/components/brand/brand-logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { cn } from '@/lib/utils';
import { apiErrorMessage } from './admin-format';
import type { PlatformProfile } from './admin-types';

/** Regras da senha interna (as mesmas da API). */
export function passwordChecks(password: string, email?: string) {
  const local = (email ?? '').split('@')[0]?.toLowerCase() ?? '';
  return [
    { label: 'Ao menos 10 caracteres', ok: password.length >= 10 },
    { label: 'Letras e números', ok: /[A-Za-zÀ-ÿ]/.test(password) && /\d/.test(password) },
    { label: 'Não contém o seu e-mail', ok: !password || local.length < 4 || !password.toLowerCase().includes(local) },
  ];
}

export function ChangePasswordForm({ email, onChanged, temporary = false }: { email: string; onChanged?: (result: { otherSessionsRevoked: number }) => void; temporary?: boolean }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [visible, setVisible] = useState(false);
  const checks = passwordChecks(form.newPassword, email);
  const matches = form.confirmPassword.length > 0 && form.confirmPassword === form.newPassword;
  const ready = form.currentPassword.length > 0 && checks.every((check) => check.ok) && matches;

  const change = useMutation({
    mutationFn: () => platformAdminApi<{ ok: boolean; otherSessionsRevoked: number }>('/auth/change-password', {
      method: 'POST',
      json: { currentPassword: form.currentPassword, newPassword: form.newPassword },
    }),
    onSuccess: (result) => {
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast.success(result.otherSessionsRevoked > 0 ? `Senha alterada. ${result.otherSessionsRevoked} outra(s) sessão(ões) encerrada(s).` : 'Senha alterada.');
      onChanged?.(result);
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível alterar a senha.')),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (ready && !change.isPending) change.mutate();
  }

  const type = visible ? 'text' : 'password';
  return (
    <form onSubmit={submit} className="space-y-3.5" autoComplete="on">
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className="space-y-1.5">
        <label htmlFor="pa-current-password" className="text-xs font-medium">{temporary ? 'Senha temporária' : 'Senha atual'}</label>
        <Input id="pa-current-password" type={type} autoComplete="current-password" value={form.currentPassword} onChange={(event) => setForm({ ...form, currentPassword: event.target.value })} className="h-11 rounded-xl" required />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="pa-new-password" className="text-xs font-medium">Nova senha</label>
        <div className="relative">
          <Input id="pa-new-password" type={type} autoComplete="new-password" value={form.newPassword} onChange={(event) => setForm({ ...form, newPassword: event.target.value })} className="h-11 rounded-xl pr-11" aria-describedby="pa-password-rules" required />
          <button type="button" onClick={() => setVisible(!visible)} aria-label={visible ? 'Ocultar senhas' : 'Mostrar senhas'} className="absolute right-1 top-1 grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted">
            {visible ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
          </button>
        </div>
        <ul id="pa-password-rules" className="grid gap-1 pt-1 text-xs sm:grid-cols-3">
          {checks.map((check) => (
            <li key={check.label} className={cn('flex items-center gap-1.5', check.ok ? 'text-status-green' : 'text-muted-foreground')}>
              {check.ok ? <Check aria-hidden="true" className="size-3.5" /> : <X aria-hidden="true" className="size-3.5" />}
              {check.label}
              <span className="sr-only">{check.ok ? ': atendido' : ': pendente'}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="pa-confirm-password" className="text-xs font-medium">Repita a nova senha</label>
        <Input id="pa-confirm-password" type={type} autoComplete="new-password" value={form.confirmPassword} onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} className="h-11 rounded-xl" required />
        {form.confirmPassword.length > 0 && !matches && <p className="text-xs text-destructive">As senhas não conferem.</p>}
      </div>
      <Button type="submit" className="h-11 w-full gap-2 rounded-xl" disabled={!ready || change.isPending}>
        <KeyRound aria-hidden="true" className="size-4" />
        {change.isPending ? 'Salvando…' : 'Salvar nova senha'}
      </Button>
      <p className="text-[11px] leading-relaxed text-muted-foreground">Ao trocar a senha, as outras sessões abertas com a sua conta são encerradas.</p>
    </form>
  );
}

/** Primeiro acesso ou senha redefinida: nada abre antes da senha própria. */
export function PasswordChangeGate({ me, onDone, onLogout }: { me: PlatformProfile; onDone: () => void; onLogout: () => void }) {
  return (
    <main className="mobile-workspace grid min-h-dvh place-items-center bg-background px-4 py-[max(1.5rem,env(safe-area-inset-top))] text-foreground">
      <section aria-labelledby="password-gate-title" className="w-full max-w-md rounded-2xl border bg-card p-5 shadow-sm sm:p-7">
        <div className="mb-5 flex items-center gap-2.5">
          <BrandLogo variant="icon" size="sm" />
          <span className="text-sm font-semibold">Gestão 360 · Admin Global</span>
        </div>
        <h1 id="password-gate-title" className="text-2xl font-semibold tracking-tight">Defina a sua senha</h1>
        <p className="mb-5 mt-2 text-sm leading-relaxed text-muted-foreground">
          Olá, {me.name.split(' ')[0]}. Você entrou com uma senha temporária. Escolha uma senha própria para liberar o portal.
        </p>
        <ChangePasswordForm email={me.email} temporary onChanged={onDone} />
        <Button type="button" variant="ghost" className="mt-3 w-full gap-2" onClick={onLogout}>
          <LogOut aria-hidden="true" className="size-4" /> Sair
        </Button>
      </section>
    </main>
  );
}
