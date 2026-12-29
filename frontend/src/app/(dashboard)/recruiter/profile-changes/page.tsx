"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  Plus,
  Search,
  UserPen,
  X,
  XCircle,
} from "lucide-react";
import Pagination from "@/components/ui/Pagination";
import {
  getProfileChangeRequestsAction,
  reviewProfileChangeRequestAction,
  type ProfileChangeCounts,
  type ProfileChangeRequestItem,
} from "@/app/actions/profileChanges";

const PAGE_SIZE = 25;

const STATUS_OPTIONS = [
  { value: "PENDING", label: "Pending" },
  { value: "APPROVED", label: "Approved" },
  { value: "REJECTED", label: "Rejected" },
] as const;

const TYPE_OPTIONS = [
  { value: "name", label: "Name Only" },
  { value: "facebook", label: "Facebook Only" },
  { value: "both", label: "Name & Facebook" },
] as const;

function formatName(first: string | null, last: string | null) {
  return [first, last].map((v) => (v ?? "").trim()).filter(Boolean).join(" ") || "—";
}

function formatDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusBadgeClass(status: string) {
  const upper = status.toUpperCase();
  if (upper === "APPROVED") {
    return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20";
  }
  if (upper === "REJECTED") {
    return "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20";
  }
  return "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20";
}

function typeLabel(type: ProfileChangeRequestItem["requestType"]) {
  if (type === "both") return "Name & Facebook";
  if (type === "facebook") return "Facebook";
  return "Name";
}

