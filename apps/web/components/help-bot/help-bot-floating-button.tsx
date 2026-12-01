'use client';

import { Bot } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { HelpBotChat } from './help-bot-chat';

const getRouteContext = (path: string) => {
  const p = path || '';
  if (p.startsWith('/tarefas')) {
    return { route: p, module: 'Tarefas', pageTitle: 'Tarefas' };
  }
  if (p.startsWith('/indicators') || p.startsWith('/indicadores')) {
    return { route: p, module: 'Indicadores', pageTitle: 'Gestão de Indicadores e Metas' };
  }
  if (p.startsWith('/documents') || p.startsWith('/documentos')) {
    return { route: p, module: 'Documentos', pageTitle: 'Gestão Documental (GED)' };
  }
  if (p.startsWith('/forms') || p.startsWith('/formularios')) {
    return { route: p, module: 'Formulários', pageTitle: 'Formulários e Checklists' };
  }
  if (p.startsWith('/nonconformities') || p.startsWith('/nc')) {
    return { route: p, module: 'Não Conformidades', pageTitle: 'Gestão de Desvios e NCs' };
  }
  if (p.startsWith('/audits') || p.startsWith('/auditorias')) {
    return { route: p, module: 'Auditorias', pageTitle: 'Auditorias de Qualidade e Compliance' };
  }
  if (p.startsWith('/actions') || p.startsWith('/planos')) {
    return { route: p, module: 'Planos de Ação', pageTitle: 'Acompanhamento de Ações' };
  }
  if (p.startsWith('/risks') || p.startsWith('/riscos')) {
    return { route: p, module: 'Riscos', pageTitle: 'Matriz e Registro de Riscos' };
  }
  if (p.startsWith('/meetings') || p.startsWith('/reunioes')) {
    return { route: p, module: 'Reuniões', pageTitle: 'Atas, Pautas e Decisões' };
  }
  if (p.startsWith('/seguranca-alimentos')) {
    return { route: p, module: 'Segurança de Alimentos', pageTitle: 'Segurança Alimentar' };
  }
  if (p.startsWith('/seguranca-patrimonial')) {
    return { route: p, module: 'Segurança Patrimonial', pageTitle: 'Controles Patrimoniais e Portaria' };
  }
  if (p.startsWith('/comunicacao')) {
    return { route: p, module: 'Comunicação Interna', pageTitle: 'Mensagens, Mural e Chat' };
  }
  return { route: p, module: 'Geral', pageTitle: 'Painel Gestão 360' };
};

export function HelpBotFloatingButton() {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);

  return (
    <div className="pointer-events-none fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 z-30 lg:bottom-5 lg:right-5">
      {isOpen ? (
        <HelpBotChat currentContext={getRouteContext(pathname ?? '')} onMinimize={close} onClose={close} />
      ) : (
        <Button
          size="icon"
          className="pointer-events-auto size-11 rounded-full shadow-lg"
          aria-label="Abrir assistente de ajuda"
          title="Assistente de ajuda"
          onClick={() => setIsOpen(true)}
        >
          <Bot aria-hidden="true" className="size-5" />
        </Button>
      )}
    </div>
  );
}
