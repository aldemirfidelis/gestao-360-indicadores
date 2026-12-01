import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { Vision360Service } from './vision360.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthPayload } from '../auth/auth.types';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  addLinkSchema,
  impactAnalysisSchema,
  resolveImpactSchema,
  type AddLinkInput,
  type ImpactAnalysisInput,
  type ResolveImpactInput,
} from './vision360.dto';

@Controller('vision360')
export class Vision360Controller {
  constructor(private readonly service: Vision360Service) {}

  /** Visão 360° do registro: resumo, caminho na estrutura e vínculos agrupados por módulo. */
  @Get('links')
  @RequirePermissions('vision360:view')
  getLinks(@CurrentUser() me: AuthPayload, @Query('type') type: string, @Query('id') id: string) {
    return this.service.getLinks(me, type, id ?? '');
  }

  @Post('links')
  @RequirePermissions('vision360:manage')
  addLink(@CurrentUser() me: AuthPayload, @Body(new ZodValidationPipe(addLinkSchema)) body: AddLinkInput) {
    return this.service.addLink(me, body);
  }

  @Delete('links/:id')
  @RequirePermissions('vision360:manage')
  removeLink(@CurrentUser() me: AuthPayload, @Param('id') id: string) {
    return this.service.removeLink(me, id);
  }

  @Get('impact-simulation')
  @RequirePermissions('vision360:impact')
  simulateImpact(
    @CurrentUser() me: AuthPayload,
    @Query('type') type: string,
    @Query('id') id: string,
    @Query('depth') depth?: string,
  ) {
    return this.service.simulateImpact(me, type, id ?? '', depth ? Number(depth) : undefined);
  }

  @Post('impact-analysis')
  @RequirePermissions('vision360:impact')
  saveImpactAnalysis(@CurrentUser() me: AuthPayload, @Body(new ZodValidationPipe(impactAnalysisSchema)) body: ImpactAnalysisInput) {
    return this.service.saveImpactAnalysis(me, body);
  }

  /**
   * Pendências de impacto. `scope=mine` (padrão) traz as atribuídas a quem consulta;
   * `scope=all` exige `vision360:impact`. `status` = PENDING (padrão), RESOLVED ou ALL.
   */
  @Get('pending-impacts')
  @RequirePermissions('vision360:view')
  getPendingImpacts(@CurrentUser() me: AuthPayload, @Query('scope') scope?: string, @Query('status') status?: string) {
    return this.service.getPendingImpacts(me, { scope, status });
  }

  /** O responsável resolve a própria pendência; gestores de impacto resolvem qualquer uma. */
  @Patch('impact-items/:id/resolve')
  @RequirePermissions('vision360:view')
  resolvePendingImpact(
    @CurrentUser() me: AuthPayload,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(resolveImpactSchema)) body: ResolveImpactInput,
  ) {
    return this.service.resolvePendingImpact(me, id, body?.note ?? null);
  }

  @Get('export-xlsx')
  @RequirePermissions('vision360:view')
  async exportXlsx(
    @CurrentUser() me: AuthPayload,
    @Query('type') type: string,
    @Query('id') id: string,
    @Res() res: Response,
  ) {
    const buffer = await this.service.exportXlsx(me, type, id ?? '');
    const safeType = String(type ?? 'registro').toLowerCase().replace(/[^a-z_]/g, '');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=visao-360-${safeType}-${String(id ?? '').slice(0, 8).replace(/[^a-zA-Z0-9-]/g, '')}.xlsx`);
    res.send(buffer);
  }

  @Get('search')
  @RequirePermissions('vision360:view')
  searchEntities(@CurrentUser() me: AuthPayload, @Query('type') type: string, @Query('q') q: string) {
    return this.service.searchEntities(me, type ?? '', q ?? '');
  }
}
