import { entityIds, type PickedEntity } from '@/lib/entityPicker';

export type MeetingForm = {
  type: string;
  projectId: string;
  visitNumber: string;
  title: string;
  scheduledAt: string;
  location: string;
  notes: string;
  unitNo?: string;
};

export function buildMeetingPayload(form: MeetingForm, picked: NonNullable<PickedEntity>): Record<string, unknown> {
  const ids = entityIds(picked);
  const isVisit = form.type === 'SITE_VISIT';
  return {
    leadId: ids.leadId,
    customerId: ids.customerId,
    type: form.type,
    visitNumber: isVisit ? Number(form.visitNumber) || 1 : undefined,
    title: form.title || undefined,
    projectId: form.projectId || undefined,
    unitNo: form.unitNo || undefined,
    scheduledAt: new Date(form.scheduledAt).toISOString(),
    location: form.location || undefined,
    notes: form.notes || undefined,
  };
}
