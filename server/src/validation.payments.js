import { z } from 'zod';

// Request schemas for the company-collected milestone flow. Kept in a separate
// additive module so the legacy Phase 4/5 payment schema is untouched.

const uuid = z.string().uuid('Invalid id');
const requiredText = (max = 2000) =>
  z
    .string()
    .trim()
    .min(1, 'Must not be empty')
    .max(max);
const optionalText = (max = 2000) => z.string().trim().max(max).optional().default('');
const amount = z.number().finite().nonnegative();

export const fundingSchema = z
  .object({
    amount: z.number().finite().positive('A positive amount is required'),
    reference: requiredText(200),
    note: optionalText(2000),
  })
  .strict();

export const releaseSchema = z
  .object({
    amount: z.number().finite().positive('A positive amount is required'),
    reference: requiredText(200),
    note: optionalText(2000),
  })
  .strict();

export const refundSchema = z
  .object({
    amount: z.number().finite().positive('A positive amount is required'),
    reference: requiredText(200),
    note: optionalText(2000),
  })
  .strict();

export const milestoneDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'redo', 'partial']),
    reason: requiredText(2000),
    completedWorkValue: amount.optional(),
    reference: optionalText(200),
    note: optionalText(2000),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.decision === 'partial' && !(value.completedWorkValue > 0)) {
      context.addIssue({
        code: 'custom',
        path: ['completedWorkValue'],
        message: 'A positive completed-work value is required for a partial decision',
      });
    }
  });

export const cancellationMilestoneSchema = z
  .object({
    milestoneId: uuid,
    completedWorkValue: amount,
  })
  .strict();

function uniqueMilestoneIds(value, context) {
  const seen = new Set();
  for (const [index, entry] of (value.milestones || []).entries()) {
    if (seen.has(entry.milestoneId)) {
      context.addIssue({
        code: 'custom',
        path: ['milestones', index, 'milestoneId'],
        message: 'Each milestone can only appear once in a settlement',
      });
    }
    seen.add(entry.milestoneId);
  }
}

export const cancellationSettlementSchema = z
  .object({
    reason: requiredText(2000),
    reference: requiredText(200),
    note: optionalText(2000),
    milestones: z.array(cancellationMilestoneSchema).min(1).max(200),
  })
  .strict()
  .superRefine(uniqueMilestoneIds);

export const cancellationPreviewSchema = z
  .object({
    milestones: z.array(cancellationMilestoneSchema).min(1).max(200),
  })
  .strict()
  .superRefine(uniqueMilestoneIds);
