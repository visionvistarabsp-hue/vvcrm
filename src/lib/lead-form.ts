export type NewLeadFormState = {
  name: string;
  phone: string;
  whatsapp: string;
  preferredLocation: string;
  projectId: string;
  requirement: string;
  notes: string;
};

export function buildNewLeadPayload(form: NewLeadFormState) {
  return {
    name: form.name,
    phone: form.phone,
    whatsapp: form.whatsapp,
    preferredLocation: form.preferredLocation,
    projectId: form.projectId || null,
    requirement: form.requirement,
    notes: form.notes,
  };
}
