import { NextResponse } from 'next/server';
import { withApi } from '@/lib/handlers';
import { requirePermission } from '@/lib/api';
import { listCommissionSnapshots } from '@/lib/services/commissions';
import { toCsv } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADER = ['bookingNo', 'person', 'rule', 'baseAmount', 'amount', 'status', 'payableOn', 'createdAt'];

export const GET = withApi(async (actor, req) => {
  requirePermission(actor.user, 'commissions.manage');
  const sp = req.nextUrl.searchParams;
  const filters = {
    status: sp.get('status') ?? undefined,
    personId: sp.get('personId') ?? undefined,
  };

  const pageSize = 100;
  const rows: Awaited<ReturnType<typeof listCommissionSnapshots>>['items'] = [];
  for (let page = 1; ; page++) {
    const res = await listCommissionSnapshots(actor, { ...filters, page, pageSize });
    rows.push(...res.items);
    if (rows.length >= res.total || res.items.length === 0) break;
  }

  const csv = toCsv(HEADER, rows.map((s) => [
    s.booking?.bookingNo ?? '',
    s.personName ?? s.personId ?? '',
    s.ruleName ?? '',
    s.baseAmount ?? '',
    s.amount,
    s.status,
    s.payableOn ? new Date(s.payableOn).toISOString().slice(0, 10) : '',
    new Date(s.createdAt).toISOString(),
  ]));

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="commissions.csv"',
    },
  });
});
