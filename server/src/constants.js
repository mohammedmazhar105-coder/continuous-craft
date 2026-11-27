export const APPROVAL_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'paused'];

export const CONTRACTOR_PRIVATE_FIELDS = [
  'phone',
  'upiId',
  'udyamNumber',
  'idProofUrl',
  'references',
  'adminNotes',
];

export const CONTRACTOR_PUBLIC_FIELDS = [
  'businessName',
  'areasServed',
  'specialities',
  'yearsWorking',
  'teamSize',
];

export const PACKAGE_PUBLIC_FIELDS = [
  'name',
  'category',
  'level',
  'materials',
  'exclusions',
  'warranty',
  'priceBasis',
  'amount',
];

export const PHOTO_PUBLIC_FIELDS = ['url', 'caption', 'kind', 'mimeType', 'size'];

export const SNAPSHOT_FIELDS = {
  contractor: CONTRACTOR_PUBLIC_FIELDS,
  package: PACKAGE_PUBLIC_FIELDS,
  photo: PHOTO_PUBLIC_FIELDS,
  quote: [
    'briefId',
    'contractorId',
    'scopeVersionId',
    'packageId',
    'packageLevel',
    'amount',
    'labourCost',
    'materialCost',
    'scope',
    'lineItems',
    'materialBrand',
    'materialSpecification',
    'plywoodGrade',
    'laminateSpecification',
    'hardwareSpecification',
    'warranty',
    'estimatedDuration',
    'proposedStages',
    'exclusions',
    'notes',
    'validUntil',
  ],
};

export const APPROVAL_MODELS = {
  contractor: 'contractorProfile',
  package: 'package',
  photo: 'portfolioItem',
  quote: 'quote',
};
