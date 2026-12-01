import { describe, it, expect, vi } from 'vitest';
import { PRODUCT_SCOPE, isProductModuleActive } from '@g360/shared';

// Módulos de produto entram por `require` dinâmico, que o vitest não resolve para .ts.
vi.mock('../../parked-product-modules', () => ({ parkedProductModules: () => [] }));

import { AppModule } from '../../app.module';
import { PrizeModule } from './prize.module';

/**
 * Gestão de Prêmio suspensa não sobe com a API: é carregada pelo loader de módulos
 * suspensos, como os demais, e volta automaticamente quando for reativada no escopo.
 */
describe('PrizeModule registration', () => {
  it('não é importado diretamente pelo AppModule', () => {
    const imports = Reflect.getMetadata('imports', AppModule) as unknown[];
    expect(imports).toBeDefined();
    expect(imports).not.toContain(PrizeModule);
  });

  it('está no registro de módulos do produto e segue o estado de suspensão', () => {
    expect(PRODUCT_SCOPE.backendModules).toContainEqual(['prize', 'prize', 'PrizeModule']);
    expect(isProductModuleActive('prize')).toBe(!PRODUCT_SCOPE.parkedModuleCodes.includes('prize'));
  });
});
