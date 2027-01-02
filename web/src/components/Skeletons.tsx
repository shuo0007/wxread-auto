export function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <div className="surface p-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex-1 space-y-2.5">
            <div className="skeleton-pulse h-3.5 w-28" />
            <div className="skeleton-pulse h-8 w-44" />
            <div className="skeleton-pulse h-3.5 w-56" />
          </div>
          <div className="skeleton-pulse h-[84px] w-[84px] rounded-full" />
        </div>
      </div>
      <div className="surface p-4">
        <div className="skeleton-pulse h-4 w-32" />
        <div className="mt-3 space-y-2.5">
          <div className="skeleton-pulse h-12 w-full" />
          <div className="skeleton-pulse h-12 w-full" />
        </div>
      </div>
      <div className="skeleton-pulse h-12 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="skeleton-pulse h-44 w-full rounded-xl" />
        <div className="skeleton-pulse h-44 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton-pulse h-[74px] w-full rounded-xl" />
      ))}
    </div>
  );
}
