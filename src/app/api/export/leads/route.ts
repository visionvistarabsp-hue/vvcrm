import { NextResponse } from 'next/server';
import { withApi } from '@/lib/handlers';
import { requirePermission } from '@/lib/api';
import { exportLeads, type LeadFilters } from '@/lib/services/leads';
import { toCsv } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADER = [
  'leadNo', 'name', 'phone', 'whatsapp', 'email', 'source', 'status', 'priority',
  'budget', 'requirement', 'ownerName', 'projectName', 'nextFollowupAt', 'createdAt', 'tags',
];

export const GET = withApi(async (actor, req) => {
  requirePermission(actor.user, 'leads.export');
  const sp = req.nextUrl.searchParams;
  const filters: LeadFilters = {
    status: sp.get('status') ?? undefined,
    source: sp.get('source') ?? undefined,
    priority: sp.get('priority') ?? undefined,
    projectId: sp.get('projectId') ?? undefined,
    ownerFilter: (sp.get('owner') as LeadFilters['ownerFilter']) ?? undefined,
    ownerId: sp.get('ownerId') ?? undefined,
    duplicate: sp.get('duplicate') === 'true' ? true : undefined,
    sort: sp.get('sort') ?? undefined,
    search: sp.get('q') ?? undefined,
    from: sp.get('from') ?? undefined,
    to: sp.get('to') ?? undefined,
  };

  const rows = await exportLeads(actor, filters);
  const csv = toCsv(HEADER, rows.map((lead) => [
    lead.leadNo,
    lead.name,
    lead.phone,
    lead.whatsapp,
    lead.email,
    lead.source,
    lead.status,
    lead.priority,
    lead.budget,
    lead.requirement,
    lead.ownerName,
    lead.projectName,
    lead.nextFollowupAt?.toISOString() ?? '',
    lead.createdAt.toISOString(),
    (lead.tags ?? []).join('|'),
  ]));

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="leads.csv"',
    },
  });
});
