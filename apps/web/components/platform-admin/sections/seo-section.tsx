'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Globe2, Save, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { useAdmin } from '../admin-context';
import { apiErrorMessage } from '../admin-format';
import type { SeoPresencePayload } from '../admin-types';
import { ErrorBlock, FieldBlock, LoadingBlock, PageIntro, Panel, Pill } from '../admin-ui';

const TEXT_FIELDS: Array<{ key: string; label: string; hint?: string; placeholder?: string }> = [
  { key: 'defaultTitle', label: 'Título padrão', hint: 'Aparece na aba do navegador e no Google. Até ~60 caracteres.' },
  { key: 'productName', label: 'Nome do produto' },
  { key: 'primaryDomain', label: 'Domínio principal', placeholder: 'https://gestao360.org' },
  { key: 'defaultSocialImage', label: 'Imagem de compartilhamento', hint: 'Endereço da imagem usada ao compartilhar links.' },
  { key: 'gaMeasurementId', label: 'Google Analytics 4', placeholder: 'G-XXXXXXX' },
  { key: 'gtmId', label: 'Google Tag Manager', placeholder: 'GTM-XXXXXX' },
  { key: 'googleVerification', label: 'Verificação do Search Console' },
  { key: 'bingVerification', label: 'Verificação do Bing Webmaster' },
  { key: 'whatsappNumber', label: 'WhatsApp comercial', hint: 'Só números, com DDI e DDD. Ex.: 5564999999999' },
  { key: 'indexNowKey', label: 'Chave IndexNow' },
];

const FILE_LABEL: Record<string, string> = { sitemap: 'Mapa do site (sitemap.xml)', robots: 'Regras para robôs (robots.txt)', llms: 'Guia para IAs (llms.txt)', indexNowKey: 'Chave IndexNow' };

export function SeoSection() {
  const qc = useQueryClient();
  const { can } = useAdmin();
  const seo = useQuery({ queryKey: ['platform-admin', 'seo-presence'], queryFn: () => platformAdminApi<SeoPresencePayload>('/seo-presence') });
  const [form, setForm] = useState<Record<string, string>>({});
  const canEdit = can('platform.portal.manage');

  useEffect(() => {
    if (seo.data?.settings) setForm(seo.data.settings);
  }, [seo.data?.settings]);

  const dirty = useMemo(() => Boolean(seo.data) && Object.entries(form).some(([key, value]) => (seo.data?.settings[key] ?? '') !== value), [form, seo.data]);
  const save = useMutation({
    mutationFn: () => platformAdminApi<SeoPresencePayload>('/seo-presence', { method: 'PATCH', json: form }),
    onSuccess: () => {
      toast.success('SEO e presença digital atualizados.');
      void qc.invalidateQueries({ queryKey: ['platform-admin', 'seo-presence'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível salvar.')),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (canEdit && dirty && !save.isPending) save.mutate();
  }

  const set = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));

  return (
    <div className="space-y-5">
      <PageIntro section="seoPresence" />
      {seo.isLoading && <LoadingBlock rows={6} />}
      {seo.isError && <ErrorBlock message={apiErrorMessage(seo.error)} onRetry={() => void seo.refetch()} />}
      {seo.data && (
        <>
          <Panel title="Identidade nos buscadores" icon={Globe2}>
            <form id="seo-form" onSubmit={submit} className="space-y-4">
              <fieldset disabled={!canEdit} className="grid gap-4 lg:grid-cols-2">
                {TEXT_FIELDS.map((field) => (
                  <FieldBlock key={field.key} id={`seo-${field.key}`} label={field.label} hint={field.hint}>
                    <Input id={`seo-${field.key}`} value={form[field.key] ?? ''} placeholder={field.placeholder} onChange={(event) => set(field.key, event.target.value)} />
                  </FieldBlock>
                ))}
                <FieldBlock id="seo-description" label="Descrição padrão" hint={`${(form.defaultDescription ?? '').length} caracteres · o Google mostra cerca de 155.`} className="lg:col-span-2">
                  <Textarea id="seo-description" rows={3} value={form.defaultDescription ?? ''} onChange={(event) => set('defaultDescription', event.target.value)} />
                </FieldBlock>
                <FieldBlock id="seo-whatsapp-message" label="Mensagem inicial do WhatsApp" className="lg:col-span-2">
                  <Textarea id="seo-whatsapp-message" rows={2} value={form.whatsappMessage ?? ''} onChange={(event) => set('whatsappMessage', event.target.value)} />
                </FieldBlock>
                <FieldBlock id="seo-indexnow" label="IndexNow (aviso imediato aos buscadores)">
                  <NativeSelect id="seo-indexnow" value={form.indexNowEnabled ?? 'false'} onChange={(event) => set('indexNowEnabled', event.target.value)}>
                    <option value="false">Desligado</option>
                    <option value="true">Ligado</option>
                  </NativeSelect>
                </FieldBlock>
                <FieldBlock id="seo-floating" label="Botão flutuante do WhatsApp no site">
                  <NativeSelect id="seo-floating" value={form.floatingWhatsappEnabled ?? 'true'} onChange={(event) => set('floatingWhatsappEnabled', event.target.value)}>
                    <option value="true">Ligado</option>
                    <option value="false">Desligado</option>
                  </NativeSelect>
                </FieldBlock>
              </fieldset>
              {canEdit ? (
                <div className="flex flex-wrap items-center gap-3 border-t pt-4">
                  <Button type="submit" className="gap-2" disabled={!dirty || save.isPending}><Save aria-hidden="true" className="size-4" />{save.isPending ? 'Salvando…' : 'Salvar alterações'}</Button>
                  {dirty && <span className="text-xs text-muted-foreground">Há alterações não salvas.</span>}
                </div>
              ) : <p className="text-xs text-muted-foreground">Somente leitura: alterar requer a permissão da Central do Portal.</p>}
            </form>
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Arquivos publicados">
              <ul className="space-y-2">
                {Object.entries(seo.data.generatedFiles).map(([key, href]) => (
                  <li key={key}>
                    <a href={href} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm hover:bg-muted/40">
                      <span className="min-w-0">
                        <span className="block font-medium">{FILE_LABEL[key] ?? key}</span>
                        <span className="block truncate text-xs text-muted-foreground">{href}</span>
                      </span>
                      <ExternalLink aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                      <span className="sr-only">(abre em nova aba)</span>
                    </a>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title="Rastreadores de IA" icon={ShieldCheck}>
              <ul className="space-y-3 text-sm">
                <li><span className="font-medium">Busca da OpenAI (OAI-SearchBot):</span> <span className="text-muted-foreground">liberada nas páginas públicas.</span></li>
                <li><span className="font-medium">Treinamento de modelos (GPTBot):</span> <span className="text-muted-foreground">bloqueado por padrão.</span></li>
                <li className="text-xs text-muted-foreground">Regras de robôs não substituem login: áreas protegidas continuam exigindo acesso.</li>
              </ul>
            </Panel>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Páginas públicas indexáveis">
              <ul className="flex flex-wrap gap-1.5">{seo.data.publicUrls.map((url) => <li key={url}><Pill tone="green">{url}</Pill></li>)}</ul>
            </Panel>
            <Panel title="Áreas fora dos buscadores">
              <ul className="flex flex-wrap gap-1.5">{seo.data.protectedPrefixes.map((url) => <li key={url}><Pill tone="gray">{url}</Pill></li>)}</ul>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
