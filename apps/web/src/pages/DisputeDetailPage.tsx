import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useCancelDispute, useDispute, useDocumentUrl, useUploadDocument } from '../hooks/useDisputes';
import { Badge } from '../components/Badge';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PageLoader, LoadingSpinner } from '../components/LoadingSpinner';
import type { DisputeDocument, DisputeHistoryEntry } from '../types';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];

const reasonLabels: Record<string, string> = {
  UNAUTHORISED_TRANSACTION: 'Unauthorised Transaction',
  DUPLICATE_CHARGE: 'Duplicate Charge',
  INCORRECT_AMOUNT: 'Incorrect Amount',
  MERCHANT_NOT_RECOGNISED: 'Merchant Not Recognised',
  SERVICE_NOT_RECEIVED: 'Service Not Received',
  OTHER: 'Other',
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function TimelineEntry({ entry }: { readonly entry: DisputeHistoryEntry }) {
  return (
    <li className="relative flex gap-4">
      <div className="flex flex-col items-center">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-100 ring-4 ring-white">
          <span className="text-xs font-bold text-indigo-600">
            {entry.actor.name.charAt(0).toUpperCase()}
          </span>
        </div>
        <div className="flex-1 w-px bg-gray-200 mt-1" />
      </div>
      <div className="pb-6 flex-1 min-w-0">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-sm font-medium text-gray-900">{entry.actor.name}</span>
          <span className="text-xs text-gray-400 capitalize">{entry.actor.role.toLowerCase()}</span>
          <span className="text-xs text-gray-400 ml-auto whitespace-nowrap">
            {new Date(entry.timestamp).toLocaleString('en-ZA')}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-gray-500">
          <span className="font-mono">{entry.fromStatus}</span>
          {' → '}
          <span className="font-mono">{entry.toStatus}</span>
        </p>
        {entry.note && (
          <p className="mt-1 text-sm text-gray-700 bg-gray-50 rounded px-3 py-2 border-l-2 border-indigo-200">
            {entry.note}
          </p>
        )}
      </div>
    </li>
  );
}

function DocumentDownloadRow({
  disputeId,
  doc,
}: {
  readonly disputeId: string;
  readonly doc: DisputeDocument;
}) {
  const [fetch, setFetch] = useState(false);
  const { data: url, isLoading } = useDocumentUrl(disputeId, doc.id, fetch);

  // Open the presigned URL in a new tab once fetched
  useEffect(() => {
    if (url && fetch) {
      window.open(url, '_blank', 'noopener,noreferrer');
      setFetch(false);
    }
  }, [url, fetch]);

  const handleDownload = () => {
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      setFetch(true);
    }
  };

  return (
    <div className="flex items-center justify-between py-2">
      <div className="flex items-center gap-3 min-w-0">
        <svg
          className="h-5 w-5 text-gray-400 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"
          />
        </svg>
        <div className="min-w-0">
          <p className="text-sm font-medium text-gray-900 truncate">{doc.filename}</p>
          <p className="text-xs text-gray-400">{formatFileSize(doc.sizeBytes)} &middot; {doc.mimeType}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={handleDownload}
        disabled={isLoading}
        className="ml-4 text-sm font-medium text-indigo-600 hover:underline disabled:opacity-50 whitespace-nowrap"
      >
        {isLoading ? 'Getting link…' : 'Download'}
      </button>
    </div>
  );
}

function UploadSection({ disputeId }: { readonly disputeId: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const upload = useUploadDocument(disputeId);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);

    if (!ALLOWED_TYPES.includes(file.type)) {
      setFileError('Only JPEG, PNG, and PDF files are allowed.');
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setFileError('File size must be 10 MB or less.');
      return;
    }

    try {
      await upload.mutateAsync(file);
      if (fileRef.current) fileRef.current.value = '';
    } catch {
      // error shown below
    }
  };

  const uploadError = (() => {
    if (!upload.error) return null;
    const e = upload.error as { response?: { data?: { detail?: string } } };
    return e.response?.data?.detail ?? 'Upload failed. Please try again.';
  })();

  return (
    <div className="rounded-lg bg-orange-50 border border-orange-200 p-5">
      <div className="flex items-start gap-3 mb-4">
        <svg
          className="h-5 w-5 text-orange-500 mt-0.5 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"
          />
        </svg>
        <div>
          <h4 className="text-sm font-semibold text-orange-800">More information required</h4>
          <p className="text-sm text-orange-700 mt-1">
            Our team has reviewed your dispute and needs supporting documentation to continue. Please
            upload relevant files (bank statements, screenshots, receipts, etc.).
          </p>
        </div>
      </div>

      <label className="block">
        <span className="sr-only">Upload supporting document</span>
        <input
          ref={fileRef}
          type="file"
          accept={ALLOWED_TYPES.join(',')}
          onChange={handleFileChange}
          disabled={upload.isPending}
          className="block w-full text-sm text-gray-600 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-indigo-600 file:text-white hover:file:bg-indigo-700 disabled:opacity-50"
        />
      </label>
      <p className="mt-1 text-xs text-gray-500">Accepted: JPEG, PNG, PDF &middot; Max 10 MB per file</p>

      {upload.isPending && (
        <div className="mt-2 flex items-center gap-2 text-sm text-gray-600">
          <LoadingSpinner size="sm" />
          Uploading…
        </div>
      )}
      {(fileError ?? uploadError) && (
        <p className="mt-2 text-sm text-red-600">{fileError ?? uploadError}</p>
      )}
      {upload.isSuccess && (
        <p className="mt-2 text-sm text-green-600">Document uploaded successfully.</p>
      )}
    </div>
  );
}

