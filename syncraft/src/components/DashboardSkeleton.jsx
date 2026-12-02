export default function DashboardSkeleton({ count = 6 }) {
  return (
    <div className="dashboard-skeleton" aria-busy="true" aria-label="Loading documents">
      <div className="skeleton-grid">
        {Array.from({ length: count }).map((_, idx) => (
          <div key={idx} className="skeleton-card">
            <div className="skeleton-icon" />
            <div className="skeleton-line skeleton-line-title" />
            <div className="skeleton-line skeleton-line-meta" />
          </div>
        ))}
      </div>
    </div>
  );
}
