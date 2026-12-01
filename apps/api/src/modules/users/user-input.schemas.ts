import { UserRole, userCreateSchema } from '@g360/shared';
import { UserAccessStatus } from '@prisma/client';
import { z } from 'zod';

/**
 * Edição de usuário: todos os campos opcionais e SEM valores padrão. Derivar com
 * `.partial()` do schema de criação faria o Zod 4 aplicar os padrões (papel
 * COLLABORATOR, situação ACTIVE) em toda edição que não enviasse esses campos.
 */
export const userUpdateSchema = userCreateSchema
  .omit({ companyId: true, role: true, status: true })
  .partial()
  .extend({
    role: z.nativeEnum(UserRole).optional(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'BLOCKED', 'PENDING']).optional(),
  });
export const userActiveSchema = z.object({ active: z.boolean() });
export const userStatusSchema = z.object({ status: z.nativeEnum(UserAccessStatus) });
export const userPermissionsSchema = z.object({ permissionKeys: z.array(z.string().min(1).max(150)).max(2000) });
