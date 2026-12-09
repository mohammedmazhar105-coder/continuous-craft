import { z } from 'zod';

// Phase 6/7 request schemas. Kept in a separate additive module so the Phase 4/5
// validation contract is untouched.
const uuid = z.string().uuid('Invalid id');
const text = (max = 2000) =>
  z
    .string()
    .trim()
    .min(1, 'Must not be empty')
    .max(max);
const optionalText = (max = 2000) => z.string().trim().max(max).optional().default('');

// Shared pagination contract. Every list endpoint accepts an explicit page and
// limit, with a hard upper bound so a single request cannot stream the whole
// table. The defaults match the previous implicit caps.
export const MAX_PAGE_LIMIT = 100;
const pageField = z.coerce.number().int().min(1).default(1);
const limitField = z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(50);

export const paginationFields = { page: pageField, limit: limitField };

export const paginationQuerySchema = z.object(paginationFields).strict();

export function paginationMeta(page, limit, total) {
  return {
    page,
    limit,
    total,
    totalPages: Math.ceil(Number(total || 0) / limit),
  };
}

export const messageCreateSchema = z
  .object({
    contractorId: uuid,
    projectId: uuid.optional(),
    subject: text(160),
    body: text(8000),
  })
  .strict();

export const messageReplySchema = z
  .object({ body: text(8000) })
  .strict();

export const notificationPreferencesSchema = z
  .object({
    inApp: z.boolean(),
    milestones: z.boolean(),
    issues: z.boolean(),
    payments: z.boolean(),
  })
  .strict();

export const reviewCreateSchema = z
  .object({
    projectId: uuid,
    // The UI sends the public profile id while selecting an eligible project.
    // The server always derives the contractor from the project itself.
    contractorId: uuid.optional(),
    rating: z.number().int().min(1).max(5),
    comment: text(4000),
  })
  .strict();

export const reviewUpdateSchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    comment: text(4000),
  })
  .strict();

export const reviewQuerySchema = z
  .object({
    status: z.enum(['pending', 'published', 'rejected']).optional(),
  })
  .strict();

export const reviewModerationSchema = z
  .object({
    decision: z.enum(['published', 'rejected']),
    reason: z.string().trim().max(2000).default(''),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.decision === 'rejected' && !value.reason) {
      context.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'A reason is required when rejecting a review',
      });
    }
  });

export const paymentConfirmationSchema = z
  .object({ note: optionalText(1000) })
  .strict();

export const userStatusSchema = z
  .object({
    status: z.enum(['active', 'suspended']),
    reason: text(1000),
  })
  .strict();

export const verificationDecisionSchema = z
  .object({
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    decision: z.enum(['approved', 'rejected', 'info_requested']),
    checklist: z.record(z.string(), z.boolean()).default({}),
    notes: optionalText(4000),
  })
  .strict()
  .superRefine((value, context) => {
    if (['rejected', 'info_requested'].includes(value.decision) && !value.notes) {
      context.addIssue({
        code: 'custom',
        path: ['notes'],
        message: 'A note is required for this decision',
      });
    }
  });

export const udyamCheckSchema = z
  .object({ checked: z.boolean() })
  .strict();

export const issueAssignSchema = z
  .object({ adminId: uuid })
  .strict();

export const issueDecisionSchema = z
  .object({
    decision: z.enum(['fix_recheck', 'part_payment', 'cancel_stage']),
    reason: text(2000),
    amount: z.number().positive().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.decision === 'part_payment' && !(value.amount > 0)) {
      context.addIssue({
        code: 'custom',
        path: ['amount'],
        message: 'A positive amount is required for a part payment decision',
      });
    }
  });

const feeRateValue = z
  .number()
  .min(0)
  .max(0.3)
  .refine((value) => Number.isFinite(value) && Math.round(value * 10000) === value * 10000, {
    message: 'Fee rate must have at most 2 decimal places as a percentage',
  });

export const SETTING_KEYS = [
  'approvalWindowDays',
  'notificationDefaults',
  'operationalNotes',
  'proposedFeeDefaults',
  'homeownerFeeRate',
  'contractorFeeRate',
];

export const settingsUpdateSchema = z
  .object({
    settings: z
      .array(
        z
          .object({
            key: z.enum(SETTING_KEYS),
            value: z.unknown(),
          })
          .strict()
      )
      .min(1)
      .max(SETTING_KEYS.length),
  })
  .strict()
  .superRefine((value, context) => {
    const keys = value.settings.map((item) => item.key);
    if (new Set(keys).size !== keys.length) {
      context.addIssue({
        code: 'custom',
        path: ['settings'],
        message: 'Each setting key may appear only once',
      });
    }
  });

export const settingValues = {
  approvalWindowDays: z.number().int().min(1).max(365),
  notificationDefaults: z
    .object({
      inApp: z.boolean(),
      milestones: z.boolean(),
      issues: z.boolean(),
      payments: z.boolean(),
    })
    .strict(),
  operationalNotes: z.string().trim().max(4000),
  proposedFeeDefaults: z
    .object({
      homeownerFeeRate: z.number().min(0).max(1),
      contractorFeeRate: z.number().min(0).max(1),
      disclosure: z.string().trim().max(500).default('Proposed terms only; display-only.'),
    })
    .strict(),
  homeownerFeeRate: feeRateValue,
  contractorFeeRate: feeRateValue,
};

export const reportQuerySchema = z
  .object({
    report: z.enum(['onboarding', 'projects', 'issues', 'payments', 'fees', 'users', 'bottlenecks']),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    ...paginationFields,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.from && value.to && value.from > value.to) {
      context.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'The end date must be after the start date',
      });
    }
  });

export const auditQuerySchema = z
  .object({
    actorId: uuid.optional(),
    action: z.string().trim().max(120).optional(),
    targetType: z.string().trim().max(120).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    ...paginationFields,
  })
  .strict();

export const userQuerySchema = z
  .object({
    role: z.enum(['admin', 'contractor', 'homeowner']).optional(),
    status: z.enum(['active', 'suspended']).optional(),
    search: z.string().trim().max(160).optional(),
    ...paginationFields,
  })
  .strict();

export const notificationQuerySchema = paginationQuerySchema;

export const resetPasswordSchema = z
  .object({
    reason: optionalText(1000),
  })
  .strict();

export const verificationQuerySchema = z
  .object({
    status: z
      .enum(['draft', 'pending', 'approved', 'rejected', 'paused'])
      .optional(),
    level: z.coerce.number().int().min(0).max(3).optional(),
  })
  .strict();

export const paymentQuerySchema = z
  .object({
    upiRef: z.string().trim().max(120).optional(),
    status: z.enum(['pending', 'initiated', 'received', 'failed', 'refunded']).optional(),
  })
  .strict();

export const feeQuerySchema = z
  .object({
    payerRole: z.enum(['admin', 'contractor', 'homeowner']).optional(),
    status: z.enum(['recorded', 'corrected']).optional(),
  })
  .strict();

export const dateRange = (from, to) => {
  const createdAt = {};
  if (from) createdAt.gte = from;
  if (to) createdAt.lte = to;
  return Object.keys(createdAt).length ? { createdAt } : {};
};
