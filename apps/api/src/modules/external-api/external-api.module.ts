import { Module } from '@nestjs/common';
import { ResultsModule } from '../results/results.module';
import { ExternalApiController } from './external-api.controller';
import { ExternalApiService } from './external-api.service';
import { ApiKeyGuard } from './api-key.guard';

@Module({
  // Prêmio entra pelo loader de módulos suspensos (token opcional) quando reativado.
  imports: [ResultsModule],
  controllers: [ExternalApiController],
  providers: [ExternalApiService, ApiKeyGuard],
})
export class ExternalApiModule {}
