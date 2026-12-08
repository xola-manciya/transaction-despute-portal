interface LoadingSpinnerProps {
  readonly size?: 'sm' | 'md' | 'lg';
  readonly message?: string;
}

const sizeClasses = {
  sm: 'h-4 w-4 border-2',
  md: 'h-8 w-8 border-2',
  lg: 'h-12 w-12 border-4',
};

export function LoadingSpinner({ size = 'md', message }: LoadingSpinnerProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3">
      <div
        className={`${sizeClasses[size]} animate-spin rounded-full border-indigo-600 border-t-transparent`}
      />
      {message && <p className="text-sm text-gray-500">{message}</p>}
    </div>
  );
}

export function PageLoader() {
  return (
    <div className="flex min-h-64 items-center justify-center">
      <LoadingSpinner size="lg" message="Loading…" />
    </div>
  );
}
