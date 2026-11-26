'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { WhatsAppIcon } from '@/components/recruitment/whatsapp-button';
import { WHATSAPP_URL } from '@/lib/public-site';
import { track } from '@/lib/site-analytics';

const STORAGE_KEY = 'g360.landingContactCardClosed';

function trackWhatsAppClick(cta: string) {
  track('whatsapp_click', cta);
  const payload = {
    event: 'whatsapp_contact_click',
    page: window.location.pathname,
    clickedAt: new Date().toISOString(),
    cta,
    device: window.innerWidth < 768 ? 'mobile' : 'desktop',
    referrer: document.referrer || null,
    utm: Object.fromEntries(new URLSearchParams(window.location.search).entries()),
  };
  window.dispatchEvent(new CustomEvent('g360:analytics', { detail: payload }));
  (window as any).dataLayer = (window as any).dataLayer || [];
  (window as any).dataLayer.push(payload);
}

export function WhatsAppButton() {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.sessionStorage.getItem(STORAGE_KEY) === '1');
    } catch {
      // O convite continua disponível quando o armazenamento está bloqueado.
    }
  }, []);

  function collapse() {
    setCollapsed(true);
    try {
      window.sessionStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // Sem armazenamento, a preferência vale até recarregar a página.
    }
  }

  return (
    <div className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-40 max-w-[calc(100vw-2rem)] sm:bottom-[calc(1.25rem+env(safe-area-inset-bottom))] sm:right-5">
      {collapsed ? (
        <a
          href={WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Falar com a equipe do Gestão 360 pelo WhatsApp"
          title="Falar com a equipe do Gestão 360 pelo WhatsApp"
          onClick={() => trackWhatsAppClick('floating_whatsapp_chat')}
          className="grid h-14 w-14 place-items-center rounded-full bg-[#25D366] text-slate-950 shadow-lg shadow-emerald-950/20 ring-1 ring-emerald-950/10 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300"
        >
          <WhatsAppIcon className="h-6 w-6" />
        </a>
      ) : (
        <aside aria-label="Contato comercial" className="w-[min(340px,calc(100vw-2rem))] rounded-xl border border-emerald-200 bg-white p-4 text-sm text-slate-700 shadow-xl shadow-slate-950/15">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-800" aria-hidden="true">
              <WhatsAppIcon className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-5 text-slate-950">Quer conhecer o Gestão 360?</p>
              <p className="mt-1 leading-relaxed">
                Descubra como a plataforma pode ajudar sua empresa. Fale com a gente para tirar dúvidas e receber uma proposta.
              </p>
            </div>
            <button
              type="button"
              onClick={collapse}
              className="-mr-1 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              aria-label="Minimizar convite de contato"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <a
            href={WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackWhatsAppClick('landing_floating_card')}
            className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#25D366] px-3 py-2 font-semibold text-slate-950 transition-colors hover:bg-[#20bd5a] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300"
          >
            <WhatsAppIcon className="h-4 w-4" />
            Conversar no WhatsApp
          </a>
        </aside>
      )}
    </div>
  );
}