export function DisputeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [cancelOpen, setCancelOpen] = useState(false);

  const { data, isLoading, isError } = useDispute(id ?? '');
  const cancel = useCancelDispute(id ?? '');

  if (!id) return <Navigate to="/disputes" replace />;
  if (isLoading) return <PageLoader />;
  if (isError || !data) {
    return (
      <div className="rounded-lg bg-red-50 border border-red-200 p-6">
        <p className="text-sm text-red-700">Failed to load dispute. Please go back and try again.</p>
        <Link to="/disputes" className="mt-2 inline-block text-sm text-indigo-600 hover:underline">
          Back to Disputes
        </Link>
      </div>
    );
  }

  const { dispute, history, documents } = data;
  const canCancel = dispute.status === 'PENDING';
  const needsMoreInfo = dispute.status === 'MORE_INFO_REQUESTED';

  const handleCancel = () => {
    cancel.mutate(undefined, {
      onSuccess: () => setCancelOpen(false),
    });
  };

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Breadcrumb */}
      <Link to="/disputes" className="text-sm text-gray-500 hover:text-gray-900">
        ← Disputes
      </Link>

      {/* Header */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-xl font-bold text-gray-900">Dispute</h1>
              <Badge status={dispute.status} />
            </div>
            <p className="mt-1 text-xs font-mono text-gray-400">{dispute.id}</p>
          </div>
          {canCancel && (
            <button
              type="button"
              onClick={() => setCancelOpen(true)}
              className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50"
            >
              Cancel Dispute
            </button>
          )}
        </div>

        <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-gray-500">Reason</dt>
            <dd className="font-medium text-gray-900 mt-0.5">
              {reasonLabels[dispute.reason] ?? dispute.reason}
            </dd>
          </div>
          <div>
            <dt className="text-gray-500">Opened</dt>
            <dd className="font-medium text-gray-900 mt-0.5">
              {new Date(dispute.createdAt).toLocaleDateString('en-ZA', {
                day: '2-digit',
                month: 'long',
                year: 'numeric',
              })}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-gray-500">Description</dt>
            <dd className="font-medium text-gray-900 mt-0.5">{dispute.description}</dd>
          </div>
          {dispute.agentNote && (
            <div className="sm:col-span-2">
              <dt className="text-gray-500">Agent note</dt>
              <dd className="mt-0.5 rounded-md bg-blue-50 border border-blue-200 px-3 py-2 text-sm text-blue-800">
                {dispute.agentNote}
              </dd>
            </div>
          )}
        </dl>

        {/* Transaction link */}
        <div className="mt-5 pt-5 border-t border-gray-100">
          <Link
            to={`/transactions/${dispute.transactionId}`}
            className="text-sm font-medium text-indigo-600 hover:underline"
          >
            View linked transaction →
          </Link>
        </div>
      </div>

      {/* More info upload */}
      {needsMoreInfo && <UploadSection disputeId={id} />}

      {/* Documents */}
      {documents.length > 0 && (
        <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
          <h2 className="text-base font-semibold text-gray-900 mb-4">
            Supporting Documents ({documents.length})
          </h2>
          <ul className="divide-y divide-gray-100">
            {documents.map((doc) => (
              <li key={doc.id}>
                <DocumentDownloadRow disputeId={id} doc={doc} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Timeline */}
      {history.length > 0 && (
        <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
          <h2 className="text-base font-semibold text-gray-900 mb-5">Activity Timeline</h2>
          <ul className="space-y-0">
            {history.map((entry) => (
              <TimelineEntry key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>
      )}

      {/* Cancel confirm dialog */}
      <ConfirmDialog
        open={cancelOpen}
        title="Cancel this dispute?"
        description="This action cannot be undone. Your dispute will be marked as cancelled and no further action will be taken."
        confirmLabel={cancel.isPending ? 'Cancelling…' : 'Yes, cancel dispute'}
        dangerous
        onConfirm={handleCancel}
        onCancel={() => setCancelOpen(false)}
      />
    </div>
  );
}
