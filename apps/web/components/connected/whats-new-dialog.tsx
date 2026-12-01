'use client';

import { useEffect, useState } from 'react';
import { Network } from 'lucide-react';
import { useAuth } from '@/components/auth/auth-provider';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const RELEASE = '1.0.0';
const STORAGE_KEY = `g360.novidades.${RELEASE}`;

const HIGHLIGHTS: Array<{ title: string; text: string }> = [
  {
    title: 'Visão 360° em todo registro',
    text: 'Indicador, objetivo, OKR, desvio, plano, projeto, processo, documento, reunião e área mostram tudo o que está ligado a eles, respeitando o seu acesso.',
  },
  {
    title: 'Meu Dia completo',
    text: 'Resultados a lançar, desvios, verificação de eficácia, check-in de OKR, combinados da Reunião Mensal, marcos de projeto e revisões de impacto, também no quadro de Tarefas.',
  },
  {
    title: 'Central de Impactos',
    text: 'Quando uma mudança afeta registros de outra pessoa, ela recebe a revisão com prazo e registra o que foi feito.',
  },
  {
    title: 'Painel Executivo com a Visão 360 da área',
    text: 'Estratégia, OKRs, execução, desvios, projetos, processos e documentos da área num só lugar, cada número levando ao módulo.',
  },
  {
    title: 'Busca, Relatórios e alertas',
    text: 'A busca encontra processos, projetos, OKRs e reuniões mensais; Relatórios e Central de Impactos estão no menu; alertas avisam uma vez por situação.',
  },
];

/** Apresenta as novidades da versão uma única vez por navegador (não aparece na demonstração). */
export function WhatsNewDialog() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!user || user.isDemo) return;
    try {
      if (window.localStorage.getItem(STORAGE_KEY)) return;
    } catch {
      return; // sem armazenamento (navegação privada/bloqueada): não insiste a cada tela
    }
    const timer = window.setTimeout(() => setOpen(true), 1200);
    return () => window.clearTimeout(timer);
  }, [user]);

  function dismiss() {
    setOpen(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, new Date().toISOString());
    } catch {
      // armazenamento indisponível: o aviso volta na próxima visita, sem prejuízo
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && dismiss()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <div className="mb-1 flex items-center gap-2 text-primary">
            <Network className="h-5 w-5" aria-hidden="true" />
            <span className="text-xs font-semibold uppercase tracking-wider">Versão {RELEASE}</span>
          </div>
          <DialogTitle>Gestão 360 agora conecta tudo</DialogTitle>
          <DialogDescription>Estratégia, indicadores, melhoria, projetos, processos, documentos e reuniões trabalhando juntos.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-[55vh] space-y-3 overflow-y-auto py-1">
          {HIGHLIGHTS.map((item) => (
            <li key={item.title} className="rounded-lg border border-border/70 bg-muted/30 p-3">
              <p className="text-sm font-semibold">{item.title}</p>
              <p className="mt-1 text-sm text-muted-foreground">{item.text}</p>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button onClick={dismiss}>Começar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
