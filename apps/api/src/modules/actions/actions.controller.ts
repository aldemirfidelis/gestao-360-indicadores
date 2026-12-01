import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ActionAiSuggestionStatus, ActionEffectivenessStatus, ActionStatus } from '@prisma/client';
import { actionCreateSchema, titledUpdateSchema } from '@g360/shared';
import { ActionsService } from './actions.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthPayload } from '../auth/auth.types';

@Controller('actions')
export class ActionsController {
  constructor(private readonly service: ActionsService) {}

  @Get()
  @RequirePermissions('actions:view')
  list(
    @CurrentUser() me: AuthPayload,
    @Query('status') status?: ActionStatus,
    @Query('responsibleUserId') responsibleUserId?: string,
    @Query('ownerNodeId') ownerNodeId?: string,
    @Query('indicatorId') indicatorId?: string,
    @Query('strategicObjectiveId') strategicObjectiveId?: string,
    @Query('okrObjectiveId') okrObjectiveId?: string,
    @Query('effectivenessStatus') effectivenessStatus?: ActionEffectivenessStatus,
    @Query('overdue') overdue?: string,
    @Query('origin') origin?: string,
    @Query('search') search?: string,
  ) {
    return this.service.list({
      companyId: me.companyId,
      enforceUserId: me.sub,
      status,
      responsibleUserId,
      ownerNodeId,
      indicatorId,
      strategicObjectiveId,
      okrObjectiveId,
      effectivenessStatus,
      overdue: overdue === 'true',
      origin,
      search,
    });
  }

  @Get('options')
  @RequirePermissions('actions:view')
  options(@CurrentUser() me: AuthPayload) {
    return this.service.options(me.companyId);
  }

  @Get('general-approvals')
  @RequirePermissions('actions:view', 'actions:delete', 'actions:approve', 'actions:manage')
  generalApprovals(
    @CurrentUser() me: AuthPayload,
    @Query('scope') scope?: 'pending' | 'requested' | 'all',
  ) {
    return this.service.listGeneralApprovals(me.companyId, me.sub, scope);
  }

  @Get('evidences/:evidenceId')
  @RequirePermissions('actions:view')
  evidenceFile(@CurrentUser() me: AuthPayload, @Param('evidenceId') evidenceId: string) {
    return this.service.getEvidenceFile(evidenceId, me.companyId);
  }

  @Get(':id')
  @RequirePermissions('actions:view')
  byId(@CurrentUser() me: AuthPayload, @Param('id') id: string) {
    return this.service.getById(id, me.companyId);
  }

  @Post()
  @RequirePermissions('actions:create')
  create(
    @CurrentUser() me: AuthPayload,
    @Body(new ZodValidationPipe(actionCreateSchema)) input: any,
  ) {
    return this.service.create({ ...input, companyId: me.companyId }, me.sub);
  }

  @Patch(':id')
  @RequirePermissions('actions:update')
  update(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body(new ZodValidationPipe(titledUpdateSchema)) patch: any) {
    return this.service.update(id, patch, me.sub, me.companyId);
  }

  @Patch(':id/status')
  @RequirePermissions('actions:update')
  async changeStatus(
    @CurrentUser() me: AuthPayload,
    @Param('id') id: string,
    @Body() body: { status: ActionStatus; reason?: string },
  ) {
    await this.service.assertActionInCompany(id, me.companyId);
    return this.service.changeStatus(id, body.status, me.sub, body.reason);
  }

  @Post(':id/meeting')
  @RequirePermissions('meetings:create', 'actions:update')
  async createMeetingForAction(
    @CurrentUser() me: AuthPayload,
    @Param('id') id: string,
    @Body() body: { startsAt?: string; title?: string; location?: string; format?: 'PRESENTIAL' | 'ONLINE' | 'HYBRID'; objective?: string },
  ) {
    await this.service.assertActionInCompany(id, me.companyId);
    return this.service.createMeetingForAction(id, body as any, me.sub);
  }

