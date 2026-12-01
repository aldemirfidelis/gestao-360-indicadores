# Revisão geral do Gestão 360 · versão 1.0.0

## Conexão 360

- A Visão 360 reúne vínculos automáticos e manuais, situação, responsável e
  caminho na estrutura. Ela parte de registros de indicadores, estratégia,
  OKRs, desvios, tratativas, planos, projetos, processos, documentos, reuniões e
  áreas.
- A Central de Impactos recebe as pendências geradas por análises de mudança.
  Responsáveis recebem avisos e encontram suas pendências no Meu Dia. A
  resolução registra autor, data e observação. Requisições concorrentes
  preservam o primeiro registro de resolução.
- Relatórios e Central de Impactos têm acessos diretos no menu principal. Meu
  Dia, a visão de equipe, a busca global e o painel da área apresentam
  informações das funções conectadas.
- A migration `20261130120000_connected_360` associa desvios, tratativas e planos
  existentes da mesma empresa, recalcula situações e converte pendências
  legadas concluídas para o histórico. Atribuições e novas referências são
  validadas na empresa do usuário.
- O painel preserva os limites de acesso por módulo, área e documento. A
  simulação em cascata, a exportação e a gravação da análise respeitam o
  escopo de quem consulta ou registra. Vínculos manuais exigem acesso aos dois
  registros.
- O aviso de novidades pode ser dispensado e fica registrado no navegador. O
  módulo Prêmio segue o mesmo mecanismo de suspensão dos demais módulos fora
  do escopo ativo.

## Atualização técnica

| Dependência | Versão aplicada | Ajuste de compatibilidade |
| --- | --- | --- |
| NestJS e Express | NestJS 11.2.10 e Express 5.3.0 | Parser de consultas, tipos de parâmetros, autenticação e middleware WebDAV |
| Prisma ORM | 6.19.3 | Cliente, omissão de hashes e persistência de arquivos no PostgreSQL |
| Zod | 4.6.7 | Formulários e contratos, identificadores legados e edição parcial de usuários |
| Tailwind CSS | 4.3.5 | PostCSS, tema, utilitários, animações, cursor dos botões e seleção de fontes no build de produção |
| React Flow | 12.12.1 | Nós, conexões, medições e exportação do mapa estratégico |
| ESLint | 9.39.5 | Configuração plana na API e na web, com lint sem alterações automáticas |

Referências de migração. [NestJS](https://docs.nestjs.com/migration-guide) ·
[Prisma](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v6) ·
[Zod](https://zod.dev/v4/changelog) ·
[Tailwind CSS](https://tailwindcss.com/docs/upgrade-guide) ·
[React Flow](https://reactflow.dev/learn/troubleshooting/migrate-to-v12)

## Validação local

- Vitest aprovou 1.056 testes na API, 134 na web e 57 no pacote compartilhado.
  O ESLint terminou sem erros. O lockfile passou na conferência congelada.
- O build web no Windows gerou 100 páginas estáticas e as rotas dinâmicas
  do portal. A checagem de tipos completa da web também passou.
- Playwright aprovou 24 cenários no Chromium sobre o build final com API
  simulada. Foram verificados login, navegação por teclado, telas em 1.440 e
  390 px, persistência do aviso de novidades, resolução e histórico de
  impactos e zoom do mapa estratégico.
- PostgreSQL 17.10 descartável com as 160 migrations aplicadas desde uma base
  vazia. O ensaio com dados sintéticos aprovou 62 verificações, incluindo
  reexecução do preenchimento de vínculos legados, isolamento entre empresas,
  alertas sem duplicidade e a sequência desvio → tratativa → plano de ação.
- A API compilada iniciou no Windows e respondeu por HTTP às verificações
  de saúde, autenticação, revogação de sessão, Visão 360, simulação,
  exportação XLSX e WebDAV. O banco preservou o conteúdo binário do GED e
  gravou uma única resolução quando duas solicitações concorreram.
- Auditoria do registro npm para a árvore de produção com 0 alertas críticos,
  0 altos, 7 moderados e 10 baixos. As versões transitivas de `effect`,
  `fast-uri` e `deepmerge-ts` ficaram fixadas no lockfile.

Os logs locais dos testes e builds estão em `test-results/g360-v1`.

## Publicação

Publicada em 30/11/2026 às 21:27 (São Paulo) como `1.0.0+8ff3e1ae`, após
backup protegido, teste das imagens Linux isoladas e simulação somente
leitura da migration em produção. A simulação levou a restringir o recálculo
de situação às tratativas presas antes da fase de ações, e assim nenhum dado
de negócio mudou. Conferência após a troca: 21/21 verificações públicas,
inclusive pela sessão da demonstração. Registro completo na
[memória operacional](CODEX_MEMORIA_OPERACIONAL.md).
