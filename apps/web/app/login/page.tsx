'use client';

import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth/auth-provider';
import { BrandLogo } from '@/components/brand/brand-logo';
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
  const rawVersion = process.env.NEXT_PUBLIC_APP_VERSION ?? '0.1.0+dev';
  const [semver, commitHash] = rawVersion.split('+');
  const displayVersion = `v${semver}`;
  const versionTooltip = commitHash ? `Versão completa: ${semver}+${commitHash}` : `Versão: ${semver}`;
  const [busy, setBusy] = useState(false);
  const [loginError, setLoginError] = useState('');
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
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_0.9fr] bg-[#030712] overflow-hidden">
      {/* Painel Esquerdo: Marketing Pitch & Visual Premium */}
      <div className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-center lg:p-16 border-r border-slate-900">
        {/* Glowing gradients & Mesh effect */}
        <div className="absolute inset-0 bg-[#060b18]" />
        <div className="absolute top-[-20%] left-[-20%] w-[70%] h-[70%] rounded-full bg-[radial-gradient(circle,rgba(6,182,212,0.15)_0%,transparent_70%)] filter blur-[100px] animate-pulse duration-5000" />
        <div className="absolute bottom-[-20%] right-[-20%] w-[70%] h-[70%] rounded-full bg-[radial-gradient(circle,rgba(124,58,237,0.1)_0%,transparent_70%)] filter blur-[100px] animate-pulse duration-7000" />
        <div 
          className="absolute inset-0 opacity-[0.03]" 
          style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.15) 1px, transparent 1px)', backgroundSize: '24px 24px' }} 
        />

        {/* Center Pitch Content & Floating Premium Card */}
        <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-col items-center justify-center gap-10 text-center">
          {/* Logo do Gestão 360 Expandido Animado (Variante Ícone Gigante) */}
          <div className="relative flex justify-center">
            <BrandLogo
              variant="icon"
              theme="dark"
              animated={true}
              className="h-44 w-44 drop-shadow-[0_0_35px_rgba(6,182,212,0.15)] transition-all duration-300 hover:scale-[1.03]"
            />
          </div>

          <div className="max-w-2xl space-y-6">
            <h1 className="text-4xl xl:text-5xl font-extrabold leading-[1.1] text-white tracking-tight">
              Conecte estratégia, indicadores e execução.
            </h1>
          </div>
        </div>
      </div>

      {/* Painel Direito: Form de Login */}
      <div className="relative flex min-h-screen flex-col px-6 py-6 sm:px-12 md:px-16">
        {/* Soft mobile background glow */}
        <div className="absolute top-[-10%] right-[-10%] w-[300px] h-[300px] rounded-full bg-[radial-gradient(circle,rgba(6,182,212,0.08)_0%,transparent_70%)] filter blur-[50px] lg:hidden" />
        <div className="relative z-10 flex flex-1 items-center justify-center py-8">
          <div className="w-full max-w-md space-y-8">
            {/* Mobile logo header */}
            <div className="flex flex-col items-center text-center lg:hidden gap-2 mb-8">
              {tenant?.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={tenant.logoUrl} alt={tenant.name} className="h-12 w-12 rounded-xl bg-white object-contain p-1 shadow-md" />
              ) : (
                <BrandLogo variant="icon" size="lg" animated={true} />
              )}
              <h2 className="mt-4 text-2xl font-bold text-white">
                {tenant?.name ?? 'Gestão 360'}
              </h2>
              <p className="text-sm text-slate-400 mt-1">Portal de acesso corporativo</p>
            </div>

            <Card className="border-slate-800/80 bg-slate-900/40 backdrop-blur-xl shadow-2xl rounded-2xl overflow-hidden p-6 sm:p-8">
              <CardHeader className="space-y-2 p-0 pb-6 border-b border-slate-800/60">
                <CardTitle className="text-2xl font-bold text-white tracking-tight">Entrar na plataforma</CardTitle>
                <CardDescription className="text-slate-400 text-sm">
                  Insira seu e-mail, CPF ou matrícula e a senha cadastrados para acessar o portal.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0 pt-6">
                <form onSubmit={form.handleSubmit(onSubmit)} onChange={() => setLoginError('')} className="space-y-5">
                  <div className="space-y-2">
                    <Label htmlFor="email" className="text-slate-300 text-xs font-semibold uppercase tracking-wider">E-mail, CPF ou matrícula</Label>
                    <Input
                      id="email"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      aria-invalid={!!form.formState.errors.email}
                      aria-describedby={form.formState.errors.email ? 'email-error' : undefined}
                      {...form.register('email')}
                      className="h-11 bg-slate-950/60 border-slate-800 text-white placeholder:text-slate-600 focus-visible:ring-cyan-500/20 focus-visible:border-cyan-500 rounded-xl"
                      placeholder="nome@empresa.com ou CPF"
                    />
                    {form.formState.errors.email && (
                      <p id="email-error" className="text-xs text-red-400 mt-1">{form.formState.errors.email.message}</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="password" className="text-slate-300 text-xs font-semibold uppercase tracking-wider">Senha</Label>
                    </div>
                    <Input
                      id="password"
                      type="password"
                      autoComplete="current-password"
                      aria-invalid={!!form.formState.errors.password}
                      aria-describedby={form.formState.errors.password ? 'password-error' : undefined}
                      {...form.register('password')}
                      className="h-11 bg-slate-950/60 border-slate-800 text-white placeholder:text-slate-600 focus-visible:ring-cyan-500/20 focus-visible:border-cyan-500 rounded-xl"
                      placeholder="••••••••"
                    />
                    {form.formState.errors.password && (
                      <p id="password-error" className="text-xs text-red-400 mt-1">{form.formState.errors.password.message}</p>
                    )}
                  </div>
                  {loginError && <p role="alert" className="text-sm text-red-400">{loginError}</p>}
                  <Button
                    type="submit"
                    disabled={busy}
                    className="w-full h-11 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-bold tracking-wide rounded-xl shadow-[0_4px_20px_rgba(6,182,212,0.2)] transition-all duration-200 disabled:opacity-50"
                  >
                    {busy ? 'Entrando...' : 'Entrar no sistema'}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <div className="space-y-2 text-center text-xs text-slate-500">
              <p>
                Dúvidas sobre o acesso? <a href="/suporte#formulario" className="text-cyan-400 hover:underline">Fale com o suporte</a>.
              </p>
            </div>
          </div>
        </div>

        <footer className="relative z-10 grid w-full items-center gap-4 border-t border-slate-800/70 pt-5 text-center sm:grid-cols-3 sm:text-left">
          <div className="flex justify-center sm:justify-start">
            {tenant?.logoUrl ? (
              <div className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={tenant.logoUrl} alt="" className="h-8 w-8 rounded-lg bg-white/90 object-contain p-1" />
                <span className="text-xs font-semibold text-slate-200">{tenant.name}</span>
              </div>
            ) : (
              <BrandLogo variant="horizontal" theme="dark" size="sm" animated={true} />
            )}
          </div>
          <div className="text-xs text-slate-500 sm:text-center select-none cursor-help hover:text-slate-300 transition-colors" title={versionTooltip} aria-label="Versão da aplicação">
            Versão {displayVersion}
          </div>
          <nav aria-label="Documentos legais" className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs sm:justify-end">
            <a href="/termos-de-uso" className="text-slate-400 hover:text-cyan-300">Termos</a>
            <a href="/politica-de-privacidade" className="text-slate-400 hover:text-cyan-300">Privacidade</a>
            <a href="/lgpd" className="text-slate-400 hover:text-cyan-300">LGPD</a>
          </nav>
        </footer>
      </div>
    </main>
  );
}
