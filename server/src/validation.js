import { z } from 'zod';
import {
  normalizeIndianMobile,
  validateEmail,
  validateIndianMobile,
  validatePincode,
  validateUdyamNumber,
  validateUpiId,
} from '../../shared/validation.js';

const cleanString = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((value) => value.length > 0, 'Must not be empty');

const optionalString = (max = 2000) => z.string().trim().max(max).optional().default('');

const requiredMobile = z
  .string()
  .trim()
  .superRefine((value, context) => {
    const message = validateIndianMobile(value);
    if (message) context.addIssue({ code: 'custom', message });
  })
  .transform((value) => normalizeIndianMobile(value));

const optionalMobile = (max = 40) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .superRefine((value, context) => {
      const message = validateIndianMobile(value, { required: false });
      if (message) context.addIssue({ code: 'custom', message });
    })
    .transform((value) => (value ? normalizeIndianMobile(value) : value));

const optionalUpi = (max = 120) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .superRefine((value, context) => {
      const message = validateUpiId(value, { required: false });
      if (message) context.addIssue({ code: 'custom', message });
    });

const optionalUdyam = (max = 80) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .superRefine((value, context) => {
      const message = validateUdyamNumber(value, { required: false });
      if (message) context.addIssue({ code: 'custom', message });
    });

const emailAddress = z
  .string()
  .trim()
  .toLowerCase()
  .superRefine((value, context) => {
    const message = validateEmail(value);
    if (message) context.addIssue({ code: 'custom', message });
  });

// No current form collects a PIN code, but the shared rule is exposed here so
// any future delivery-address field uses exactly the same 6-digit check.
export const pincodeSchema = z
  .string()
  .trim()
  .superRefine((value, context) => {
    const message = validatePincode(value);
    if (message) context.addIssue({ code: 'custom', message });
  });

// Zod 4 applies .default() even when the wrapper is later marked .optional().
// Partial update schemas must not inject create-time defaults for omitted keys,
// so unwrap only plain defaults. Other wrappers (optional checks, transforms)
// must keep their refinements, so do not unwrap them.
const optionalWithoutDefault = (schema) => {
  const isDefault = schema?.constructor?.name === 'ZodDefault';
  if (isDefault && typeof schema.unwrap === 'function') {
    return schema.unwrap().optional();
  }
  return schema.optional();
};

const stringList = z.array(z.string().trim().min(1).max(200)).max(50).default([]);
const requiredStringList = z.array(z.string().trim().min(1).max(200)).min(1).max(50).default([]);

const id = z.string().uuid('Invalid id');

export const loginSchema = z
  .object({
    email: emailAddress,
    password: z.string().min(1),
  })
  .strict();

const contractorBase = {
  businessName: cleanString(160),
  areasServed: stringList,
  specialities: stringList,
  yearsWorking: z.number().int().min(0).max(80).default(0),
  teamSize: z.number().int().min(0).max(500).default(0),
  verificationLevel: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).default(0),
  status: z.enum(['inactive', 'active']).default('inactive'),
  phone: optionalMobile(40),
  upiId: optionalUpi(120),
  udyamNumber: optionalUdyam(80),
  idProofUrl: optionalString(300),
  references: stringList,
  adminNotes: optionalString(4000),
  saveAsDraft: z.boolean().default(false),
};

export const contractorCreateSchema = z.object(contractorBase).strict();

export const contractorUpdateSchema = z
  .object(Object.fromEntries(Object.entries(contractorBase).map(([key, value]) => [key, optionalWithoutDefault(value)])))
  .strict();

export const contractorSelfSchema = z
  .object({
    businessName: cleanString(160),
    areasServed: stringList,
    specialities: stringList,
    yearsWorking: z.number().int().min(0).max(80).default(0),
    teamSize: z.number().int().min(0).max(500).default(0),
    phone: optionalMobile(40),
    upiId: optionalUpi(120),
    udyamNumber: optionalUdyam(80),
    references: stringList,
    saveAsDraft: z.boolean().default(false),
  })
  .strict();

export const contractorUserSchema = z
  .object({
    contractorId: id,
    email: emailAddress,
    password: z.string().min(8).max(200),
    name: optionalString(120),
  })
  .strict();

export const packageSchema = z
  .object({
    contractor: id,
    name: cleanString(160),
    category: cleanString(120),
    level: z.enum(['basic', 'standard', 'premium']),
    materials: stringList,
    exclusions: stringList,
    warranty: optionalString(300),
    priceBasis: optionalString(300),
    amount: z.number().min(0).default(0),
    saveAsDraft: z.boolean().default(false),
  })
  .strict();