function safeHref(url: string) {
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export default function ProfileChangesPage() {
  const [items, setItems] = useState<ProfileChangeRequestItem[]>([]);
  const [counts, setCounts] = useState<ProfileChangeCounts>({ pending: 0, approved: 0, rejected: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Control bar filters (matches recruits/page.tsx pattern)
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(["PENDING"]);
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  // Review modal state
  const [reviewTarget, setReviewTarget] = useState<{
    item: ProfileChangeRequestItem;
    decision: "APPROVED" | "REJECTED";
  } | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Debounce search query so typing doesn't spam the server
  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setSearchQuery(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (filterRef.current && !filterRef.current.contains(event.target as Node)) {
        setIsFilterOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const loadRequests = useCallback(
    async (targetPage: number) => {
      setIsLoading(true);
      try {
        const res = await getProfileChangeRequestsAction({
          page: targetPage,
          limit: PAGE_SIZE,
          searchQuery: searchQuery || undefined,
          statuses: selectedStatuses.length > 0 ? selectedStatuses : undefined,
          types: selectedTypes.length > 0 ? selectedTypes : undefined,
        });
        if (!res.success) {
          toast.error(res.error);
          setItems([]);
          setTotal(0);
          return;
        }
        setItems(res.data);
        setTotal(res.total);
        setCounts(res.counts);
        setIsAdmin(res.isAdmin);
      } catch (err) {
        console.error("Failed to load profile change requests:", err);
        toast.error("Could not load requests. Please try again.");
      } finally {
        setIsLoading(false);
      }
    },
    [searchQuery, selectedStatuses, selectedTypes]
  );

  useEffect(() => {
    let cancelled = false;
    getProfileChangeRequestsAction({
      page,
      limit: PAGE_SIZE,
      searchQuery: searchQuery || undefined,
      statuses: selectedStatuses.length > 0 ? selectedStatuses : undefined,
      types: selectedTypes.length > 0 ? selectedTypes : undefined,
    })
      .then((res) => {
        if (cancelled) return;
        if (!res.success) {
          toast.error(res.error);
          setItems([]);
          setTotal(0);
          return;
        }
        setItems(res.data);
        setTotal(res.total);
        setCounts(res.counts);
        setIsAdmin(res.isAdmin);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Failed to load profile change requests:", err);
        toast.error("Could not load requests. Please try again.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, searchQuery, selectedStatuses, selectedTypes]);

  const toggleStatus = (value: string) => {
    setPage(1);
    setSelectedStatuses((prev) =>
      prev.includes(value) ? prev.filter((s) => s !== value) : [...prev, value]
    );
  };

  const toggleType = (value: string) => {
    setPage(1);
    setSelectedTypes((prev) =>
      prev.includes(value) ? prev.filter((t) => t !== value) : [...prev, value]
    );
  };

  const openReviewModal = (item: ProfileChangeRequestItem, decision: "APPROVED" | "REJECTED") => {
    setRejectionReason("");
    setReviewTarget({ item, decision });
  };

  const closeReviewModal = () => {
    if (isSubmitting) return;
    setReviewTarget(null);
    setRejectionReason("");
  };

  const handleConfirmReview = async () => {
    if (!reviewTarget) return;
    setIsSubmitting(true);
    try {
      const res = await reviewProfileChangeRequestAction({
        id: reviewTarget.item.id,
        decision: reviewTarget.decision,
        rejectionReason: reviewTarget.decision === "REJECTED" ? rejectionReason : undefined,
      });

      if (!res.success) {
        toast.error(res.error);
        return;
      }

      if (reviewTarget.decision === "APPROVED") {
        toast.success(
          res.facebookSplitPending
            ? "Name change approved. Facebook change remains pending for admin review."
            : "Request approved and applied."
        );
      } else {
        toast.success(
          res.facebookSplitPending
            ? "Name change rejected. Facebook change remains pending for admin review."
            : "Request rejected."
        );
      }

      setReviewTarget(null);
      setRejectionReason("");
      await loadRequests(page);
    } catch (err) {
      console.error("Failed to review request:", err);
      toast.error("An unexpected error occurred.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const availableTypeOptions = isAdmin
    ? TYPE_OPTIONS
    : TYPE_OPTIONS.filter((t) => t.value !== "facebook");

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-500 relative z-10">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#1F7A1F]/15 dark:bg-[#55f761]/15 flex items-center justify-center shrink-0">
          <UserPen className="w-5 h-5 text-[#1F7A1F] dark:text-[#55f761]" />
        </div>
        <div>
          <h1 className="text-2xl lg:text-3xl font-extrabold tracking-tight text-[#0D1B2A] dark:text-white">
            Name Change Requests
          </h1>
          <p className="text-xs md:text-sm text-[#2F3E46]/70 dark:text-white/60 mt-0.5">
            {isAdmin
              ? "Review and approve or reject name and Facebook link change requests from all users."
              : "Review and approve or reject name change requests from your own recruits. Any Facebook link changes stay pending for admins."}
          </p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => { setPage(1); setSelectedStatuses(["PENDING"]); }}
          className="text-left bg-white/40 dark:bg-black/20 border border-black/10 dark:border-white/10 rounded-2xl p-5 shadow-lg backdrop-blur-md hover:bg-white/60 dark:hover:bg-black/30 transition-all cursor-pointer"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[10px] md:text-xs font-bold text-[#2F3E46]/60 dark:text-white/40 uppercase tracking-wider">
                Pending
              </p>
              <h3 className="text-2xl md:text-3xl font-black text-[#0D1B2A] dark:text-white mt-1">
                {counts.pending}
              </h3>
            </div>
            <div className="p-2.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl">
              <Clock className="w-5 h-5" />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setPage(1); setSelectedStatuses(["APPROVED"]); }}
          className="text-left bg-white/40 dark:bg-black/20 border border-black/10 dark:border-white/10 rounded-2xl p-5 shadow-lg backdrop-blur-md hover:bg-white/60 dark:hover:bg-black/30 transition-all cursor-pointer"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[10px] md:text-xs font-bold text-[#2F3E46]/60 dark:text-white/40 uppercase tracking-wider">
                Approved
              </p>
              <h3 className="text-2xl md:text-3xl font-black text-[#0D1B2A] dark:text-white mt-1">
                {counts.approved}
              </h3>
            </div>
            <div className="p-2.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setPage(1); setSelectedStatuses(["REJECTED"]); }}
          className="text-left bg-white/40 dark:bg-black/20 border border-black/10 dark:border-white/10 rounded-2xl p-5 shadow-lg backdrop-blur-md hover:bg-white/60 dark:hover:bg-black/30 transition-all cursor-pointer"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[10px] md:text-xs font-bold text-[#2F3E46]/60 dark:text-white/40 uppercase tracking-wider">
                Rejected
              </p>
              <h3 className="text-2xl md:text-3xl font-black text-[#0D1B2A] dark:text-white mt-1">
                {counts.rejected}
              </h3>
            </div>
            <div className="p-2.5 bg-rose-500/10 text-rose-600 dark:text-rose-400 rounded-xl">
              <XCircle className="w-5 h-5" />
            </div>
          </div>
        </button>
      </div>

      {/* Control Bar: Add Filter Popover, Chips, Search */}
      <div className="bg-white/50 dark:bg-black/20 border border-black/10 dark:border-white/10 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-md relative z-20">
        <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
          {/* Add Filter Button & Popover */}
          <div className="relative shrink-0" ref={filterRef}>
            <button
              type="button"
              onClick={() => setIsFilterOpen((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-2 bg-[#1F7A1F]/10 dark:bg-[#55f761]/10 border border-[#1F7A1F]/20 dark:border-[#55f761]/20 hover:bg-[#1F7A1F]/15 dark:hover:bg-[#55f761]/15 text-[#1F7A1F] dark:text-[#55f761] rounded-xl text-xs font-bold transition-all cursor-pointer select-none"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Filter</span>
              <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${isFilterOpen ? "rotate-180" : ""}`} />
            </button>

            {isFilterOpen && (
              <div className="absolute left-0 mt-2 z-30 w-72 sm:w-96 bg-white dark:bg-[#0D1B2A] border border-black/10 dark:border-white/10 rounded-2xl shadow-xl p-4 space-y-4 animate-in fade-in slide-in-from-top-2 duration-200">
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-[#2F3E46]/60 dark:text-white/40 uppercase tracking-wider">
                    Status
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {STATUS_OPTIONS.map((opt) => {
                      const active = selectedStatuses.includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => toggleStatus(opt.value)}
                          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                            active
                              ? "bg-[#1F7A1F]/10 border-[#1F7A1F] text-[#1F7A1F] dark:bg-[#55f761]/10 dark:border-[#55f761] dark:text-[#55f761]"
                              : "bg-black/5 border-transparent text-[#2F3E46] dark:bg-white/5 dark:text-white/70 hover:bg-black/10 dark:hover:bg-white/10"
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-[#2F3E46]/60 dark:text-white/40 uppercase tracking-wider">
                    Request Type
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {availableTypeOptions.map((opt) => {
                      const active = selectedTypes.includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => toggleType(opt.value)}
                          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                            active
                              ? "bg-[#1F7A1F]/10 border-[#1F7A1F] text-[#1F7A1F] dark:bg-[#55f761]/10 dark:border-[#55f761] dark:text-[#55f761]"
                              : "bg-black/5 border-transparent text-[#2F3E46] dark:bg-white/5 dark:text-white/70 hover:bg-black/10 dark:hover:bg-white/10"
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Active Filter Chips */}
          {selectedStatuses.map((status) => (
            <span
              key={`chip-status-${status}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#1F7A1F]/10 dark:bg-[#55f761]/10 text-[#1F7A1F] dark:text-[#55f761] rounded-lg text-xs font-semibold border border-[#1F7A1F]/20 dark:border-[#55f761]/20"
            >
              Status: {STATUS_OPTIONS.find((s) => s.value === status)?.label || status}
              <button
                type="button"
                onClick={() => toggleStatus(status)}
                className="hover:opacity-70 cursor-pointer"
                aria-label={`Remove ${status} filter`}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}

          {selectedTypes.map((type) => (
            <span
              key={`chip-type-${type}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-black/5 dark:bg-white/10 text-[#0D1B2A] dark:text-white rounded-lg text-xs font-semibold border border-black/10 dark:border-white/10"
            >
              Type: {TYPE_OPTIONS.find((t) => t.value === type)?.label || type}
              <button
                type="button"
                onClick={() => toggleType(type)}
                className="hover:opacity-70 cursor-pointer"
                aria-label={`Remove ${type} filter`}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-72 shrink-0">
          <Search className="w-4 h-4 text-[#2F3E46]/40 dark:text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search name, email, sitename..."
            className="w-full pl-9 pr-3 py-2 bg-white dark:bg-white/5 border border-black/10 dark:border-white/10 rounded-xl text-xs md:text-sm text-[#0D1B2A] dark:text-white placeholder:text-[#2F3E46]/40 dark:placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-[#1F7A1F]/30 dark:focus:ring-[#55f761]/40"
          />
        </div>
      </div>

      {/* Table / List */}
      <div className="bg-white/60 dark:bg-black/40 backdrop-blur-xl border border-black/10 dark:border-white/10 rounded-2xl shadow-xl overflow-hidden">
        {isLoading ? (
          <div className="p-12 flex flex-col items-center justify-center text-[#2F3E46] dark:text-white/60 text-sm">
            <div className="w-7 h-7 border-2 border-[#1F7A1F] dark:border-[#55f761] border-t-transparent rounded-full animate-spin mb-3" />
            Loading requests...
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center text-sm text-[#2F3E46]/70 dark:text-white/50">
            No matching requests found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-black/10 dark:border-white/10 text-[10px] md:text-xs font-bold uppercase tracking-wider text-[#2F3E46]/60 dark:text-white/40 bg-black/[0.02] dark:bg-white/[0.02]">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Current</th>
                  <th className="py-3 px-4">Requested</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5 dark:divide-white/5 text-xs md:text-sm">
                {items.map((item) => {
                  const hasReqName = !!(item.requestedFirstName?.trim() || item.requestedLastName?.trim());
                  const hasReqFb = !!item.requestedFacebook?.trim();
                  const isPending = item.status.toUpperCase() === "PENDING";

                  return (
                    <tr key={item.id} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors">
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-bold text-[#0D1B2A] dark:text-white">
                          {item.currentName || formatName(item.currentFirstName, item.currentLastName)}
                        </div>
                        <div className="text-xs font-mono text-[#2F3E46]/70 dark:text-white/50 break-all">
                          {item.userEmail}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-[#2F3E46]/60 dark:text-white/40">
                          {item.gingerUsername && (
                            <span className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 font-mono">
                              {item.gingerUsername}
                            </span>
                          )}
                          {isAdmin && <span>Recruiter: {item.recruiterLabel}</span>}
                          <span>{formatDate(item.createdAt)}</span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-black/5 dark:bg-white/10 text-[#0D1B2A] dark:text-white/80">
                          {typeLabel(item.requestType)}
                        </span>
                        {!isAdmin && item.requestType === "both" && isPending && (
                          <div className="mt-1 text-[10px] text-amber-600 dark:text-amber-400 max-w-[140px] whitespace-normal">
                            FB stays pending for admin
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top space-y-1">
                        {hasReqName && (
                          <div>
                            <span className="text-[10px] uppercase font-bold text-[#2F3E46]/50 dark:text-white/40 block">
                              Name
                            </span>
                            <span className="text-[#2F3E46] dark:text-white/80">
                              {formatName(item.currentFirstName, item.currentLastName)}
                            </span>
                          </div>
                        )}
                        {hasReqFb && (
                          <div>
                            <span className="text-[10px] uppercase font-bold text-[#2F3E46]/50 dark:text-white/40 block">
                              Facebook
                            </span>
                            {item.currentFacebook ? (
                              <a
                                href={safeHref(item.currentFacebook)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-[#1F7A1F] dark:text-[#55f761] hover:underline break-all"
                              >
                                <span className="truncate max-w-[180px]">{item.currentFacebook}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-[#2F3E46]/50 dark:text-white/40">—</span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top space-y-1">
                        {hasReqName && (
                          <div>
                            <span className="text-[10px] uppercase font-bold text-[#2F3E46]/50 dark:text-white/40 block">
                              New Name
                            </span>
                            <span className="font-bold text-[#1F7A1F] dark:text-[#55f761]">
                              {formatName(
                                item.requestedFirstName?.trim() ? item.requestedFirstName : item.currentFirstName,
                                item.requestedLastName?.trim() ? item.requestedLastName : item.currentLastName
                              )}
                            </span>
                          </div>
                        )}
                        {hasReqFb && (
                          <div>
                            <span className="text-[10px] uppercase font-bold text-[#2F3E46]/50 dark:text-white/40 block">
                              {isAdmin ? "New Facebook" : "New Facebook (Admin Only)"}
                            </span>
                            <a
                              href={safeHref(item.requestedFacebook!)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`inline-flex items-center gap-1 text-xs hover:underline break-all ${
                                isAdmin
                                  ? "text-[#1F7A1F] dark:text-[#55f761]"
                                  : "text-[#2F3E46]/60 dark:text-white/50"
                              }`}
                            >
                              <span className="truncate max-w-[180px]">{item.requestedFacebook}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusBadgeClass(
                            item.status
                          )}`}
                        >
                          {item.status}
                        </span>
                        {item.reviewedBy && (
                          <div className="mt-1 text-[10px] text-[#2F3E46]/60 dark:text-white/40 break-all">
                            By {item.reviewedBy}
                            {item.reviewedAt ? ` · ${formatDate(item.reviewedAt)}` : ""}
                          </div>
                        )}
                        {item.rejectionReason && (
                          <div className="mt-1 text-[11px] text-rose-600 dark:text-rose-400 max-w-[200px]">
                            {item.rejectionReason}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        {isPending ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openReviewModal(item, "APPROVED")}
                              className="px-3 py-1.5 rounded-lg bg-[#1F7A1F] hover:bg-[#145214] dark:bg-[#55f761] dark:hover:bg-[#3de34a] text-white dark:text-[#060D14] text-xs font-bold transition-all cursor-pointer"
                            >
                              {!isAdmin && item.requestType === "both" ? "Approve Name" : "Approve"}
                            </button>
                            <button
                              type="button"
                              onClick={() => openReviewModal(item, "REJECTED")}
                              className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-xs font-bold transition-all cursor-pointer"
                            >
                              {!isAdmin && item.requestType === "both" ? "Reject Name" : "Reject"}
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-[#2F3E46]/40 dark:text-white/30">Reviewed</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
        />
      )}

      {/* Confirmation Modal */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md p-6 bg-white dark:bg-[#0D1B2A] border border-black/10 dark:border-white/10 rounded-2xl shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-[#0D1B2A] dark:text-white">
              {reviewTarget.decision === "APPROVED"
                ? !isAdmin && reviewTarget.item.requestType === "both"
                  ? "Approve Name Change Only"
                  : "Approve Request"
                : !isAdmin && reviewTarget.item.requestType === "both"
                  ? "Reject Name Change Only"
                  : "Reject Request"}
            </h3>

            <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 text-xs space-y-1.5">
              <div className="font-mono text-[#2F3E46]/70 dark:text-white/60 break-all">
                {reviewTarget.item.userEmail}
              </div>
              {!!(reviewTarget.item.requestedFirstName?.trim() || reviewTarget.item.requestedLastName?.trim()) && (
                <div className="text-[#0D1B2A] dark:text-white">
                  <span className="font-semibold">Name:</span>{" "}
                  {formatName(reviewTarget.item.currentFirstName, reviewTarget.item.currentLastName)} →{" "}
                  <span className="font-bold text-[#1F7A1F] dark:text-[#55f761]">
                    {formatName(
                      reviewTarget.item.requestedFirstName?.trim()
                        ? reviewTarget.item.requestedFirstName
                        : reviewTarget.item.currentFirstName,
                      reviewTarget.item.requestedLastName?.trim()
                        ? reviewTarget.item.requestedLastName
                        : reviewTarget.item.currentLastName
                    )}
                  </span>
                </div>
              )}
              {isAdmin && reviewTarget.item.requestedFacebook?.trim() && (
                <div className="text-[#0D1B2A] dark:text-white break-all">
                  <span className="font-semibold">Facebook:</span> {reviewTarget.item.requestedFacebook}
                </div>
              )}
            </div>

            {!isAdmin && reviewTarget.item.requestType === "both" && (
              <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
                Only the name change will be {reviewTarget.decision === "APPROVED" ? "applied" : "rejected"}. The
                requested Facebook link change will stay pending for admin review.
              </p>
            )}

            {reviewTarget.decision === "REJECTED" && (
              <div className="space-y-1.5">
                <label
                  htmlFor="rejection-reason"
                  className="block text-xs font-semibold text-[#2F3E46] dark:text-white/70"
                >
                  Reason (optional)
                </label>
                <textarea
                  id="rejection-reason"
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  rows={3}
                  maxLength={500}
                  placeholder="Explain why this request was rejected..."
                  className="w-full px-3 py-2 rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-white/5 text-sm text-[#0D1B2A] dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/40"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={closeReviewModal}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl border border-black/10 dark:border-white/10 text-xs font-bold text-[#2F3E46] dark:text-white/70 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReview}
                disabled={isSubmitting}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60 ${
                  reviewTarget.decision === "APPROVED"
                    ? "bg-[#1F7A1F] hover:bg-[#145214] dark:bg-[#55f761] dark:hover:bg-[#3de34a] text-white dark:text-[#060D14]"
                    : "bg-rose-600 hover:bg-rose-700 text-white"
                }`}
              >
                {isSubmitting
                  ? "Saving..."
                  : reviewTarget.decision === "APPROVED"
                    ? "Confirm Approve"
                    : "Confirm Reject"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
