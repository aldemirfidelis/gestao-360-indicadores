import { userCreateSchema } from '@g360/shared';
import { UserAccessStatus } from '@prisma/client';
import { z } from 'zod';

export const userUpdateSchema = userCreateSchema.omit({ companyId: true }).partial();
export const userActiveSchema = z.object({ active: z.boolean() });
export const userStatusSchema = z.object({ status: z.nativeEnum(UserAccessStatus) });
export const userPermissionsSchema = z.object({ permissionKeys: z.array(z.string().min(1).max(150)).max(2000) });