export const packageSelfSchema = packageSchema.omit({ contractor: true });

export const photoUploadSchema = z
  .object({
    kind: z.enum(['portfolio', 'material', 'proof', 'id']).default('portfolio'),
    caption: optionalString(300),
  })
  .strict();

export const decisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject', 'pause', 'resume']),
    reason: z.string().trim().max(1000).default(''),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.decision === 'reject' && !value.reason) {
      context.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'A rejection reason is required',
      });
    }
  });

export const paymentSchema = z
  .object({
    milestoneId: id,
    amount: z.number().positive(),
    upiRef: cleanString(120),
  })
  .strict();

// ---------------------------------------------------------------------------
// Phase 4: briefs, scope checks, quotes and agreements
// ---------------------------------------------------------------------------

export const registerSchema = z
  .object({
    name: cleanString(120),
    email: emailAddress,
    password: z.string().min(8).max(200),
    phone: requiredMobile,
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).max(200),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.currentPassword === value.newPassword) {
      context.addIssue({
        code: 'custom',
        path: ['newPassword'],
        message: 'The new password must be different from the current password',
      });
    }
  });

const startOfToday = () => {
  const value = new Date();
  value.setHours(0, 0, 0, 0);
  return value;
};

export const briefSchema = z
  .object({
    homeownerName: cleanString(120),
    phone: requiredMobile,
    title: cleanString(160),
    description: cleanString(5000),
    location: cleanString(160),
    areaSqft: z.number().int().positive().max(100000),
    propertyType: z.enum(['apartment', 'independent_house', 'villa', 'other']),
    flatSize: cleanString(80),
    bedrooms: z.number().int().min(0).max(20),
    projectType: z.enum([
      'full_home_interiors',
      'modular_kitchen',
      'wardrobes',
      'living_room',
      'false_ceiling',
      'painting',
      'other',
    ]),
    requiredWork: requiredStringList,
    budgetMin: z.number().min(0),
    budgetMax: z.number().min(0),
    preferredPackage: z.enum(['basic', 'standard', 'premium']),
    expectedStart: z.coerce.date(),
    additionalRequirements: optionalString(5000),
    saveAsDraft: z.boolean().default(false),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.budgetMax < value.budgetMin) {
      context.addIssue({
        code: 'custom',
        path: ['budgetMax'],
        message: 'Maximum budget must be at least the minimum budget',
      });
    }
    if (value.expectedStart < startOfToday()) {
      context.addIssue({
        code: 'custom',
        path: ['expectedStart'],
        message: 'Expected start date must not be in the past',
      });
    }
  });

export const briefCloseSchema = z
  .object({ confirm: z.boolean().default(false) })
  .strict();

export const briefPhotoUploadSchema = z
  .object({ caption: optionalString(300) })
  .strict();

export const scopeVersionSchema = z
  .object({
    status: z.enum(['incomplete', 'under_review', 'ready']),
    contactMethod: z.enum(['visit', 'call', 'other']).default('call'),
    contactAt: z.coerce.date().optional().nullable(),
    measurements: z
      .array(
        z.object({
          room: cleanString(100),
          measurement: cleanString(160),
          notes: optionalString(400),
        })
      )
      .max(50)
      .default([]),
    roomRequirements: z
      .array(
        z.object({
          room: cleanString(100),
          requirement: cleanString(500),
        })
      )
      .max(50)
      .default([]),
    includedWork: stringList,
    excludedWork: stringList,
    materialExpectations: stringList,
    notes: optionalString(5000),
  })
  .strict();

export const inviteSchema = z
  .object({
    contractorIds: z.array(id).min(1).max(3),
    scopeVersionId: id,
  })
  .strict();

const quoteLineItem = z
  .object({
    description: cleanString(300),
    quantity: z.number().min(0).optional(),
    unit: optionalString(40),
    amount: z.number().min(0).default(0),
  })
  .strict();

const quoteStage = z
  .object({
    name: cleanString(120),
    sequence: z.number().int().positive(),
    amount: z.number().min(0),
    description: optionalString(500),
  })
  .strict();

