interface Props {
  status: string;
}

const STYLES: Record<string, { badge: string; dot: string }> = {
  SUBMITTED: { badge: "bg-sky-50 text-sky-700 border-sky-200", dot: "bg-sky-500" },
  APPROVED: { badge: "bg-indigo-50 text-indigo-700 border-indigo-200", dot: "bg-indigo-500" },
  INVOICED: { badge: "bg-violet-50 text-violet-700 border-violet-200", dot: "bg-violet-500" },
  PARTIALLY_DISPATCHED: { badge: "bg-amber-50 text-amber-800 border-amber-200", dot: "bg-amber-500" },
  DISPATCHED: { badge: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: "bg-emerald-500" },
  REJECTED: { badge: "bg-rose-50 text-rose-700 border-rose-200", dot: "bg-rose-500" },
  POSTED: { badge: "bg-violet-50 text-violet-700 border-violet-200", dot: "bg-violet-500" },
  PARTIALLY_PAID: { badge: "bg-amber-50 text-amber-800 border-amber-200", dot: "bg-amber-500" },
  PAID: { badge: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: "bg-emerald-500" },
  CANCELLED: { badge: "bg-rose-50 text-rose-700 border-rose-200", dot: "bg-rose-500" },
  PENDING: { badge: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-400" },
  PARTIAL: { badge: "bg-amber-50 text-amber-800 border-amber-200", dot: "bg-amber-500" },
  IN_PROGRESS: { badge: "bg-amber-50 text-amber-800 border-amber-200", dot: "bg-amber-500 animate-pulse" },
  COMPLETED: { badge: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: "bg-emerald-500" },
};

export function StatusBadge({ status }: Props) {
  const cfg = STYLES[status] || { badge: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-400" };
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${cfg.badge}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {status.replace(/_/g, " ")}
    </span>
  );
}