  @Post(':id/tasks')
  @RequirePermissions('actions:update')
  async addTask(
    @CurrentUser() me: AuthPayload,
    @Param('id') id: string,
    @Body() body: { title: string; description?: string; rootCause?: string; dueDate?: string; startDate?: string; endDate?: string; assignedToId?: string },
  ) {
    await this.service.assertActionInCompany(id, me.companyId);
    await this.service.assertRefs(me.companyId, { user: body.assignedToId });
    return this.service.addTask(
      id,
      {
        title: body.title,
        description: body.description || undefined,
        rootCause: body.rootCause || undefined,
        dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
        startDate: body.startDate ? new Date(body.startDate) : undefined,
        endDate: body.endDate ? new Date(body.endDate) : undefined,
        assignedToId: body.assignedToId || undefined,
      },
      me.sub,
    );
  }

  @Patch('tasks/:taskId')
  @RequirePermissions('actions:update')
  async updateTask(
    @CurrentUser() me: AuthPayload,
    @Param('taskId') taskId: string,
    @Body() body: { title?: string; done?: boolean; rootCause?: string | null; completionNote?: string | null; dueDate?: string | null; startDate?: string | null; endDate?: string | null; assignedToId?: string | null },
  ) {
    const patch: any = {};
    if (body.title !== undefined) patch.title = body.title;
    if (body.rootCause !== undefined) patch.rootCause = body.rootCause || null;
    if (body.done !== undefined) patch.done = body.done;
    if (body.completionNote !== undefined) patch.completionNote = body.completionNote || null;
    if (body.dueDate !== undefined) patch.dueDate = body.dueDate ? new Date(body.dueDate) : null;
    if (body.startDate !== undefined) patch.startDate = body.startDate ? new Date(body.startDate) : null;
    if (body.endDate !== undefined) patch.endDate = body.endDate ? new Date(body.endDate) : null;
    if (body.assignedToId !== undefined) patch.assignedToId = body.assignedToId || null;
    await this.service.assertTaskInCompany(taskId, me.companyId);
    await this.service.assertRefs(me.companyId, { user: patch.assignedToId });
    return this.service.updateTask(taskId, patch, me.sub);
  }

  @Delete('tasks/:taskId')
  @RequirePermissions('actions:update')
  async deleteTask(@CurrentUser() me: AuthPayload, @Param('taskId') taskId: string) {
    await this.service.assertTaskInCompany(taskId, me.companyId);
    return this.service.deleteTask(taskId, me.sub);
  }

  @Post(':id/delete-request')
  @RequirePermissions('actions:update', 'actions:delete')
  requestDelete(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body?: { reason?: string }) {
    return this.service.requestDeletionApproval(id, me.companyId, me.sub, body?.reason);
  }

  @Patch('general-approvals/:requestId/decision')
  @RequirePermissions('actions:delete', 'actions:approve', 'actions:manage')
  decideGeneralApproval(
    @CurrentUser() me: AuthPayload,
    @Param('requestId') requestId: string,
    @Body() body: { decision: 'APPROVED' | 'REJECTED'; decisionNote?: string },
  ) {
    return this.service.decideGeneralApproval(requestId, me.companyId, me.sub, body.decision, body.decisionNote);
  }

  @Post(':id/analysis')
  @RequirePermissions('actions:analysis')
  saveAnalysis(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body: any) {
    return this.service.saveAnalysis(id, body, me.sub, me.companyId);
  }

  @Post(':id/analysis/ishikawa/ai-suggestions')
  @RequirePermissions('actions:ai')
  ishikawaAiSuggestions(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body: any) {
    return this.service.ishikawaAiSuggestions(id, body, me.sub, me.companyId);
  }

  @Post(':id/analysis/ishikawa/causes/:causeId/convert-to-action')
  @RequirePermissions('actions:update', 'actions:analysis')
  convertIshikawaCauseToAction(
    @CurrentUser() me: AuthPayload,
    @Param('id') id: string,
    @Param('causeId') causeId: string,
    @Body() body: any,
  ) {
    return this.service.convertIshikawaCauseToTask(id, causeId, body, me.sub, me.companyId);
  }

