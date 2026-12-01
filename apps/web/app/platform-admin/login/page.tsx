'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { platformAdminApi, setPlatformAdminTokens } from '@/lib/platform-admin-api';
import { BrandLogo } from '@/components/brand/brand-logo';
import { InstallAppButton } from '@/components/pwa/pwa-manager';

export default function PlatformAdminLoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const out = await platformAdminApi<{ accessToken: string; refreshToken: string }>('/auth/login', {
        method: 'POST',
        json: { email, password },
      });
      setPlatformAdminTokens(out.accessToken, out.refreshToken);
      queryClient.clear();
      toast.success('Portal Administrativo Global conectado');
      router.replace('/platform-admin');
    } catch (err) {
      setError(err instanceof TypeError ? 'Não foi possível conectar ao portal. Verifique sua conexão e tente novamente.' : err instanceof Error ? err.message : 'Não foi possível entrar no portal.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mobile-workspace grid min-h-dvh bg-background text-foreground lg:grid-cols-[0.9fr_1.1fr]">
      <aside className="workspace-hero m-4 hidden min-w-0 flex-col justify-between rounded-[2rem] p-10 lg:flex xl:p-12">
        <BrandLogo variant="horizontal" theme="dark" />
        <div className="max-w-md">
          <ShieldCheck aria-hidden="true" className="mb-5 size-12 text-indigo-200" />
          <p className="text-balance text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">Administração da plataforma</p>
        </div>
      </aside>
      <section className="flex min-h-dvh min-w-0 items-center justify-center px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8">
          <form onSubmit={submit} onChange={() => setError('')} className="w-full max-w-md rounded-2xl border bg-card p-4 shadow-sm sm:p-7">
            <div className="mb-5 flex items-center gap-2.5">
              <BrandLogo variant="icon" size="sm" />
              <span className="text-sm font-semibold">Gestão 360</span>
            </div>
            <h1 className="text-balance text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">Portal Administrativo Global</h1>
            <p className="mb-5 mt-2 text-sm text-muted-foreground">Use sua credencial interna para entrar.</p>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="platform-email">E-mail interno</Label>
                <Input id="platform-email" type="email" autoComplete="username" autoCapitalize="none" className="h-12 rounded-xl text-base" required value={email} onChange={(event) => setEmail(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="platform-password">Senha</Label>
                <div className="relative">
                  <Input id="platform-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" className="h-12 rounded-xl pr-12 text-base" required value={password} onChange={(event) => setPassword(event.target.value)} />
                  <Button type="button" size="icon" variant="ghost" aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'} className="absolute right-1 top-1 size-10 rounded-lg text-muted-foreground" onClick={() => setShowPassword(!showPassword)}>
                    {showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
                  </Button>
                </div>
              </div>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button type="submit" className="h-12 w-full justify-between rounded-xl bg-indigo-700 text-white hover:bg-indigo-800" disabled={busy}>
                {busy ? 'Validando...' : 'Entrar'}
                <ArrowRight aria-hidden="true" className="size-4" />
              </Button>
              <InstallAppButton admin className="w-full" />
            </div>
          </form>
      </section>
    </main>
  );
}
