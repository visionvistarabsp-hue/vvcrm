import { describe, expect, it } from 'vitest';
import { buildNewLeadPayload } from '@/lib/lead-form';

describe('buildNewLeadPayload', () => {
  it('posts only the seven visible lead fields', () => {
    const form = {
      name: 'Ravi',
      phone: '9876500001',
      whatsapp: '9876500002',
      email: 'ravi@example.com',
      source: 'FACEBOOK',
      campaign: 'Diwali',
      adName: 'Ad A',
      budget: '5000000',
      preferredLocation: 'Whitefield',
      projectId: 'project-1',
      propertyType: 'APARTMENT',
      requirement: '2BHK ready to move',
      priority: 'HIGH',
      notes: 'callback tomorrow',
    };

    const payload = buildNewLeadPayload(form);

    expect(payload).toEqual({
      name: 'Ravi',
      phone: '9876500001',
      whatsapp: '9876500002',
      preferredLocation: 'Whitefield',
      projectId: 'project-1',
      requirement: '2BHK ready to move',
      notes: 'callback tomorrow',
    });
  });

  it('normalizes an empty project selection to null', () => {
    const form = {
      name: 'Meera',
      phone: '9876500003',
      whatsapp: '',
      preferredLocation: 'Indiranagar',
      projectId: '',
      requirement: '3BHK',
      notes: '',
    };

    const payload = buildNewLeadPayload(form);

    expect(payload.projectId).toBeNull();
  });
});
