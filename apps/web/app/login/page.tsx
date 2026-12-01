'use client';

import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth/auth-provider';
import { BrandLogo } from '@/components/brand/brand-logo';
import { InstallAppButton } from '@/components/pwa/pwa-manager';
import { fetchTenantBranding, type TenantBranding } from '@/lib/tenant';
import { ApiError } from '@/lib/api';

// Login aceita e-mail, CPF (11 dígitos, com ou sem máscara) ou matrícula — o
// backend resolve o identificador (auth.service.ts). Não usar z.string().email()
// nem <input type="email">: ambos bloqueiam CPF antes de chegar no servidor.
const schema = z.object({
  email: z.string().trim().min(1, 'Informe seu e-mail, CPF ou matrícula.')
    .min(3, 'O identificador precisa ter pelo menos 3 caracteres.')
    .max(255, 'O identificador pode ter até 255 caracteres.'),
  password: z.string().min(1, 'Informe sua senha.'),
});

type Form = z.infer<typeof schema>;

export default function LoginPage() {
  const { login } = useAuth();
  const rawVersion = process.env.NEXT_PUBLIC_APP_VERSION ?? '1.0.0+dev';
  const [semver, commitHash] = rawVersion.split('+');
  const displayVersion = `v${semver}`;
  const versionTooltip = commitHash ? `Versão completa: ${semver}+${commitHash}` : `Versão: ${semver}`;
  const [busy, setBusy] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [tenant, setTenant] = useState<TenantBranding | null>(null);
  // Sem credenciais pré-preenchidas: a demonstração não tem mais acesso aberto,
  // é liberada por solicitação em /demonstracao.
  const form = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  useEffect(() => {
    // Branding por tenant: resolve a empresa pelo host (subdomínio/domínio próprio).
    fetchTenantBranding().then(setTenant).catch(() => setTenant(null));
  }, []);

  const onSubmit = async (data: Form) => {
    setBusy(true);
    setLoginError('');
    try {
      await login(data.email, data.password);
      toast.success('Bem-vindo de volta!');
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setLoginError('Acesso recusado. Confira os dados de entrada e o endereço da sua empresa.');
      } else if (err instanceof ApiError && err.status === 429) {
        setLoginError('Muitas tentativas de acesso. Aguarde alguns minutos antes de tentar novamente.');
      } else if (err instanceof ApiError && err.status >= 500) {
        setLoginError('O serviço de acesso está temporariamente indisponível. Tente novamente em instantes.');
      } else {
        setLoginError('Não foi possível conectar ao portal. Verifique sua conexão e tente novamente.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mobile-workspace grid min-h-dvh bg-background text-foreground lg:grid-cols-[minmax(0,0.91fr)_minmax(0,1.09fr)]">
      <aside className="workspace-hero relative m-4 hidden min-h-[36rem] flex-col justify-between overflow-hidden rounded-[2rem] p-9 lg:flex xl:p-12">
        <BrandLogo variant="horizontal" theme="dark" size="sm" className="relative z-10" />
        <div aria-hidden="true" className="login-orbit relative isolate mx-auto grid aspect-square w-[min(65%,19rem)] place-items-center">
          <span />
          <span />
          <span />
          <BrandLogo variant="icon" theme="dark" className="relative size-28 drop-shadow-[0_20px_38px_#090c2580] xl:size-36" />
        </div>
        <p className="relative z-10 max-w-[14ch] text-balance text-4xl font-semibold leading-[1.07] tracking-[-0.055em] xl:text-5xl">
          Estratégia, indicadores e execução conectados.
        </p>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col px-5 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:px-8 xl:px-12">
        <div className="flex flex-1 items-center justify-center py-9 sm:py-12">
          <section aria-labelledby="login-heading" className="w-full max-w-[27rem]">
            <div className="mb-7 flex min-w-0 items-center gap-3">
              {tenant?.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={tenant.logoUrl} alt="" className="size-11 shrink-0 rounded-xl border bg-white object-contain p-1.5" />
              ) : <BrandLogo variant="icon" size="sm" className="size-10 shrink-0" />}
              <span className="truncate text-sm font-semibold">{tenant?.name ?? 'Gestão 360'}</span>
            </div>
            <h1 id="login-heading" className="text-3xl font-semibold leading-tight tracking-[-0.04em] sm:text-4xl">Entrar na plataforma</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Use as credenciais cadastradas pela sua empresa.</p>

            <div className="mt-7">
                <form onSubmit={form.handleSubmit(onSubmit)} onChange={() => setLoginError('')} className="space-y-5">
                  <div className="space-y-2">
                    <Label htmlFor="email" className="text-sm font-medium">E-mail, CPF ou matrícula</Label>
                    <Input
                      id="email"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      aria-invalid={!!form.formState.errors.email}
                      aria-describedby={form.formState.errors.email ? 'email-error' : undefined}
                      {...form.register('email')}
                      className="h-12 rounded-xl bg-card text-base sm:text-sm"
                      placeholder="nome@empresa.com"
                    />
                    {form.formState.errors.email && (
                      <p id="email-error" className="mt-1 text-xs text-red-700 dark:text-red-300">{form.formState.errors.email.message}</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="password" className="text-sm font-medium">Senha</Label>
                    <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      aria-invalid={!!form.formState.errors.password}
                      aria-describedby={form.formState.errors.password ? 'password-error' : undefined}
                      {...form.register('password')}
                      className="h-12 rounded-xl bg-card pr-12 text-base sm:text-sm"
                    />
                    <Button type="button" variant="ghost" size="icon" className="absolute right-1.5 top-1.5 rounded-lg text-muted-foreground" aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </Button>
                    </div>
                    {form.formState.errors.password && (
                      <p id="password-error" className="mt-1 text-xs text-red-700 dark:text-red-300">{form.formState.errors.password.message}</p>
                    )}
                  </div>
                  {loginError && <p role="alert" className="rounded-xl border border-red-500/25 bg-red-500/8 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">{loginError}</p>}
                  <Button
                    type="submit"
                    disabled={busy}
                    className="h-12 w-full justify-between rounded-xl bg-indigo-700 px-4 font-semibold text-white hover:bg-indigo-800"
                  >
                    {busy ? 'Entrando...' : 'Entrar no sistema'}
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </Button>
                </form>
            </div>
            <p className="mt-5 text-sm text-muted-foreground">
              Dúvidas sobre o acesso? <a href="/suporte#formulario" className="font-medium text-indigo-700 underline-offset-4 hover:underline dark:text-indigo-300">Fale com o suporte</a>.
            </p>
            <InstallAppButton className="mt-4" />
          </section>
        </div>

        <footer className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3 border-t py-4 text-xs text-muted-foreground md:justify-between">
          <div className="flex items-center gap-1.5">
            {tenant?.logoUrl ? (
              <div className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={tenant.logoUrl} alt="" className="h-8 w-8 rounded-lg bg-white/90 object-contain p-1" />
                <span className="text-xs font-semibold text-foreground">{tenant.name}</span>
              </div>
            ) : (
              <span className="flex items-center gap-1.5 font-semibold text-foreground"><BrandLogo variant="icon" size="sm" className="size-6" /> Gestão 360</span>
            )}
          </div>
          <div className="cursor-help select-none" title={versionTooltip} aria-label="Versão da aplicação">
            Versão {displayVersion}
          </div>
          <nav aria-label="Documentos legais" className="flex flex-wrap justify-center gap-x-3 gap-y-1 [&_a]:underline-offset-4 [&_a:hover]:text-foreground [&_a:hover]:underline">
            <a href="/termos-de-uso">Termos</a>
            <a href="/politica-de-privacidade">Privacidade</a>
            <a href="/lgpd">LGPD</a>
          </nav>
        </footer>
      </div>
    </main>
  );
}
