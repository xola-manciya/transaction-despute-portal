import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import {
  useAssignDispute,
  useRequestMoreInfo,
  useUpdateDisputeStatus,
} from '../../hooks/agent/useAgentActions';
import { useAgentDispute } from '../../hooks/agent/useAgentDispute';
import { apiClient } from '../../lib/api-client';
import { useAuthStore } from '../../store/auth.store';

const REASON_LABELS: Record<string, string> = {
  UNAUTHORISED_TRANSACTION: 'Unauthorised Transaction',
  DUPLICATE_CHARGE: 'Duplicate Charge',
  INCORRECT_AMOUNT: 'Incorrect Amount',
  MERCHANT_NOT_RECOGNISED: 'Merchant Not Recognised',
  SERVICE_NOT_RECEIVED: 'Service Not Received',
  OTHER: 'Other',
};

function formatCurrency(amount: number) {
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(amount);
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('en-ZA', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-ZA', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function MimeTypeBadge({ mimeType }: { mimeType: string }) {
  const isPdf = mimeType === 'application/pdf';
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ${
        isPdf ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'
      }`}
    >
      {isPdf ? 'PDF' : 'Image'}
    </span>
  );
}

type ActionPanel =
  | 'none'
  | 'request-info'
  | 'confirm-resolve'
  | 'confirm-reject';

function getApiErrorMessage(error: unknown): string {
  if (
    error !== null &&
    typeof error === 'object' &&
    'response' in error &&
    error.response !== null &&
    typeof error.response === 'object' &&
    'data' in error.response &&
    error.response.data !== null &&
    typeof error.response.data === 'object' &&
    'detail' in error.response.data &&
    typeof error.response.data.detail === 'string'
  ) {
    return error.response.data.detail;
  }
  if (error instanceof Error) return error.message;
  return 'An unexpected error occurred.';
}

export function DisputeReviewPage() {
  const { id } = useParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const disputeId = id ?? '';

  const { data, isLoading, isError, error: fetchError } = useAgentDispute(disputeId);

  const assignMutation = useAssignDispute();
  const updateStatusMutation = useUpdateDisputeStatus();
  const requestInfoMutation = useRequestMoreInfo();

  const [activePanel, setActivePanel] = useState<ActionPanel>('none');
  const [requestInfoMessage, setRequestInfoMessage] = useState('');
  const [resolveComment, setResolveComment] = useState('');
  const [rejectComment, setRejectComment] = useState('');
  const [viewingDocId, setViewingDocId] = useState<string | null>(null);

  const openDocument = async (docId: string) => {
    setViewingDocId(docId);
    try {
      // List all docs then find the presigned URL for this doc
      const { data: listData } = await apiClient.get<{ data: Array<{ id: string; url: string }> }>(
        `/api/v1/disputes/${disputeId}/documents`,
      );
      const urlData = listData.data.find((d) => d.id === docId);
      if (urlData?.url) window.open(urlData.url, '_blank', 'noopener,noreferrer');
    } catch {
      // silently fail — the button will reset
    } finally {
      setViewingDocId(null);
    }
  };

  if (!disputeId) {
    return <p className="text-sm text-red-600">Invalid dispute ID.</p>;
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-slate-800" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3">
        <p className="text-sm text-red-700">
          Failed to load dispute: {getApiErrorMessage(fetchError)}
        </p>
        <Link to="/agent/queue" className="mt-2 inline-block text-sm text-red-700 underline">
          Back to queue
        </Link>
      </div>
    );
  }

  // API returns a flat object — dispute fields are at the top level
  const dispute = data;
  const { history, documents } = data;
  const status = dispute.status;
  const isMyDispute =
    user?.role === 'ADMIN' ||
    (dispute.agentId !== null && dispute.agentId === user?.id);
  const isClosed = status === 'RESOLVED' || status === 'REJECTED' || status === 'CANCELLED';

  return (
    <div>
      {/* Back link */}
      <div className="mb-4">
        <Link
          to="/agent/queue"
          className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 transition-colors"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          Back to queue
        </Link>
      </div>

      {/* Page header */}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold text-slate-900">Dispute Review</h1>
        <Badge status={status} />
      </div>

      {/* Three-column layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">

        {/* ── Left panel: Dispute info ── */}
        <div className="space-y-5">
          {/* Dispute details */}
          <section className="rounded-lg border border-slate-200 bg-white px-5 py-4">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Dispute Details
            </h2>
            <dl className="space-y-2.5 text-sm">
              <div>
                <dt className="text-xs text-slate-500">ID</dt>
                <dd className="font-mono text-xs text-slate-800 break-all">{dispute.id}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Reason</dt>
                <dd className="font-medium text-slate-900">
                  {REASON_LABELS[dispute.reason] ?? dispute.reason}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Opened</dt>
                <dd className="text-slate-700">{formatDate(dispute.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Last updated</dt>
                <dd className="text-slate-700">{formatDateTime(dispute.updatedAt)}</dd>
              </div>
              {dispute.agentId && (
                <div>
                  <dt className="text-xs text-slate-500">Assigned to</dt>
                  <dd className="text-slate-700 font-mono text-xs">{dispute.agentId.slice(0, 8)}…</dd>
                </div>
              )}
            </dl>
          </section>

          {/* Customer info */}
          <section className="rounded-lg border border-slate-200 bg-white px-5 py-4">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Customer
            </h2>
            <dl className="space-y-2.5 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Name</dt>
                <dd className="font-medium text-slate-900">{dispute.customer.name}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Email</dt>
                <dd className="text-slate-700">{dispute.customer.email}</dd>
              </div>
            </dl>
          </section>

          {/* Transaction info */}
          <section className="rounded-lg border border-slate-200 bg-white px-5 py-4">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Transaction
            </h2>
            <dl className="space-y-2.5 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Merchant</dt>
                <dd className="font-medium text-slate-900">{dispute.transaction.merchant}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Amount</dt>
                <dd className="text-slate-900 font-semibold">
                  {formatCurrency(parseFloat(dispute.transaction.amount))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Type</dt>
                <dd className="text-slate-700">{dispute.transaction.type}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Date</dt>
                <dd className="text-slate-700">{formatDate(dispute.transaction.date)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Reference</dt>
                <dd className="font-mono text-xs text-slate-700 break-all">
                  {dispute.transaction.reference}
                </dd>
              </div>
            </dl>
          </section>
        </div>

        {/* ── Center panel: Description + History + Documents ── */}
        <div className="space-y-5">
          {/* Customer description */}
          <section className="rounded-lg border border-slate-200 bg-white px-5 py-4">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Customer Description
            </h2>
            <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
              {dispute.description}
            </p>
            {dispute.agentNote && (
              <div className="mt-3 rounded bg-slate-50 border border-slate-200 px-3 py-2">
                <p className="text-xs font-medium text-slate-500 mb-1">Last agent note</p>
                <p className="text-sm text-slate-700">{dispute.agentNote}</p>
              </div>
            )}
          </section>

          {/* History timeline */}
          <section className="rounded-lg border border-slate-200 bg-white px-5 py-4">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Activity Timeline
            </h2>
            {history.length === 0 ? (
              <p className="text-sm text-slate-400">No history yet.</p>
            ) : (
              <ol className="relative border-l border-slate-200 ml-3 space-y-5">
                {history.map((entry) => (
                  <li key={entry.id} className="ml-4">
                    <div className="absolute -left-1.5 mt-1 h-3 w-3 rounded-full border-2 border-slate-300 bg-white" />
                    <div>
                      <p className="text-xs text-slate-500">{formatDateTime(entry.timestamp)}</p>
                      <p className="mt-0.5 text-sm font-medium text-slate-800">
                        <span className="text-slate-500">{entry.actor.name}</span>
                        {' · '}
                        <Badge status={entry.fromStatus} />
                        {' → '}
                        <Badge status={entry.toStatus} />
                      </p>
                      {entry.note && (
                        <p className="mt-1 text-sm text-slate-600 italic">&ldquo;{entry.note}&rdquo;</p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Documents */}
          <section className="rounded-lg border border-slate-200 bg-white px-5 py-4">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Supporting Documents
            </h2>
            {status === 'PENDING' || documents.length === 0 ? (
              <p className="text-sm text-slate-400">
                {status === 'PENDING'
                  ? 'No documents uploaded yet.'
                  : 'No documents attached to this dispute.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {documents.map((doc) => (
                  <li
                    key={doc.id}
                    className="flex items-center justify-between gap-3 rounded border border-slate-100 bg-slate-50 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <MimeTypeBadge mimeType={doc.contentType} />
                        <p className="text-sm font-medium text-slate-800 truncate">
                          {doc.filename}
                        </p>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {formatBytes(doc.sizeBytes)} · {formatDate(doc.createdAt)}
                      </p>
                    </div>
                    <button
                      onClick={() => void openDocument(doc.id)}
                      disabled={viewingDocId === doc.id}
                      className="shrink-0 rounded bg-slate-800 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-60 transition-colors"
                    >
                      {viewingDocId === doc.id ? '…' : 'View'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* ── Right panel: Actions ── */}
        <div>
          <section className="rounded-lg border border-slate-200 bg-white px-5 py-4 sticky top-6">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Actions
            </h2>

            {/* Case closed */}
            {isClosed && (
              <div className="rounded-lg bg-slate-100 border border-slate-200 px-4 py-6 text-center">
                <p className="text-sm font-semibold text-slate-700">Case Closed</p>
                <p className="mt-1 text-xs text-slate-500">
                  This dispute has been {status === 'RESOLVED' ? 'resolved' : status === 'REJECTED' ? 'rejected' : 'cancelled'}.
                </p>
                <Badge status={status} />
              </div>
            )}

            {/* PENDING: Assign to Me */}
            {status === 'PENDING' && (
              <div className="space-y-3">
                <p className="text-sm text-slate-600">
                  This dispute is unassigned and awaiting review.
                </p>
                <button
                  onClick={() => assignMutation.mutate(disputeId)}
                  disabled={assignMutation.isPending}
                  className="w-full rounded-lg bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-60 transition-colors"
                >
                  {assignMutation.isPending ? 'Assigning…' : 'Assign to Me'}
                </button>
                {assignMutation.isError && (
                  <p className="text-xs text-red-600">{getApiErrorMessage(assignMutation.error)}</p>
                )}
              </div>
            )}

            {/* UNDER_REVIEW: main actions */}
            {status === 'UNDER_REVIEW' && isMyDispute && activePanel === 'none' && (
              <div className="space-y-2">
                <button
                  onClick={() => setActivePanel('request-info')}
                  className="w-full rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors text-left"
                >
                  Request More Info
                </button>
                <button
                  onClick={() => setActivePanel('confirm-resolve')}
                  className="w-full rounded-lg bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-700 transition-colors"
                >
                  Resolve Dispute
                </button>
                <button
                  onClick={() => setActivePanel('confirm-reject')}
                  className="w-full rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 transition-colors"
                >
                  Reject Dispute
                </button>
              </div>
            )}

            {/* UNDER_REVIEW: not assigned to me */}
            {status === 'UNDER_REVIEW' && !isMyDispute && (
              <p className="text-sm text-slate-500">
                This dispute is assigned to another agent. Only the assigned agent or an admin can
                take action.
              </p>
            )}

            {/* Request More Info form */}
            {status === 'UNDER_REVIEW' && activePanel === 'request-info' && (
              <div className="space-y-3">
                <p className="text-sm font-medium text-slate-700">Request more information</p>
                <textarea
                  value={requestInfoMessage}
                  onChange={(e) => setRequestInfoMessage(e.target.value)}
                  rows={4}
                  placeholder="Describe what documents or information you need from the customer…"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 resize-none"
                />
                {requestInfoMutation.isError && (
                  <p className="text-xs text-red-600">
                    {getApiErrorMessage(requestInfoMutation.error)}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setActivePanel('none');
                      setRequestInfoMessage('');
                    }}
                    className="flex-1 rounded border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      if (!requestInfoMessage.trim()) return;
                      requestInfoMutation.mutate(
                        { disputeId, message: requestInfoMessage },
                        {
                          onSuccess: () => {
                            setActivePanel('none');
                            setRequestInfoMessage('');
                          },
                        },
                      );
                    }}
                    disabled={!requestInfoMessage.trim() || requestInfoMutation.isPending}
                    className="flex-1 rounded-lg bg-orange-500 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60 transition-colors"
                  >
                    {requestInfoMutation.isPending ? 'Sending…' : 'Send Request'}
                  </button>
                </div>
              </div>
            )}

            {/* Resolve confirmation */}
            {status === 'UNDER_REVIEW' && activePanel === 'confirm-resolve' && (
              <div className="space-y-3">
                <p className="text-sm font-medium text-slate-700">Confirm: Resolve Dispute</p>
                <p className="text-xs text-slate-500">
                  Resolving in favour of the customer. Add an optional comment below.
                </p>
                <textarea
                  value={resolveComment}
                  onChange={(e) => setResolveComment(e.target.value)}
                  rows={3}
                  placeholder="Optional comment…"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 resize-none"
                />
                {updateStatusMutation.isError && (
                  <p className="text-xs text-red-600">
                    {getApiErrorMessage(updateStatusMutation.error)}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setActivePanel('none');
                      setResolveComment('');
                    }}
                    className="flex-1 rounded border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      updateStatusMutation.mutate(
                        { disputeId, status: 'RESOLVED', ...(resolveComment ? { comment: resolveComment } : {}) },
                        {
                          onSuccess: () => {
                            setActivePanel('none');
                            setResolveComment('');
                          },
                        },
                      );
                    }}
                    disabled={updateStatusMutation.isPending}
                    className="flex-1 rounded-lg bg-green-600 px-3 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60 transition-colors"
                  >
                    {updateStatusMutation.isPending ? 'Resolving…' : 'Confirm Resolve'}
                  </button>
                </div>
              </div>
            )}

            {/* Reject confirmation */}
            {status === 'UNDER_REVIEW' && activePanel === 'confirm-reject' && (
              <div className="space-y-3">
                <p className="text-sm font-medium text-slate-700">Confirm: Reject Dispute</p>
                <p className="text-xs text-slate-500">
                  A reason is required when rejecting a dispute.
                </p>
                <textarea
                  value={rejectComment}
                  onChange={(e) => setRejectComment(e.target.value)}
                  rows={3}
                  placeholder="Reason for rejection (required)…"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 resize-none"
                />
                {updateStatusMutation.isError && (
                  <p className="text-xs text-red-600">
                    {getApiErrorMessage(updateStatusMutation.error)}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setActivePanel('none');
                      setRejectComment('');
                    }}
                    className="flex-1 rounded border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      if (!rejectComment.trim()) return;
                      updateStatusMutation.mutate(
                        { disputeId, status: 'REJECTED', comment: rejectComment },
                        {
                          onSuccess: () => {
                            setActivePanel('none');
                            setRejectComment('');
                          },
                        },
                      );
                    }}
                    disabled={!rejectComment.trim() || updateStatusMutation.isPending}
                    className="flex-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60 transition-colors"
                  >
                    {updateStatusMutation.isPending ? 'Rejecting…' : 'Confirm Reject'}
                  </button>
                </div>
              </div>
            )}

            {/* MORE_INFO_REQUESTED: Back to Review */}
            {status === 'MORE_INFO_REQUESTED' && (
              <div className="space-y-3">
                <p className="text-sm text-slate-600">
                  Awaiting additional information from the customer.
                </p>
                <button
                  onClick={() =>
                    updateStatusMutation.mutate({ disputeId, status: 'UNDER_REVIEW' })
                  }
                  disabled={updateStatusMutation.isPending}
                  className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
                >
                  {updateStatusMutation.isPending ? 'Processing…' : 'Back to Review'}
                </button>
                {updateStatusMutation.isError && (
                  <p className="text-xs text-red-600">
                    {getApiErrorMessage(updateStatusMutation.error)}
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