  @Post(':id/analysis/pdca/ai-suggestions')
  @RequirePermissions('actions:ai')
  pdcaAiSuggestions(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body: any) {
    return this.service.pdcaAiSuggestions(id, body, me.sub, me.companyId);
  }

  @Post(':id/analysis/pdca/stages/:stageId/convert-to-action')
  @RequirePermissions('actions:update', 'actions:analysis')
  convertPdcaStageToAction(
    @CurrentUser() me: AuthPayload,
    @Param('id') id: string,
    @Param('stageId') stageId: string,
    @Body() body: any,
  ) {
    return this.service.convertPdcaStageToTask(id, stageId, body, me.sub, me.companyId);
  }

  @Post(':id/analysis/5w2h/ai-suggestions')
  @RequirePermissions('actions:ai')
  fiveW2HAiSuggestions(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body: any) {
    return this.service.fiveW2HAiSuggestions(id, body, me.sub, me.companyId);
  }

  @Post(':id/analysis/5w2h/items/:itemType/convert-to-action')
  @RequirePermissions('actions:update', 'actions:analysis')
  convertFiveW2HItemToAction(
    @CurrentUser() me: AuthPayload,
    @Param('id') id: string,
    @Param('itemType') itemType: string,
    @Body() body: any,
  ) {
    return this.service.convertFiveW2HItemToTask(id, itemType, body, me.sub, me.companyId);
  }

  @Post(':id/analysis/five-whys/ai-suggestions')
  @RequirePermissions('actions:ai')
  fiveWhysAiSuggestions(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body: any) {
    return this.service.fiveWhysAiSuggestions(id, body, me.sub, me.companyId);
  }

  @Post(':id/analysis/five-whys/items/:level/convert-to-action')
  @RequirePermissions('actions:update', 'actions:analysis')
  convertFiveWhyToAction(
    @CurrentUser() me: AuthPayload,
    @Param('id') id: string,
    @Param('level') level: string,
    @Body() body: any,
  ) {
    return this.service.convertFiveWhyToTask(id, level, body, me.sub, me.companyId);
  }

  @Post(':id/evidences')
  @RequirePermissions('actions:update')
  async addEvidence(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body: any) {
    await this.service.assertActionInCompany(id, me.companyId);
    return this.service.addEvidence(id, body, me.sub);
  }

  @Post(':id/comments')
  @RequirePermissions('actions:update')
  async addComment(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body: any) {
    await this.service.assertActionInCompany(id, me.companyId);
    return this.service.addComment(id, body, me.sub, me.email);
  }

  @Post(':id/effectiveness/request')
  @RequirePermissions('actions:update')
  async requestEffectivenessReview(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body: any) {
    await this.service.assertActionInCompany(id, me.companyId);
    return this.service.requestEffectivenessReview(id, body, me.sub);
  }

  @Post(':id/effectiveness')
  @RequirePermissions('actions:effectiveness')
  async validateEffectiveness(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body: any) {
    await this.service.assertActionInCompany(id, me.companyId);
    return this.service.validateEffectiveness(id, body, me.sub);
  }

  @Post(':id/ai-assist')
  @RequirePermissions('actions:ai')
  async aiAssist(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body: any) {
    await this.service.assertActionInCompany(id, me.companyId);
    return this.service.aiAssist(id, body, me.sub);
  }

  @Patch('ai-suggestions/:id')
  @RequirePermissions('actions:ai')
  async decideSuggestion(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body: { status: ActionAiSuggestionStatus }) {
    await this.service.assertSuggestionInCompany(id, me.companyId);
    return this.service.decideSuggestion(id, body.status, me.sub);
  }

  @Delete(':id')
  @RequirePermissions('actions:delete')
  async remove(@CurrentUser() me: AuthPayload, @Param('id') id: string, @Body() body?: { reason?: string }) {
    await this.service.assertActionInCompany(id, me.companyId);
    return this.service.remove(id, me.sub, body?.reason);
  }
}
