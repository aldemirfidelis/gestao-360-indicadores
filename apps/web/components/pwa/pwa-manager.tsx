'use client';

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Download, Share, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function appManifest(path: string) {
  if (path === '/platform-admin' || path.startsWith('/platform-admin/')) return '/icons/manifest-admin.webmanifest';
  if (path === '/totem') return '/icons/manifest-totem.json';
  return '/icons/manifest.json';
}

function currentManifest() {
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  return link && new URL(link.href).pathname;
}

function installedDisplayMode() {
  return window.matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: fullscreen)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

const InstallContext = createContext<{ event: InstallEvent | null; installed: boolean; clearPrompt: () => void }>({
  event: null, installed: true, clearPrompt: () => undefined,
});

export function PwaProvider({ children }: { children: ReactNode }) {
  const path = usePathname() ?? '/';
  const [pending, setPending] = useState<{ manifest: string; event: InstallEvent } | null>(null);
  const [installed, setInstalled] = useState(true);

  useEffect(() => {
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => undefined);
    const mode = window.matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: fullscreen)');
    const refresh = () => setInstalled(installedDisplayMode());
    const onPrompt = (event: Event) => {
      const manifest = currentManifest();
      if (!manifest) return;
      event.preventDefault();
      setPending({ manifest, event: event as InstallEvent });
    };
    const onInstalled = () => setPending(null);
    refresh();
    mode.addEventListener('change', refresh);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      mode.removeEventListener('change', refresh);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  return (
    <InstallContext.Provider value={{
      event: pending?.manifest === appManifest(path) ? pending.event : null,
      installed,
      clearPrompt: () => setPending(null),
    }}>
      {children}
    </InstallContext.Provider>
  );
}

export function InstallAppButton({ className, admin = false }: { className?: string; admin?: boolean }) {
  const { event, installed, clearPrompt } = useContext(InstallContext);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (installed) return null;
  const appName = admin ? 'G360 Admin' : 'Gestão 360';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

  async function install() {
    if (!event) {
      setOpen(true);
      return;
    }
    setBusy(true);
    clearPrompt();
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === 'accepted') toast.success(`${appName} instalado.`);
    } catch {
      setOpen(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button ref={trigger} variant="outline" size="sm" type="button" className={cn('min-h-10 gap-2', className)} disabled={busy} onClick={() => void install()}>
        <Download aria-hidden="true" className="size-4" /> Instalar aplicativo
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm" data-pwa-install-guide="" onCloseAutoFocus={(event) => { event.preventDefault(); trigger.current?.focus(); }}>
          <DialogHeader>
            <DialogTitle>Instalar {appName}</DialogTitle>
            <DialogDescription>Acesse pela tela inicial do dispositivo.</DialogDescription>
          </DialogHeader>
          {ios ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              <li>Abra esta página no Safari.</li>
              <li>Toque em Compartilhar <Share aria-hidden="true" className="inline size-4" /> e em <strong>Adicionar à Tela de Início</strong>.</li>
              <li>Ative <strong>Abrir como App da Web</strong>, se a opção aparecer, e toque em Adicionar.</li>
            </ol>
          ) : (
            <p className="text-sm">No menu do navegador, procure <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>. Se você já instalou o app, abra pelo ícone do dispositivo.</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function subscribeConnectivity(notify: () => void) {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

export function ConnectivityNotice() {
  const online = useSyncExternalStore(subscribeConnectivity, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="status" className="flex shrink-0 items-center gap-2 border-b border-amber-500/25 bg-amber-500/10 px-4 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
      <WifiOff aria-hidden="true" className="size-4 shrink-0" /> Sem conexão. Reconecte para atualizar os dados.
    </div>
  );
}
