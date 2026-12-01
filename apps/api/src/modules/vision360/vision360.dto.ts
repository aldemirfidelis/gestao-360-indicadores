import { z } from 'zod';

const entityType = z.string().trim().min(2).max(40);
const entityId = z.string().trim().min(1).max(64);
const criticality = z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO']);
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();

export const addLinkSchema = z.object({
  sourceEntityType: entityType,
  sourceEntityId: entityId,
  targetEntityType: entityType,
  targetEntityId: entityId,
  relationshipType: z.string().trim().min(2).max(40),
  criticality: criticality.default('MEDIUM'),
  isMandatory: z.boolean().default(false),
  notes: optionalText(1000),
});
export type AddLinkInput = z.infer<typeof addLinkSchema>;

export const affectedItemSchema = z.object({
  affectedEntityType: entityType,
  affectedEntityId: entityId,
  relationshipPath: optionalText(500),
  impactReason: optionalText(1000),
  impactLevel: criticality.default('MEDIUM'),
  recommendedAction: optionalText(1000),
  requiresReview: z.boolean().default(false),
  requiresTask: z.boolean().default(false),
  responsibleUserId: z.string().trim().max(64).optional().nullable(),
  dueDate: z.string().trim().max(40).optional().nullable(),
});
export type AffectedItemInput = z.infer<typeof affectedItemSchema>;

export const impactAnalysisSchema = z.object({
  sourceEntityType: entityType,
  sourceEntityId: entityId,
  operationType: z.enum(['UPDATE', 'DELETE', 'INACTIVE']),
  changeSummary: z.string().trim().min(3).max(500),
  previousValues: z.string().max(20000).optional().nullable(),
  newValues: z.string().max(20000).optional().nullable(),
  impactLevel: criticality.default('MEDIUM'),
  justification: optionalText(2000),
  affectedItems: z.array(affectedItemSchema).max(200).default([]),
});
export type ImpactAnalysisInput = z.infer<typeof impactAnalysisSchema>;

export const resolveImpactSchema = z.object({
  note: optionalText(1000),
});
export type ResolveImpactInput = z.infer<typeof resolveImpactSchema>;
