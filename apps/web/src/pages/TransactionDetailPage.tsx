import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTransaction } from '../hooks/useTransactions';
import { useCreateDispute } from '../hooks/useDisputes';
import { Badge } from '../components/Badge';
import { PageLoader } from '../components/LoadingSpinner';
import type { DisputeReason } from '../types';

function formatAmount(value: string): string {
  const num = parseFloat(value);
  return isNaN(num) ? '0.00' : num.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const reasonLabels: Record<DisputeReason, string> = {
  UNAUTHORISED_TRANSACTION: 'Unauthorised Transaction',
  DUPLICATE_CHARGE: 'Duplicate Charge',
  INCORRECT_AMOUNT: 'Incorrect Amount',
  MERCHANT_NOT_RECOGNISED: 'Merchant Not Recognised',
  SERVICE_NOT_RECEIVED: 'Service Not Received',
  OTHER: 'Other',
};

const reasonValues: DisputeReason[] = [
  'UNAUTHORISED_TRANSACTION',
  'DUPLICATE_CHARGE',
  'INCORRECT_AMOUNT',
  'MERCHANT_NOT_RECOGNISED',
  'SERVICE_NOT_RECEIVED',
  'OTHER',
];

const raiseDisputeSchema = z.object({
  reason: z.enum([
    'UNAUTHORISED_TRANSACTION',
    'DUPLICATE_CHARGE',
    'INCORRECT_AMOUNT',
    'MERCHANT_NOT_RECOGNISED',
    'SERVICE_NOT_RECEIVED',
    'OTHER',
  ]),
  description: z
    .string()
    .min(10, 'Description must be at least 10 characters')
    .max(2000, 'Description must be at most 2000 characters'),
});

type RaiseDisputeForm = z.infer<typeof raiseDisputeSchema>;

export function TransactionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [showForm, setShowForm] = useState(false);

  const { data: tx, isLoading, isError } = useTransaction(id ?? '');
  const createDispute = useCreateDispute();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RaiseDisputeForm>({
    resolver: zodResolver(raiseDisputeSchema),
    defaultValues: { reason: 'UNAUTHORISED_TRANSACTION' },
  });

  if (!id) return <Navigate to="/transactions" replace />;
  if (isLoading) return <PageLoader />;
  if (isError || !tx) {
    return (
      <div className="rounded-lg bg-red-50 border border-red-200 p-6">
        <p className="text-sm text-red-700">Failed to load transaction. Please go back and try again.</p>
        <Link to="/transactions" className="mt-2 inline-block text-sm text-indigo-600 hover:underline">
          Back to Transactions
        </Link>
      </div>
    );
  }

  const isDebit = tx.type === 'DEBIT';
  const isCredit = tx.type === 'CREDIT';

  const onSubmit = async (formData: RaiseDisputeForm) => {
    try {
      const dispute = await createDispute.mutateAsync({
        transactionId: tx.id,
        reason: formData.reason,
        description: formData.description,
      });
      void navigate(`/disputes/${dispute.id}`);
    } catch {
      // error shown below
    }
  };

  const submitError = (() => {
    if (!createDispute.error) return null;
    const e = createDispute.error as { response?: { data?: { detail?: string } } };
    return e.response?.data?.detail ?? 'Failed to create dispute. Please try again.';
  })();

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="flex items-center gap-3">
        <Link to="/transactions" className="text-sm text-gray-500 hover:text-gray-900">
          ← Transactions
        </Link>
      </div>

      <h1 className="text-2xl font-bold text-gray-900">Transaction Detail</h1>

      {/* Transaction card */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">{tx.merchant}</h2>
            <p className="text-sm text-gray-500">{tx.category}</p>
          </div>
          <span
            className={`text-xl font-bold ${
              isDebit ? 'text-red-600' : isCredit ? 'text-green-600' : 'text-gray-800'
            }`}
          >
            {isDebit ? '−' : isCredit ? '+' : ''}
            {tx.currency} {formatAmount(tx.amount)}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-gray-500">Date</dt>
            <dd className="font-medium text-gray-900">
              {new Date(tx.date).toLocaleDateString('en-ZA', {
                day: '2-digit', month: 'long', year: 'numeric',
              })}
            </dd>
          </div>
          <div>
            <dt className="text-gray-500">Type</dt>
            <dd className="font-medium text-gray-900 capitalize">{tx.type.toLowerCase()}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Reference</dt>
            <dd className="font-medium text-gray-900 font-mono text-xs">{tx.reference}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Currency</dt>
            <dd className="font-medium text-gray-900">{tx.currency}</dd>
          </div>
          {tx.description && (
            <div className="col-span-2">
              <dt className="text-gray-500">Description</dt>
              <dd className="font-medium text-gray-900">{tx.description}</dd>
            </div>
          )}
        </dl>
      </div>

      {/* Active dispute section */}
      {tx.hasActiveDispute && (
        <div className="bg-orange-50 border border-orange-200 rounded-lg p-6">
          <div className="flex items-start gap-4">
            <svg className="h-5 w-5 mt-0.5 text-orange-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
            </svg>
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-orange-800">Active dispute on this transaction</h3>
              {tx.dispute ? (
                <div className="mt-2 flex items-center gap-3">
                  <Badge status={tx.dispute.status} />
                  <Link
                    to={`/disputes/${tx.dispute.id}`}
                    className="text-sm text-indigo-600 hover:underline font-medium"
                  >
                    View dispute →
                  </Link>
                </div>
              ) : (
                <Link
                  to="/disputes"
                  className="mt-1 inline-block text-sm text-indigo-600 hover:underline"
                >
                  View your disputes →
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Raise dispute section */}
      {!tx.hasActiveDispute && (
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
          <h3 className="text-base font-semibold text-gray-900 mb-1">Something wrong with this transaction?</h3>
          <p className="text-sm text-gray-500 mb-4">
            If you don&apos;t recognise this transaction or believe there&apos;s an error, you can raise a dispute.
          </p>

          {!showForm ? (
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Raise a Dispute
            </button>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
              <div>
                <label htmlFor="reason" className="block text-sm font-medium text-gray-700 mb-1">
                  Reason
                </label>
                <select
                  id="reason"
                  {...register('reason')}
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                >
                  {reasonValues.map((r) => (
                    <option key={r} value={r}>
                      {reasonLabels[r]}
                    </option>
                  ))}
                </select>
                {errors.reason && (
                  <p className="mt-1 text-xs text-red-600">{errors.reason.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="description" className="block text-sm font-medium text-gray-700 mb-1">
                  Description
                  <span className="ml-1 text-gray-400 font-normal">(10–2000 characters)</span>
                </label>
                <textarea
                  id="description"
                  rows={4}
                  {...register('description')}
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  placeholder="Please describe why you are disputing this transaction…"
                />
                {errors.description && (
                  <p className="mt-1 text-xs text-red-600">{errors.description.message}</p>
                )}
              </div>

              {createDispute.isError && (
                <div className="rounded-md bg-red-50 border border-red-200 px-4 py-3">
                  <p className="text-sm text-red-700">{submitError}</p>
                </div>
              )}

              <div className="flex gap-3">
                <button
                  type="submit"
                  disabled={isSubmitting || createDispute.isPending}
                  className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {createDispute.isPending ? 'Submitting…' : 'Submit Dispute'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
