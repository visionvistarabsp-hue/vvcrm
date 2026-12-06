'use client';

import { useMemo, useRef, useState } from 'react';
import { Badge, Button, Card, CardHeader, EmptyState, Field, Select, Spinner, StatusBadge, Table } from '@/components/ui';
import { ApiErrorView, fetcher, useApi } from '@/lib/fetcher';
import { DOCUMENT_TYPES } from '@/lib/constants';

type CustomerDocument = {
  id: string;
  title: string | null;
  fileName: string;
  documentType: string;
  verificationStatus: string;
  size: number;
  createdAt: string;
};

type Props = {
  customerId: string;
  onChanged?: () => void;
};

const PAGE_SIZE = 10;

export default function CustomerDocumentsPanel({ customerId, onChanged }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [page, setPage] = useState(1);
  const [documentType, setDocumentType] = useState<string>(DOCUMENT_TYPES[0]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useMemo(
    () => `/api/documents?customerId=${encodeURIComponent(customerId)}&page=${page}&pageSize=${PAGE_SIZE}`,
    [customerId, page],
  );
  const { data, error, loading, reload } = useApi<{ items: CustomerDocument[]; total: number }>(
    query,
    { deps: [query] },
  );

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const body = new FormData();
    body.append('file', file);
    body.append('customerId', customerId);
    body.append('documentType', documentType);
    body.append('title', file.name.replace(/\.[^.]+$/, ''));

    setUploading(true);
    setUploadError(null);
    try {
      await fetcher('/api/documents', { method: 'POST', body });
      setPage(1);
      await reload();
      onChanged?.();
    } catch (err) {
      setUploadError((err as Error).message);
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  const openDocument = async (id: string) => {
    setActionError(null);
    try {
      const { url } = await fetcher<{ url: string }>(`/api/documents/${id}?mode=url`);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Customer documents"
        subtitle={`${data?.total ?? 0} document${data?.total === 1 ? '' : 's'} stored with this customer`}
        action={
          <>
            <input ref={fileInput} type="file" className="hidden" onChange={(event) => void upload(event)} />
            <Button onClick={() => fileInput.current?.click()} loading={uploading}>
              Upload document
            </Button>
          </>
        }
      />

      <div className="space-y-3 px-4 pb-4">
        <div className="max-w-xs">
          <Field label="Document type">
            <Select value={documentType} onChange={(event) => setDocumentType(event.target.value)}>
              {DOCUMENT_TYPES.map((type) => (
                <option key={type} value={type}>{type.replace(/_/g, ' ')}</option>
              ))}
            </Select>
          </Field>
        </div>

        {uploadError && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{uploadError}</p>}
        {actionError && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{actionError}</p>}
        {error && <ApiErrorView error={error} onRetry={reload} />}
        {loading && !data && <div className="flex justify-center py-6"><Spinner /></div>}

        {data && (
          <>
            {data.items.length === 0 ? (
              <EmptyState title="No documents yet" subtitle="Upload this customer's KYC, agreement, or other files here." />
            ) : (
              <div className="overflow-x-auto">
                <Table head={['Document', 'Type', 'Status', 'Size', 'Uploaded', '']}>
                  {data.items.map((doc) => (
                    <tr key={doc.id}>
                      <td className="td">
                        <p className="font-medium text-ink">{doc.title || doc.fileName}</p>
                        <p className="text-xs text-ink-faint">{doc.fileName}</p>
                      </td>
                      <td className="td"><Badge tone="purple">{doc.documentType.replace(/_/g, ' ')}</Badge></td>
                      <td className="td"><StatusBadge status={doc.verificationStatus} /></td>
                      <td className="td text-ink-muted">{(doc.size / 1024).toFixed(0)} KB</td>
                      <td className="td text-ink-muted">{new Date(doc.createdAt).toLocaleDateString('en-IN')}</td>
                      <td className="td">
                        <Button variant="secondary" className="!py-1" onClick={() => void openDocument(doc.id)}>
                          Open
                        </Button>
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
            {data.total > PAGE_SIZE && (
              <div className="flex items-center justify-between gap-3 text-sm text-ink-muted">
                <span>Page {page} of {Math.ceil(data.total / PAGE_SIZE)}</span>
                <div className="flex gap-2">
                  <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</Button>
                  <Button
                    variant="secondary"
                    disabled={page >= Math.ceil(data.total / PAGE_SIZE)}
                    onClick={() => setPage((current) => current + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
