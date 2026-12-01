import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { PlatformAdminAuthGuard } from '../guards/platform-admin-auth.guard';

export const PLATFORM_PERMISSIONS_KEY = 'platform-admin:permissions';
export const PLATFORM_ALLOW_PENDING_PASSWORD_KEY = 'platform-admin:allow-pending-password';

export function PlatformAdminRequired(...permissions: string[]) {
  return applyDecorators(SetMetadata(PLATFORM_PERMISSIONS_KEY, permissions), UseGuards(PlatformAdminAuthGuard));
}

/**
 * Rotas liberadas para quem entrou com senha temporária e ainda precisa trocá-la
 * (perfil e troca de senha). As demais respondem 403 até a troca.
 */
export function AllowPendingPasswordChange() {
  return SetMetadata(PLATFORM_ALLOW_PENDING_PASSWORD_KEY, true);
}
