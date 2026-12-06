import { withApi } from '@/lib/handlers';
import { ApiError } from '@/lib/api';
import { globalSearch, searchUnits, type GlobalSearchScope } from '@/lib/services/search';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withApi(async (actor, req) => {
  const sp = req.nextUrl.searchParams;
  const term = sp.get('q') ?? '';
  const scope = sp.get('scope') ?? 'all';
  if (scope === 'units') {
    return { units: await searchUnits(actor, term, sp.get('projectId') ?? undefined) };
  }
  const scopes = ['all', 'people', 'leads', 'customers', 'bookings', 'documents', 'projects'] as const;
  if (!scopes.some((validScope) => validScope === scope)) {
    throw new ApiError(400, 'Invalid search scope', 'VALIDATION');
  }
  const searchScope = scope as GlobalSearchScope;
  const requestedLimit = Number(sp.get('limit') ?? 5);
  const limit = Number.isSafeInteger(requestedLimit) ? Math.min(20, Math.max(1, requestedLimit)) : 5;
  const results = await globalSearch(actor, term, limit, searchScope);
  switch (searchScope) {
    case 'all':
      return results;
    case 'people':
      return { leads: results.leads, customers: results.customers };
    case 'leads':
      return { leads: results.leads };
    case 'customers':
      return { customers: results.customers };
    case 'bookings':
      return { bookings: results.bookings };
    case 'documents':
      return { documents: results.documents };
    case 'projects':
      return { projects: results.projects };
  }
});