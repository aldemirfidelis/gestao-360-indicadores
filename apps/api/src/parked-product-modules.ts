/* eslint-disable @typescript-eslint/no-require-imports -- Carregamento adiado: módulos suspensos só são importados depois de verificar o escopo do produto. */
import { Module, type DynamicModule } from '@nestjs/common';
import { isProductModuleActive, PRODUCT_SCOPE } from '@g360/shared';

@Module({})
class ParkedProductModule {}

/** Código preservado no repositório; módulos em espera não são carregados. */
export function parkedProductModules(): DynamicModule[] {
  const entries = PRODUCT_SCOPE.backendModules;
  const imports = entries.filter(([code]) => isProductModuleActive(code)).map(([, folder, name]) =>
    require(`./modules/${folder}/${folder}.module`)[name],
  );
  const providers = [];
  if (isProductModuleActive('documents')) {
    providers.push({ provide: 'parked.documents', useExisting: require('./modules/documents/documents.service').DocumentsService });
    providers.push({ provide: 'parked.documents.maintenance', useExisting: require('./modules/documents/document-maintenance.service').DocumentMaintenanceService });
    providers.push({ provide: 'parked.documents.content', useExisting: require('./modules/documents/document-content.service').DocumentContentService });
    providers.push({ provide: 'parked.documents.access', useExisting: require('./modules/documents/document-access.service').DocumentAccessService });
  }
  if (isProductModuleActive('prize')) {
    providers.push({ provide: 'parked.prize.eligible', useExisting: require('./modules/prize/prize-eligible.service').PrizeEligibleService });
    providers.push({ provide: 'parked.prize.connectors', useExisting: require('./modules/prize/prize-connectors.service').PrizeConnectorsService });
  }
  if (isProductModuleActive('automations')) providers.push({ provide: 'parked.approvals', useExisting: require('./modules/automations/services/workflow-approval.service').WorkflowApprovalService });
  return imports.length ? [{ module: ParkedProductModule, global: true, imports, providers, exports: providers.map((p) => p.provide) }] : [];
}
