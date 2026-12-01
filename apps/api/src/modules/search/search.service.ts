import { Inject, Injectable, Optional } from '@nestjs/common';
import { entity360Href, extractSnippet, isProductModuleActive, orgNodeTypeLabel, status360 } from '@g360/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { AuthPayload } from '../auth/auth.types';
import type { DocumentAccessService } from '../documents/document-access.service';
import type { DocumentContentService } from '../documents/document-content.service';

const MEETING_KIND_LABELS: Record<string, string> = {
  INDICATORS: 'Reunião de indicadores',
  BOARD: 'Reunião de diretoria',
  SECTOR: 'Reunião da área',
  PROJECT: 'Reunião de projeto',
  DEVIATION: 'Reunião de desvio',
};

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    // GED ativo: busca de texto completo nos documentos (área + confidencialidade).
    @Optional() @Inject('parked.documents.content') private readonly documentContent?: DocumentContentService,
    @Optional() @Inject('parked.documents.access') private readonly documentAccess?: DocumentAccessService,
  ) {}

  private async searchDocuments(me: AuthPayload, term: string, limit: number) {
    if (!this.documentContent || !this.documentAccess) return [];
    if (!(await this.documentAccess.has(me, 'doc:view'))) return [];
    const candidates = await this.documentContent.ftsCandidates(me.companyId, term, 80);
    if (!candidates.length) return [];
    const rank = new Map(candidates.map((candidate) => [candidate.id, candidate.rank]));
    const visibility = await this.documentAccess.visibilityWhere(me);
    const docs = await this.prisma.document.findMany({
      where: { id: { in: [...rank.keys()] }, companyId: me.companyId, deletedAt: null, AND: [visibility] },
      select: { id: true, code: true, number: true, title: true, status: true, description: true, bodyText: true },
    });
    return docs
      .sort((a, b) => (rank.get(b.id) ?? 0) - (rank.get(a.id) ?? 0))
      .slice(0, limit)
      .map((doc) => ({
        id: doc.id,
        type: 'document',
        label: `${doc.code ?? `#${doc.number}`} · ${doc.title}`,
        description: extractSnippet(doc.bodyText ?? doc.description, term, 60) ?? doc.description ?? 'Documento',
        href: `/documents/${doc.id}`,
        status: doc.status,
      }));
  }

  /** Permissões efetivas (perfil + concessões), com o curinga `<módulo>:manage`. */
  private async canView(me: AuthPayload): Promise<(prefix: string) => boolean> {
    if (me.role === 'SUPER_ADMIN') return () => true;
    const user = await this.prisma.user.findUnique({
      where: { id: me.sub },
      select: {
        permissions: { select: { permission: { select: { key: true } } } },
        accessProfile: { select: { permissions: { select: { permission: { select: { key: true } } } } } },
      },
    });
    const keys = new Set<string>();
    user?.permissions.forEach((item) => keys.add(item.permission.key));
    user?.accessProfile?.permissions.forEach((item) => keys.add(item.permission.key));
    return (prefix) => keys.has(`${prefix}:view`) || keys.has(`${prefix}:manage`);
  }

  /** Processos, projetos, OKRs e reuniões mensais (módulos ativos da Conexão 360). */
  private async searchConnected(me: AuthPayload, term: string, limit: number) {
    const companyId = me.companyId;
    const contains = { contains: term, mode: 'insensitive' as const };
    const can = await this.canView(me);
    const pProc = isProductModuleActive('processes') && can('processes') ? await this.access.listAreaFilter(me.sub, 'processes', 'view') : undefined;
    const [processes, projects, okrs, monthly] = await Promise.all([
      pProc === undefined
        ? Promise.resolve([])
        : this.prisma.process.findMany({
            where: {
              companyId,
              deletedAt: null,
              AND: [
                { OR: [{ name: contains }, { code: contains }, { objective: contains }] },
                ...(pProc ? [{ OR: [{ orgNodeId: { in: pProc } }, { orgNodeId: null }] }] : []),
              ],
            },
            select: { id: true, name: true, code: true, number: true, status: true, orgNode: { select: { name: true } } },
            take: limit,
          }),
      can('projects')
        ? this.prisma.project.findMany({
            where: { companyId, deletedAt: null, OR: [{ name: contains }, { code: contains }, { objective: contains }] },
            select: { id: true, name: true, code: true, status: true, endsAt: true, manager: { select: { name: true } } },
            take: limit,
          })
        : Promise.resolve([]),
      can('okrs')
        ? this.prisma.oKRObjective.findMany({
            where: { deletedAt: null, cycle: { companyId }, OR: [{ name: contains }, { description: contains }] },
            select: { id: true, name: true, status: true, cycle: { select: { name: true } } },
            take: limit,
          })
        : Promise.resolve([]),
      can('monthly')
        ? this.prisma.monthlyMeeting.findMany({
            where: { companyId, deletedAt: null, OR: [{ title: contains }, { periodRef: contains }] },
            select: { id: true, title: true, periodRef: true, status: true },
            orderBy: { periodRef: 'desc' },
            take: limit,
          })
        : Promise.resolve([]),
    ]);
    return {
      processes: processes.map((row) => ({
        id: row.id,
        type: 'process',
        label: row.name,
        description: `${row.code ?? `PROC-${row.number}`}${row.orgNode?.name ? ` · ${row.orgNode.name}` : ''}`,
        href: `/processes/${row.id}`,
        status: row.status,
      })),
      projects: projects.map((row) => ({
        id: row.id,
        type: 'project',
        label: row.name,
        description: [row.code, status360('PROJECT', row.status, { dueDate: row.endsAt }).label, row.manager?.name].filter(Boolean).join(' · '),
        href: `/projects/${row.id}`,
        status: row.status,
      })),
      okrs: okrs.map((row) => ({
        id: row.id,
        type: 'okr',
        label: row.name,
        description: `OKR · ${row.cycle.name}`,
        href: entity360Href('OKR_OBJECTIVE', row.id) ?? '/okrs',
        status: row.status,
      })),
      monthly: monthly.map((row) => ({
        id: row.id,
        type: 'monthly',
        label: row.title,
        description: `Reunião Mensal · ${row.periodRef}`,
        href: `/monthly-results/${row.id}`,
        status: row.status,
      })),
    };
  }

  async global(me: AuthPayload, q: string, limit = 8) {
    const term = q.trim();
    if (term.length < 2) return [];
    const companyId = me.companyId;
    const contains = { contains: term, mode: 'insensitive' as const };

    // Busca não pode vazar registros de áreas fora do escopo do usuário.
    // Cada domínio usa sua própria chave de módulo (null = sem restrição).
    const [pInd, pAct, pDev, pMeet, pOrg] = await Promise.all([
      this.access.listAreaFilter(me.sub, 'indicators', 'view'),
      this.access.listAreaFilter(me.sub, 'actions', 'view'),
      this.access.listAreaFilter(me.sub, 'deviations', 'view'),
      this.access.listAreaFilter(me.sub, 'meetings', 'view'),
      this.access.listAreaFilter(me.sub, 'org', 'view'),
    ]);

    const [indicators, orgNodes, actions, deviations, meetings, users, objectives, documents] = await Promise.all([
      this.prisma.indicator.findMany({
        where: {
          companyId,
          deletedAt: null,
          OR: [{ name: contains }, { code: contains }, { description: contains }],
          ...(pInd ? { ownerNodeId: { in: pInd } } : {}),
        },
        select: {
          id: true,
          name: true,
          code: true,
          ownerNode: { select: { name: true } },
          results: { orderBy: { periodDate: 'desc' }, take: 1, select: { light: true } },
        },
        take: limit,
      }),
      this.prisma.orgNode.findMany({
        where: {
          companyId,
          deletedAt: null,
          OR: [{ name: contains }, { code: contains }, { description: contains }],
          ...(pOrg ? { id: { in: pOrg } } : {}),
        },
        select: { id: true, name: true, type: true },
        take: limit,
      }),
      this.prisma.actionPlan.findMany({
        where: {
          companyId,
          deletedAt: null,
          OR: [{ title: contains }, { description: contains }],
          ...(pAct ? { ownerNodeId: { in: pAct } } : {}),
        },
        select: { id: true, title: true, status: true, dueDate: true, responsibleUser: { select: { name: true } } },
        take: limit,
      }),
      this.prisma.deviation.findMany({
        where: {
          companyId,
          deletedAt: null,
          OR: [{ title: contains }, { fact: contains }, { rootCause: contains }],
          ...(pDev ? { indicator: { ownerNodeId: { in: pDev } } } : {}),
        },
        select: { id: true, number: true, title: true, status: true, severity: true, indicator: { select: { name: true } } },
        take: limit,
      }),
      this.prisma.meeting.findMany({
        where: {
          companyId,
          deletedAt: null,
          AND: [
            { OR: [{ title: contains }, { notes: contains }, { location: contains }] },
            ...(pMeet
              ? [
                  {
                    OR: [
                      { indicatorId: null, deviationId: null },
                      { indicator: { ownerNodeId: { in: pMeet } } },
                      { deviation: { indicator: { ownerNodeId: { in: pMeet } } } },
                    ],
                  },
                ]
              : []),
          ],
        },
        select: { id: true, title: true, startsAt: true, kind: true },
        take: limit,
      }),
      this.prisma.user.findMany({
        where: { companyId, deletedAt: null, OR: [{ name: contains }, { email: contains }, { jobTitle: contains }] },
        select: { id: true, name: true, email: true, jobTitle: true, active: true },
        take: limit,
      }),
      this.prisma.strategicObjective.findMany({
        where: {
          deletedAt: null,
          map: { companyId, deletedAt: null },
          OR: [{ name: contains }, { description: contains }, { responsible: contains }],
        },
        select: { id: true, name: true, status: true, map: { select: { id: true, name: true } } },
        take: limit,
      }),
      this.searchDocuments(me, term, limit).catch(() => []),
    ]);
    const connected = await this.searchConnected(me, term, limit).catch(() => ({ processes: [], projects: [], okrs: [], monthly: [] }));

    const groups = [
      documents,
      indicators.map((i) => ({
        id: i.id,
        type: 'indicator',
        label: i.name,
        description: `${i.code ?? 'Sem código'} - ${i.ownerNode.name}`,
        href: `/indicators/${i.id}`,
        status: i.results[0]?.light ?? 'GRAY',
      })),
      orgNodes.map((n) => ({
        id: n.id,
        type: 'org',
        label: n.name,
        description: orgNodeTypeLabel(n.type),
        href: entity360Href('ORG_NODE', n.id) ?? '/org',
        status: 'ACTIVE',
      })),
      actions.map((a) => ({
        id: a.id,
        type: 'action',
        label: a.title,
        description: a.responsibleUser?.name ?? 'Sem responsável',
        href: `/actions/${a.id}`,
        status: a.status,
      })),
      deviations.map((d) => ({
        id: d.id,
        type: 'deviation',
        label: `#${d.number} ${d.title}`,
        description: d.indicator.name,
        href: `/deviations/${d.id}`,
        status: d.status,
      })),
      meetings.map((m) => ({
        id: m.id,
        type: 'meeting',
        label: m.title,
        description: MEETING_KIND_LABELS[m.kind] ?? 'Reunião',
        href: `/meetings/${m.id}`,
        status: m.startsAt > new Date() ? 'SCHEDULED' : 'DONE',
      })),
      users.map((u) => ({
        id: u.id,
        type: 'user',
        label: u.name,
        description: u.jobTitle ?? u.email,
        href: '/users',
        status: u.active ? 'ACTIVE' : 'INACTIVE',
      })),
      objectives.map((o) => ({
        id: o.id,
        type: 'objective',
        label: o.name,
        description: o.map.name,
        href: entity360Href('STRATEGIC_OBJECTIVE', o.id, { mapId: o.map.id }) ?? `/strategy/${o.map.id}`,
        status: o.status,
      })),
      connected.processes,
      connected.projects,
      connected.okrs,
      connected.monthly,
    ];
    // Intercala os tipos: todos aparecem, mesmo quando um grupo tem muitos resultados.
    const out: Array<{ id: string; type: string; label: string; description: string; href: string; status: string }> = [];
    for (let index = 0; out.length < limit * 5 && groups.some((group) => index < group.length); index += 1) {
      for (const group of groups) if (index < group.length) out.push(group[index]);
    }
    return out.slice(0, limit * 5);
  }
}
