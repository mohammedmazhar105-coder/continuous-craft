// The admin Udyam check refers to the exact number that was reviewed. Any
// change to that number, including clearing it, invalidates the check so a new
// number can never inherit an old "checked" state. A missing incoming value
// means "leave unchanged" (used by partial admin updates).
export function udyamCheckReset(existing, incoming) {
  if (!Object.hasOwn(incoming, 'udyamNumber')) return {};
  const before = (existing?.udyamNumber || '').trim();
  const after = (incoming.udyamNumber || '').trim();
  if (before === after) return {};
  return { udyamChecked: false, udyamCheckedById: null, udyamCheckedAt: null };
}