export const quoteSchema = z
  .object({
    scopeVersionId: id,
    packageId: id.optional().nullable(),
    packageLevel: z.enum(['basic', 'standard', 'premium']).optional().nullable(),
    scope: cleanString(5000),
    lineItems: z.array(quoteLineItem).max(100).default([]),
    materialBrand: optionalString(200),
    materialSpecification: optionalString(1000),
    plywoodGrade: optionalString(200),
    laminateSpecification: optionalString(200),
    hardwareSpecification: optionalString(200),
    warranty: optionalString(1000),
    labourCost: z.number().min(0),
    materialCost: z.number().min(0),
    totalAmount: z.number().min(0),
    estimatedDuration: optionalString(160),
    proposedStages: z.array(quoteStage).min(1).max(20),
    exclusions: stringList,
    notes: optionalString(5000),
    validUntil: z.coerce.date(),
    saveAsDraft: z.boolean().default(false),
  })
  .strict()
  .superRefine((value, context) => {
    if (Math.abs(value.totalAmount - (value.labourCost + value.materialCost)) > 0.01) {
      context.addIssue({
        code: 'custom',
        path: ['totalAmount'],
        message: 'Total must equal labour cost plus material cost',
      });
    }
    const stages = [...value.proposedStages].sort((a, b) => a.sequence - b.sequence);
    const stageTotal = stages.reduce((sum, stage) => sum + stage.amount, 0);
    if (stages.length && Math.abs(stageTotal - value.totalAmount) > 0.01) {
      context.addIssue({
        code: 'custom',
        path: ['proposedStages'],
        message: 'Stage amounts must add up to the total quotation amount',
      });
    }
    if (stages.some((stage, index) => stage.sequence !== index + 1)) {
      context.addIssue({
        code: 'custom',
        path: ['proposedStages'],
        message: 'Quote stage sequence numbers must be unique and sequential starting at 1',
      });
    }
    if (value.validUntil <= new Date()) {
      context.addIssue({
        code: 'custom',
        path: ['validUntil'],
        message: 'Quotation validity date must be in the future',
      });
    }
  });

export const clarificationSchema = z
  .object({ message: cleanString(2000) })
  .strict();

export const clarificationResponseSchema = z
  .object({ response: cleanString(2000) })
  .strict();

export const replaceInvitationSchema = z
  .object({ contractorId: id })
  .strict();

export const agreementActionSchema = z
  .object({
    action: z.enum(['accept', 'cancel']),
    reason: optionalString(1000),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.action === 'cancel' && !value.reason) {
      context.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'A cancellation reason is required',
      });
    }
  });

const amendmentFeeRate = z
  .number()
  .min(0)
  .max(0.3)
  .refine((value) => Number.isFinite(value) && Math.round(value * 10000) === value * 10000, {
    message: 'Fee rate must have at most 2 decimal places as a percentage',
  });

export const agreementAmendmentSchema = z
  .object({
    reason: cleanString(1000),
    timeline: optionalWithoutDefault(cleanString(160)),
    warranty: optionalWithoutDefault(optionalString(1000)),
    cancellationConditions: optionalWithoutDefault(optionalString(2000)),
    issueResolution: optionalWithoutDefault(optionalString(2000)),
    paymentTerms: optionalWithoutDefault(optionalString(2000)),
    feeTerms: optionalWithoutDefault(optionalString(2000)),
    homeownerFeeRate: amendmentFeeRate.optional(),
    contractorFeeRate: amendmentFeeRate.optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Phase 5: project delivery, milestone proof, issues and legacy payment schemas
// ---------------------------------------------------------------------------

export const projectStatusSchema = z
  .object({
    status: z.enum(['planning', 'active', 'paused', 'completed', 'cancelled']),
    reason: optionalString(1000),
  })
  .strict();

export const milestoneActionSchema = z
  .object({ reason: optionalString(1000) })
  .strict();

export const milestoneProofUploadSchema = z
  .object({ caption: optionalString(300) })
  .strict();

export const issueCreateSchema = z
  .object({
    title: cleanString(160),
    description: cleanString(4000),
    milestoneId: id.optional(),
  })
  .strict();

export const issueResolutionSchema = z
  .object({
    status: z.enum(['in_progress', 'resolved', 'closed']),
    resolution: optionalString(2000),
  })
  .strict()
  .superRefine((value, context) => {
    if (['resolved', 'closed'].includes(value.status) && !value.resolution) {
      context.addIssue({
        code: 'custom',
        path: ['resolution'],
        message: 'A resolution is required',
      });
    }
  });

// Legacy payment recording never moves money itself. The homeowner must confirm
// that the proposed fee terms shown in the UI were disclosed before recording.
export const paymentRecordSchema = paymentSchema.extend({
  feeAcknowledged: z.literal(true, {
    error: 'Confirm the disclosed fee terms before recording a payment',
  }),
});

export const feeCorrectionSchema = z
  .object({
    amount: z.number().nonnegative(),
    reason: cleanString(1000),
  })
  .strict();
