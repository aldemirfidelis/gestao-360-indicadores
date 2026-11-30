'use client';

import { useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import { WhatsAppIcon } from '@/components/recruitment/whatsapp-button';
import { CONTACT_PATH, WHATSAPP_NUMBER, WHATSAPP_URL } from '@/lib/public-site';
import { formatWhatsappNumber } from '@/lib/whatsapp';
import { track } from '@/lib/site-analytics';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'g360.demoContactCardClosed';

/** No mobile, fica acima da navegação inferior (h-14 + área segura). */
const POSITION = 'fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 lg:bottom-5 lg:right-5';

function readCollapsed() {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function trackWhatsAppClick(cta: string) {
  track('whatsapp_click', cta);
  const payload = { event: 'whatsapp_contact_click', page: window.location.pathname, clickedAt: new Date().toISOString(), cta };
  (window as any).dataLayer = (window as any).dataLayer || [];
  (window as any).dataLayer.push(payload);
}

/**
 * "Contato comercial" na barra superior da demonstração, ao lado de Sair.
 * Abre a página de contato em outra aba para o visitante não perder a demo.
 * O texto some onde a barra fica apertada (celular e menu lateral aberto em
 * telas médias); o ícone continua.
 */
export function DemoContactButton() {
  return (
    <a
      href={CONTACT_PATH}
      target="_blank"
      rel="noopener"
      aria-label="Contato comercial (abre em nova aba)"
      title="Fale com a equipe comercial do Gestão 360"
      className="inline-flex h-8 shrink-0 items-center gap-2 rounded-md bg-blue-600 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500 hover:animate-none focus-visible:animate-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 motion-safe:animate-contact-blink"
    >
      <MessageCircle className="h-4 w-4" aria-hidden />
      <span className="hidden md:inline lg:hidden xl:inline">Contato comercial</span>
    </a>
  );
}

/**
 * Convite de contato exibido só na Empresa Demonstração: quem gostou do que
 * viu fala com a equipe pelo WhatsApp. Fechar o card o reduz a um botão
 * redondo, que continua levando ao WhatsApp até o fim da sessão do navegador.
 */
export function DemoContactCard() {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const phone = formatWhatsappNumber(WHATSAPP_NUMBER);

  function collapse() {
    setCollapsed(true);
    try {
      window.sessionStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // Sem armazenamento (aba privada, bloqueio): o card só volta ao recarregar.
    }
  }

  if (collapsed) {
    return (
      <a
        href={WHATSAPP_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackWhatsAppClick('demo_whatsapp_bubble')}
        aria-label="Falar com a equipe do Gestão 360 pelo WhatsApp"
        title="Falar com a equipe do Gestão 360 pelo WhatsApp"
        className={cn(
          POSITION,
          'grid h-12 w-12 place-items-center rounded-full bg-[#25D366] text-white shadow-lg shadow-emerald-950/20 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#25D366]/40',
        )}
      >
        <WhatsAppIcon className="h-6 w-6" />
      </a>
    );
  }

  return (
    <aside
      aria-label="Contato comercial"
      className={cn(POSITION, 'w-[min(340px,calc(100vw-2rem))] border border-border/70 bg-card p-4 text-sm shadow-xl shadow-slate-950/15')}
    >
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#25D366]/15 text-[#128C7E]" aria-hidden>
          <WhatsAppIcon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-foreground">Gostou do Gestão 360?</p>
          <p className="mt-1 leading-relaxed text-muted-foreground">
            Entre em contato pelo WhatsApp para receber uma proposta ou montar a solução ideal para a sua empresa.
          </p>
        </div>
        <button
          type="button"
          onClick={collapse}
          aria-label="Minimizar convite de contato"
          className="-mr-1 -mt-1 grid h-7 w-7 shrink-0 place-items-center text-muted-foreground transition-colors hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <a
        href={WHATSAPP_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackWhatsAppClick('demo_floating_card')}
        className="mt-3 flex w-full items-center justify-center gap-2 bg-[#25D366] px-3 py-2 font-semibold text-slate-950 transition-colors hover:bg-[#20bd5a] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#25D366]/40"
      >
        <WhatsAppIcon className="h-4 w-4" />
        WhatsApp {phone}
      </a>
    </aside>
  );
}
