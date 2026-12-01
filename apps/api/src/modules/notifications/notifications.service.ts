import { isProductRouteActive } from '@g360/shared';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ActionStatus, NotificationKind } from '@prisma/client';
import { PushService } from '../push/push.service';
import { monthLabel, previousMonthRef, saoPauloParts } from '../my-day/connected-collectors';

const DEFAULT_REQUISITION_SLA_DAYS = 30;

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  async list(companyId: string, userId: string, unreadOnly = false) {
    return this.prisma.notification.findMany({
      where: { companyId, userId, ...(unreadOnly ? { readAt: null } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }).then((rows) => rows.filter((row) => !row.link || isProductRouteActive(row.link)));
  }

  async unreadCount(companyId: string, userId: string) {
    const rows = await this.prisma.notification.findMany({ where: { companyId, userId, readAt: null }, select: { link: true } });
    return rows.filter(row => !row.link || isProductRouteActive(row.link)).length;
  }

  async create(
    companyId: string,
    userId: string,
    kind: NotificationKind,
    title: string,
    body?: string,
    link?: string,
  ) {
    const notification = await this.prisma.notification.create({
      data: { companyId, userId, kind, title, body: body ?? null, link: link ?? null },
    });
    // Dispara Web Push para os dispositivos do usuario (inerte se VAPID nao configurado).
    void this.push.sendToUser(companyId, userId, { title, body: body ?? undefined, link: link ?? undefined, tag: kind });
    return notification;
  }

  async markRead(companyId: string, userId: string, id: string) {
    const updated = await this.prisma.notification.updateMany({
      where: { id, companyId, userId },
      data: { readAt: new Date() },
    });
    if (updated.count === 0) throw new NotFoundException('Notificação não encontrada.');
    return { ok: true };
  }

  async markAllRead(companyId: string, userId: string) {
    return this.prisma.notification.updateMany({
      where: { companyId, userId, readAt: null },
      data: { readAt: new Date() },
    });
  }

  /**
   * Job manual: gera alertas baseados em regras de negócio.
   * Em produção seria um cron com BullMQ. Aqui pode ser chamado on-demand.
   */
  /**
   * Cria o alerta só se a mesma situação ainda não foi avisada (lida ou não). O link
   * carrega a situação (prazo/período); `legacyLink` evita repetir alertas ainda
   * não lidos gravados no formato anterior.
   */
  private async notifyOnce(
    companyId: string,
    userId: string,
    kind: NotificationKind,
    title: string,
    body: string,
    link: string,
    legacyLink?: string,
  ): Promise<boolean> {
    const exists = await this.prisma.notification.findFirst({
      where: { companyId, userId, kind, OR: [{ link }, ...(legacyLink ? [{ link: legacyLink, readAt: null }] : [])] },
      select: { id: true },
    });
    if (exists) return false;
    await this.create(companyId, userId, kind, title, body, link);
    return true;
  }

  async generateAlerts(companyId: string) {
    const created: string[] = [];

    const now = new Date();
    const day = (date: Date | null | undefined) => (date ? date.toISOString().slice(0, 10) : 'sem-prazo');
    const open = [ActionStatus.DONE, ActionStatus.DONE_LATE, ActionStatus.CANCELLED, ActionStatus.EFFECTIVE, ActionStatus.INEFFECTIVE];

    // 1. Ações atrasadas — uma vez por prazo (o link carrega o prazo vencido).
    const overdueActions = await this.prisma.actionPlan.findMany({
      where: { companyId, deletedAt: null, dueDate: { lt: now }, status: { notIn: open }, responsibleUserId: { not: null } },
      select: { id: true, title: true, dueDate: true, responsibleUserId: true },
      take: 100,
    });
    for (const a of overdueActions) {
      const sent = await this.notifyOnce(companyId, a.responsibleUserId!, NotificationKind.ACTION_OVERDUE,
        `Ação atrasada: ${a.title}`, `Prazo vencido em ${a.dueDate?.toLocaleDateString('pt-BR')}`,
        `/actions/${a.id}?prazo=${day(a.dueDate)}`, `/actions/${a.id}`);
      if (sent) created.push(a.id);
    }

    // 2. Ação vencendo em até 3 dias — aviso preventivo, uma vez por prazo.
    const soon = new Date(now.getTime() + 3 * 86400_000);
    const dueSoon = await this.prisma.actionPlan.findMany({
      where: { companyId, deletedAt: null, dueDate: { gte: now, lte: soon }, status: { notIn: open }, responsibleUserId: { not: null } },
      select: { id: true, title: true, dueDate: true, responsibleUserId: true },
      take: 100,
    });
    for (const a of dueSoon) {
      const sent = await this.notifyOnce(companyId, a.responsibleUserId!, NotificationKind.ACTION_DUE_SOON,
        `Ação vence em breve: ${a.title}`, `Prazo em ${a.dueDate?.toLocaleDateString('pt-BR')}`,
        `/actions/${a.id}?vence=${day(a.dueDate)}`);
      if (sent) created.push(a.id);
    }

    // 3. Indicador cujo ÚLTIMO resultado está vermelho — uma vez por período.
    const latest = await this.prisma.indicatorResult.findMany({
      where: { indicator: { companyId, deletedAt: null, status: 'ACTIVE' } },
      distinct: ['indicatorId'],
      orderBy: { periodDate: 'desc' },
      select: { periodRef: true, light: true, indicator: { select: { id: true, name: true, responsibleUserId: true } } },
    });
    for (const r of latest.filter((row) => row.light === 'RED').slice(0, 100)) {
      const uid = r.indicator.responsibleUserId;
      if (!uid) continue;
      const sent = await this.notifyOnce(companyId, uid, NotificationKind.INDICATOR_OFF_TARGET,
        `Indicador crítico: ${r.indicator.name}`, `Fora da meta no período ${r.periodRef}`,
        `/indicators/${r.indicator.id}?periodRef=${r.periodRef}`, `/indicators/${r.indicator.id}`);
      if (sent) created.push(r.indicator.id);
    }

    // 4. Resultado pendente do mês anterior (a partir do 3º dia), para quem alimenta.
    const { day: today } = saoPauloParts(now);
    const periodRef = previousMonthRef(now);
    const monthClosed = await this.prisma.closedMonth.findFirst({
      where: { companyId, periodRef, deletedAt: null, reopenedAt: null },
      select: { id: true },
    });
    if (today >= 3 && !monthClosed) {
      const pending = await this.prisma.indicator.findMany({
        where: {
          companyId, deletedAt: null, status: 'ACTIVE', periodicity: 'MONTHLY', feedKind: 'MANUAL',
          OR: [{ feederUserId: { not: null } }, { responsibleUserId: { not: null } }],
          results: { none: { periodRef, status: { in: ['FILLED', 'APPROVED'] } } },
        },
        select: { id: true, name: true, feederUserId: true, responsibleUserId: true, createdAt: true },
        take: 300,
      });
      const [year, month] = periodRef.split('-').map(Number);
      const periodEnd = new Date(Date.UTC(month === 12 ? year + 1 : year, month === 12 ? 0 : month, 1, 3));
      for (const ind of pending.filter((row) => row.createdAt < periodEnd)) {
        const uid = ind.feederUserId ?? ind.responsibleUserId;
        if (!uid) continue;
        const sent = await this.notifyOnce(companyId, uid, NotificationKind.PENDING_RESULT,
          `Resultado pendente: ${ind.name}`, `Lance o resultado de ${monthLabel(periodRef)} para fechar o ciclo.`,
          `/indicators/${ind.id}?launch=${periodRef}`);
        if (sent) created.push(ind.id);
      }
    }

    // 5. Projeto com término vencido e não concluído — avisa o gerente, uma vez por data.
    const lateProjects = await this.prisma.project.findMany({
      where: { companyId, deletedAt: null, endsAt: { lt: now }, status: { in: ['PLANNED', 'IN_PROGRESS', 'ON_HOLD'] }, managerId: { not: null } },
      select: { id: true, name: true, endsAt: true, managerId: true },
      take: 100,
    });
    for (const project of lateProjects) {
      const sent = await this.notifyOnce(companyId, project.managerId!, NotificationKind.PROJECT_LATE,
        `Projeto atrasado: ${project.name}`, `Término previsto em ${project.endsAt?.toLocaleDateString('pt-BR')} e o projeto não foi concluído.`,
        `/projects/${project.id}?atraso=${day(project.endsAt)}`);
      if (sent) created.push(project.id);
    }

    // 6. Desvio crítico ainda sem plano de ação — avisa o responsável uma vez.
    const criticalDeviations = await this.prisma.deviation.findMany({
      where: {
        companyId, deletedAt: null, severity: 'CRITICAL', responsibleUserId: { not: null },
        status: { in: ['OPEN', 'IN_ANALYSIS', 'WAITING_ACTION'] },
        actions: { none: { deletedAt: null } },
      },
      select: { id: true, number: true, title: true, responsibleUserId: true },
      take: 100,
    });
    for (const deviation of criticalDeviations) {
      const sent = await this.notifyOnce(companyId, deviation.responsibleUserId!, NotificationKind.DEVIATION_CRITICAL,
        `Desvio crítico sem plano: #${deviation.number}`, deviation.title,
        `/deviations/${deviation.id}?critico=1`);
      if (sent) created.push(deviation.id);
    }

    if (!isProductRouteActive('/nonconformities')) return { generated: created.length };

    // 3. Não conformidades com prazo vencido (Qualidade) — antes ninguém era
    // avisado; a NC só era percebida quando alguém abria a tela do módulo.
    const overdueNcs = await this.prisma.nonConformity.findMany({
      where: {
        companyId,
        deletedAt: null,
        dueDate: { lt: new Date() },
        status: { notIn: ['CLOSED', 'CANCELLED'] },
        responsibleUserId: { not: null },
      },
      select: { id: true, number: true, title: true, dueDate: true, responsibleUserId: true },
      take: 50,
    });
    for (const nc of overdueNcs) {
      const exists = await this.prisma.notification.findFirst({
        where: {
          companyId,
          userId: nc.responsibleUserId!,
          kind: NotificationKind.ACTION_OVERDUE,
          link: `/nonconformities?focus=${nc.id}`,
          readAt: null,
        },
      });
      if (exists) continue;
      await this.create(
        companyId,
        nc.responsibleUserId!,
        NotificationKind.ACTION_OVERDUE,
        `NC vencida: #${nc.number} ${nc.title}`,
        `Prazo vencido em ${nc.dueDate?.toLocaleDateString('pt-BR')}. Trate a não conformidade.`,
        `/nonconformities?focus=${nc.id}`,
      );
      created.push(nc.id);
    }

    // 4. Materiais abaixo do estoque mínimo: alerta o responsável do
    // almoxarifado, sem duplicar enquanto a notificação anterior estiver aberta.
    const lowStock = await this.prisma.stockBalance.findMany({
      where: { companyId, item: { kind: 'MATERIAL', active: true, deletedAt: null, minimumStock: { not: null } } },
      include: {
        item: { select: { id: true, code: true, name: true, minimumStock: true, unit: true } },
        warehouse: { select: { id: true, name: true, managerUserId: true } },
      },
      take: 200,
    });
    for (const balance of lowStock) {
      if (!balance.item.minimumStock || balance.quantity.gte(balance.item.minimumStock) || !balance.warehouse.managerUserId) continue;
      const link = `/suprimentos?tab=stock&item=${balance.item.id}&warehouse=${balance.warehouse.id}`;
      const exists = await this.prisma.notification.findFirst({
        where: { companyId, userId: balance.warehouse.managerUserId, kind: NotificationKind.STOCK_MINIMUM_ALERT, link, readAt: null },
      });
      if (exists) continue;
      await this.create(
        companyId,
        balance.warehouse.managerUserId,
        NotificationKind.STOCK_MINIMUM_ALERT,
        `Estoque mínimo: ${balance.item.code} · ${balance.item.name}`,
        `${balance.warehouse.name}: saldo ${balance.quantity.toString()} ${balance.item.unit}, mínimo ${balance.item.minimumStock.toString()}.`,
        link,
      );
      created.push(balance.id);
    }

    // 5. Pedido enviado com entrega vencida: alerta o comprador responsável.
    const overdueOrders = await this.prisma.purchaseOrder.findMany({
      where: { companyId, status: { in: ['SENT', 'PARTIALLY_DELIVERED'] }, expectedDeliveryAt: { lt: new Date() } },
      select: { id: true, number: true, expectedDeliveryAt: true, createdById: true }, take: 100,
    });
    for (const order of overdueOrders) {
      const link = `/suprimentos?tab=orders&order=${order.id}`;
      const exists = await this.prisma.notification.findFirst({
        where: { companyId, userId: order.createdById, kind: NotificationKind.PURCHASE_ORDER_OVERDUE, link, readAt: null },
      });
      if (exists) continue;
      await this.create(
        companyId,
        order.createdById,
        NotificationKind.PURCHASE_ORDER_OVERDUE,
        `Entrega atrasada: ${order.number}`,
        `Previsão de entrega vencida em ${order.expectedDeliveryAt?.toLocaleDateString('pt-BR')}.`,
        link,
      );
      created.push(order.id);
    }

    // 6. Jornada: ocorrências críticas abertas (interjornada < 11h, jornada
    // > 10h) avisam quem gere o ponto — antes só apareciam quando alguém
    // abria a Central de Ocorrências.
    const criticalOccurrences = await this.prisma.attendanceOccurrence.count({
      where: { companyId, status: 'OPEN', type: { in: ['SHORT_REST', 'OVERLONG_DAY'] } },
    });
    if (criticalOccurrences > 0) {
      const link = '/servico-pessoal/ponto?tab=ocorrencias';
      const managers = await this.prisma.user.findMany({
        where: {
          companyId,
          active: true,
          deletedAt: null,
          OR: [
            { role: 'COMPANY_ADMIN' },
            { permissions: { some: { permission: { key: 'ponto:manage' } } } },
            { accessProfile: { permissions: { some: { permission: { key: 'ponto:manage' } } } } },
          ],
        },
        select: { id: true },
        take: 20,
      });
      for (const manager of managers) {
        const exists = await this.prisma.notification.findFirst({
          where: { companyId, userId: manager.id, kind: NotificationKind.DEVIATION_CRITICAL, link, readAt: null },
        });
        if (exists) continue;
        await this.create(
          companyId,
          manager.id,
          NotificationKind.DEVIATION_CRITICAL,
          `Jornada: ${criticalOccurrences} ocorrência(s) crítica(s) aberta(s)`,
          'Interjornada abaixo de 11h ou jornada acima de 10h — trate na Central de Ocorrências.',
          link,
        );
        created.push(`journey-occ:${manager.id}`);
      }
    }

    // 7. Recrutamento: requisição de vaga aberta além do próprio SLA configurado
    // (slaDays já existia no schema desde a F1, mas nunca era lido em lugar
    // nenhum) — avisa quem conduz a vaga (recrutador) ou, sem recrutador
    // definido ainda, quem solicitou a vaga.
    const openRequisitions = await this.prisma.recruitRequisition.findMany({
      where: { companyId, deletedAt: null, status: { in: ['SUBMITTED', 'APPROVED', 'SENT_TO_RECRUITMENT', 'IN_RECRUITMENT'] } },
      select: { id: true, code: true, createdAt: true, slaDays: true, recruiterId: true, requesterId: true },
      take: 100,
    });
    for (const req of openRequisitions) {
      const limitDays = req.slaDays ?? DEFAULT_REQUISITION_SLA_DAYS;
      const daysOpen = Math.floor((Date.now() - req.createdAt.getTime()) / 86_400_000);
      if (daysOpen <= limitDays) continue;
      const userId = req.recruiterId ?? req.requesterId;
      if (!userId) continue;
      const link = `/recrutamento?focus=${req.id}`;
      const exists = await this.prisma.notification.findFirst({
        where: { companyId, userId, kind: NotificationKind.RECRUITMENT_REQUISITION_STALE, link, readAt: null },
      });
      if (exists) continue;
      await this.create(
        companyId,
        userId,
        NotificationKind.RECRUITMENT_REQUISITION_STALE,
        `Vaga parada: ${req.code}`,
        `Aberta há ${daysOpen} dia(s), acima do SLA de ${limitDays} dia(s).`,
        link,
      );
      created.push(req.id);
    }

    return { generated: created.length };
  }
}
