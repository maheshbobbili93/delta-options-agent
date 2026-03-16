import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import {
  Trash2, History, CalendarDays, Clock, ChevronRight,
  TrendingUp, TrendingDown, Search, X, Camera, Zap,
  ChevronDown,
} from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────
type OptionStrike = {
  strike: number;
  strikeLabel: string;
  type: string;
  ltp: number | null;
  iv: number | null;
  markIv: number | null;
  bidIv: number | null;
  askIv: number | null;
  delta: number | null;
  theta: number | null;
  vega: number | null;
  gamma: number | null;
  oi: number | null;
  oiValue: number | null;
  bid: number | null;
  bidQty: number | null;
  ask: number | null;
  askQty: number | null;
  markPrice: number | null;
  volume: number | null;
  isAtm: boolean;
};

type ExpirySnap = {
  expiry: string;
  spotPrice: number | null;
  atmStrike: number | null;
  fetchedAt: string;
  rows: OptionStrike[];
};

type SnapshotFull = {
  id: string;
  label: string;
  underlying: string;
  fetchedAt: string;
  expiries: ExpirySnap[];
};

type SnapshotMeta = {
  id: string;
  label: string;
  underlying: string;
  fetchedAt: string;
  expiryCount: number;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
const f  = (v: number | null | undefined, dp = 2) => v == null ? "—" : v.toFixed(dp);
const fP = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fOi = (v: number | null | undefined) => {
  if (v == null) return "—";
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(2) + "M";
  if (v >= 1_000)     return (v / 1_000).toFixed(1) + "K";
  return v.toFixed(0);
};
const fIv = (v: number | null | undefined): string => {
  if (v == null) return "—";
  const pct = v > 10 ? v : v * 100;
  return pct.toFixed(1) + "%";
};

/** "2026-03-16T18:45:00.000Z" → "16/03/2026" in IST */
function toIstDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric",
  }); // returns DD/MM/YYYY
}

/** "2026-03-16T18:45:00.000Z" → "19:15" in IST */
function toIstTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata", hour12: false, hour: "2-digit", minute: "2-digit",
  }).slice(0, 5);
}

/** "2026-03-16T18:45:00.000Z" → full "16/03/2026 19:15 IST" */
function toIstFull(iso: string): string {
  return `${toIstDate(iso)} ${toIstTime(iso)} IST`;
}

/** validate DD/MM/YYYY */
function isValidDate(s: string): boolean {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return false;
  const [d, m, y] = s.split("/").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/** validate HH:MM */
function isValidTime(s: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(s)) return false;
  const [h, m] = s.split(":").map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

// ─── Option chain table (Delta Exchange dual-pane style) ──────────────────────
function DualChainTable({ snap }: { snap: ExpirySnap }) {
  // Group by strike → { call, put }
  const strikeMap = new Map<number, { call: OptionStrike | null; put: OptionStrike | null }>();
  for (const row of snap.rows) {
    const isCall = row.type === "call" || row.type === "atm_call";
    if (!strikeMap.has(row.strike)) strikeMap.set(row.strike, { call: null, put: null });
    const entry = strikeMap.get(row.strike)!;
    if (isCall) entry.call = row;
    else         entry.put  = row;
  }

  // Sort descending (highest strike first, like Delta Exchange)
  const strikes = Array.from(strikeMap.keys()).sort((a, b) => b - a);

  const totalCallOi = snap.rows.filter(r => r.type === "call" || r.type === "atm_call").reduce((s, r) => s + (r.oi ?? 0), 0);
  const totalPutOi  = snap.rows.filter(r => r.type === "put"  || r.type === "atm_put" ).reduce((s, r) => s + (r.oi ?? 0), 0);
  const pcr = totalCallOi > 0 ? (totalPutOi / totalCallOi).toFixed(2) : "—";

  const bidCell = (side: OptionStrike | null, isCall: boolean) => (
    <td className="px-2 py-1.5 text-right min-w-[80px]">
      <div className={`font-mono text-xs ${isCall ? "text-emerald-300" : "text-red-300"}`}>
        {fP(side?.bid)}
      </div>
      <div className="font-mono text-[10px] text-muted-foreground/50">
        {fIv(side?.bidIv ?? side?.iv)}
      </div>
    </td>
  );

  const markCell = (side: OptionStrike | null) => (
    <td className="px-2 py-1.5 text-center min-w-[80px]">
      <div className="font-mono text-xs text-foreground/80">{fP(side?.markPrice)}</div>
      <div className="font-mono text-[10px] text-sky-400/70">{fIv(side?.markIv ?? side?.iv)}</div>
    </td>
  );

  const askCell = (side: OptionStrike | null, isCall: boolean) => (
    <td className="px-2 py-1.5 text-left min-w-[80px]">
      <div className={`font-mono text-xs ${isCall ? "text-emerald-400/80" : "text-red-400/80"}`}>
        {fP(side?.ask)}
      </div>
      <div className="font-mono text-[10px] text-muted-foreground/50">{fIv(side?.askIv)}</div>
    </td>
  );

  return (
    <div className="flex flex-col">
      {/* Stats bar */}
      <div className="flex items-center gap-4 px-3 py-2 bg-card/60 border-b border-border text-xs flex-wrap gap-y-1">
        <span className="text-muted-foreground/70">Spot
          <span className="ml-1.5 font-mono font-bold text-amber-400">
            {snap.spotPrice ? `$${snap.spotPrice.toLocaleString()}` : "—"}
          </span>
        </span>
        <span className="text-muted-foreground/70">ATM
          <span className="ml-1.5 font-mono font-bold text-amber-400">{snap.atmStrike?.toLocaleString() ?? "—"}</span>
        </span>
        <span className="text-muted-foreground/70">PCR
          <span className={`ml-1.5 font-mono font-semibold ${parseFloat(pcr) > 1 ? "text-emerald-400" : parseFloat(pcr) < 0.7 ? "text-red-400" : "text-foreground"}`}>{pcr}</span>
        </span>
        <span className="text-muted-foreground/70">Call OI <span className="ml-1 font-mono text-emerald-400">{fOi(totalCallOi)}</span></span>
        <span className="text-muted-foreground/70">Put OI <span className="ml-1 font-mono text-red-400">{fOi(totalPutOi)}</span></span>
        <span className="ml-auto font-mono text-[11px] text-muted-foreground/50">{snap.rows.length} strikes</span>
      </div>

      {/* Table */}
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full text-xs border-collapse" style={{ minWidth: "820px" }}>
          <thead>
            <tr className="bg-[hsl(220_20%_7%)]">
              <th colSpan={5} className="py-1.5 text-center text-[11px] font-semibold text-emerald-400/80 border-b border-emerald-500/20">▲ CALLS</th>
              <th className="py-1.5 text-center text-[11px] font-bold text-amber-400 border-b border-amber-500/20 px-2">STRIKE</th>
              <th colSpan={5} className="py-1.5 text-center text-[11px] font-semibold text-red-400/80 border-b border-red-500/20">▼ PUTS</th>
            </tr>
            <tr className="bg-[hsl(220_20%_8%)] border-b border-border text-[10px] text-muted-foreground/60">
              <th className="px-2 py-1.5 text-right">OI</th>
              <th className="px-2 py-1.5 text-right">Ask Qty</th>
              <th className="px-2 py-1.5 text-right">Bid (Price/IV)</th>
              <th className="px-2 py-1.5 text-center">Mark (Price/IV)</th>
              <th className="px-2 py-1.5 text-left">Ask (Price/IV)</th>
              <th className="px-3 py-1.5 text-center font-semibold text-amber-400/70">Strike</th>
              <th className="px-2 py-1.5 text-right">Bid (Price/IV)</th>
              <th className="px-2 py-1.5 text-center">Mark (Price/IV)</th>
              <th className="px-2 py-1.5 text-left">Ask (Price/IV)</th>
              <th className="px-2 py-1.5 text-left">Bid Qty</th>
              <th className="px-2 py-1.5 text-left">OI</th>
            </tr>
          </thead>
          <tbody>
            {strikes.length === 0 ? (
              <tr><td colSpan={11} className="text-center py-8 text-muted-foreground/50">No data</td></tr>
            ) : strikes.map((strike) => {
              const { call, put } = strikeMap.get(strike)!;
              const isAtm = call?.isAtm || put?.isAtm || strike === snap.atmStrike;
              const callItm = snap.spotPrice != null && strike < snap.spotPrice;
              const putItm  = snap.spotPrice != null && strike > snap.spotPrice;
              return (
                <tr key={strike}
                  className={`border-b border-border/20 text-xs transition-colors hover:bg-muted/10 ${
                    isAtm ? "bg-amber-500/8 border-y border-amber-500/25" : ""
                  }`}>
                  {/* CALLS */}
                  <td className={`px-2 py-1.5 text-right font-mono text-muted-foreground/60 min-w-[55px] ${callItm && !isAtm ? "bg-emerald-500/4" : ""}`}>
                    {fOi(call?.oiValue ?? call?.oi)}
                  </td>
                  <td className={`px-2 py-1.5 text-right font-mono text-[11px] text-muted-foreground/40 ${callItm && !isAtm ? "bg-emerald-500/4" : ""}`}>
                    {call?.askQty != null ? call.askQty.toFixed(3) : "—"}
                  </td>
                  {bidCell(call, true)}
                  {markCell(call)}
                  {askCell(call, true)}

                  {/* STRIKE */}
                  <td className={`px-3 py-1.5 text-center font-mono font-bold min-w-[90px] ${
                    isAtm ? "text-amber-400 text-sm" : callItm ? "text-emerald-300/70 text-xs" : putItm ? "text-red-300/70 text-xs" : "text-foreground text-xs"
                  }`}>
                    {strike.toLocaleString()}
                    {isAtm && <span className="block text-[9px] text-amber-500/70 font-normal leading-none mt-0.5">ATM</span>}
                  </td>

                  {/* PUTS */}
                  {bidCell(put, false)}
                  {markCell(put)}
                  {askCell(put, false)}
                  <td className={`px-2 py-1.5 text-left font-mono text-[11px] text-muted-foreground/40 ${putItm && !isAtm ? "bg-red-500/4" : ""}`}>
                    {put?.bidQty != null ? put.bidQty.toFixed(3) : "—"}
                  </td>
                  <td className={`px-2 py-1.5 text-left font-mono text-muted-foreground/60 min-w-[55px] ${putItm && !isAtm ? "bg-red-500/4" : ""}`}>
                    {fOi(put?.oiValue ?? put?.oi)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Main Snapshots Page ───────────────────────────────────────────────────────
export default function Snapshots() {
  const { toast } = useToast();
  const qc = useQueryClient();

  // ── View mode toggle: "browse" (chips) vs "query" (manual input) ─────────
  const [viewMode, setViewMode] = useState<"browse" | "query">("browse");

  // ── Browse mode: chip-based filter state ─────────────────────────────────
  const [selDate,   setSelDate]   = useState<string>("");   // "DD/MM/YYYY"
  const [selTime,   setSelTime]   = useState<string>("");   // "HH:MM"
  const [selExpiry, setSelExpiry] = useState<string>("");   // "DD-MM-YYYY"

  // ── Query mode: manual input state ───────────────────────────────────────
  const [queryDate,   setQueryDate]   = useState<string>("");  // "DD/MM/YYYY"
  const [queryTime,   setQueryTime]   = useState<string>("");  // "HH:MM"
  const [queryExpiry, setQueryExpiry] = useState<string>("");  // "DD-MM-YYYY"
  const [querySubmitted, setQuerySubmitted] = useState(false);

  // Fetch all snapshot metas
  const { data: snapshots = [], isLoading } = useQuery<SnapshotMeta[]>({
    queryKey: ["/api/snapshots"],
    refetchInterval: 60_000,
  });

  // ── Capture Now mutation ──────────────────────────────────────────────────
  const captureNow = useMutation({
    mutationFn: () => apiRequest("POST", "/api/snapshots", { underlying: "BTC" })
      .then((r: any) => r.json ? r.json() : r),
    onSuccess: (data: any) => {
      qc.invalidateQueries({ queryKey: ["/api/snapshots"] });
      toast({ title: "Snapshot captured", description: `${data.expiryCount} expiries saved` });
    },
    onError: () => toast({ title: "Capture failed", variant: "destructive" }),
  });

  // Delete mutation
  const deleteSnap = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/snapshots/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/snapshots"] });
      toast({ title: "Snapshot deleted" });
      setSelDate(""); setSelTime(""); setSelExpiry("");
    },
  });

  // ── BROWSE MODE: Derive available dates from snapshots ────────────────────
  const availableDates = useMemo(() => {
    const s = new Set(snapshots.map(s => toIstDate(s.fetchedAt)));
    return Array.from(s).sort((a, b) => {
      const [da, ma, ya] = a.split("/").map(Number);
      const [db, mb, yb] = b.split("/").map(Number);
      return new Date(ya, ma - 1, da).getTime() - new Date(yb, mb - 1, db).getTime();
    });
  }, [snapshots]);

  const snapsForDate = useMemo(() =>
    selDate ? snapshots.filter(s => toIstDate(s.fetchedAt) === selDate) : [],
  [snapshots, selDate]);

  const availableTimes = useMemo(() => {
    const s = new Set(snapsForDate.map(s => toIstTime(s.fetchedAt)));
    return Array.from(s).sort();
  }, [snapsForDate]);

  const matchedSnap = useMemo(() =>
    selDate && selTime
      ? snapshots.find(s => toIstDate(s.fetchedAt) === selDate && toIstTime(s.fetchedAt) === selTime)
      : undefined,
  [snapshots, selDate, selTime]);

  // ── QUERY MODE: find snapshot matching typed date+time ────────────────────
  const queriedSnap = useMemo(() => {
    if (!querySubmitted || !isValidDate(queryDate) || !isValidTime(queryTime)) return undefined;
    return snapshots.find(s =>
      toIstDate(s.fetchedAt) === queryDate && toIstTime(s.fetchedAt) === queryTime
    );
  }, [snapshots, queryDate, queryTime, querySubmitted]);

  // ── Fetch full data for matched snapshot (browse or query mode) ───────────
  const activeSnapId = viewMode === "browse" ? matchedSnap?.id : queriedSnap?.id;

  const { data: snapFull, isLoading: loadingFull } = useQuery<SnapshotFull>({
    queryKey: ["/api/snapshots", activeSnapId],
    queryFn: () => apiRequest("GET", `/api/snapshots/${activeSnapId!}`)
      .then((r: any) => r.json ? r.json() : r) as Promise<SnapshotFull>,
    enabled: !!activeSnapId,
  });

  // ── Available expiries for selected snapshot ───────────────────────────────
  const availableExpiries = useMemo(() =>
    snapFull?.expiries.map(e => e.expiry) ?? [],
  [snapFull]);

  // Auto-select first expiry when snapshot loads
  const activeExpiryRaw = viewMode === "browse" ? selExpiry : queryExpiry;
  const activeExpiry = activeExpiryRaw || availableExpiries[0] || "";
  const activeExpirySnap = snapFull?.expiries.find(e => e.expiry === activeExpiry);

  const resetFilters = () => { setSelDate(""); setSelTime(""); setSelExpiry(""); };
  const resetQuery   = () => { setQueryDate(""); setQueryTime(""); setQueryExpiry(""); setQuerySubmitted(false); };

  // Format today's date as DD/MM/YYYY for placeholder
  const todayStr = toIstDate(new Date().toISOString());

  // Current IST time for placeholder
  const nowTimeStr = toIstTime(new Date().toISOString());

  return (
    <div className="h-full overflow-y-auto scrollbar-thin flex flex-col">

      {/* ── Header ── */}
      <div className="px-4 py-3 border-b border-border bg-card/50 flex items-center gap-2 flex-shrink-0 flex-wrap gap-y-1.5">
        <History size={15} className="text-amber-400" />
        <h1 className="text-sm font-semibold">Snapshot History</h1>
        <Badge variant="outline" className="text-[10px]">{snapshots.length} saved</Badge>
        <span className="text-xs text-muted-foreground/50 ml-1">Every 15 min · 19:30–17:15 IST</span>

        {/* Capture Now button */}
        <Button
          size="sm"
          variant="outline"
          onClick={() => captureNow.mutate()}
          disabled={captureNow.isPending}
          data-testid="button-capture-now"
          className="ml-auto h-7 text-xs gap-1.5 border-amber-500/30 text-amber-400 hover:bg-amber-500/10"
        >
          {captureNow.isPending ? (
            <div className="w-3 h-3 border border-amber-400 border-t-transparent rounded-full animate-spin" />
          ) : (
            <Camera size={12} />
          )}
          Capture Now
        </Button>
      </div>

      {/* ── View Mode Toggle ── */}
      <div className="px-4 pt-3 flex gap-2">
        <button
          onClick={() => setViewMode("browse")}
          data-testid="button-mode-browse"
          className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-all flex items-center gap-1.5 ${
            viewMode === "browse"
              ? "border-amber-400 bg-amber-500/15 text-amber-400"
              : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-amber-400/40"
          }`}
        >
          <History size={12} />
          Browse Snapshots
        </button>
        <button
          onClick={() => setViewMode("query")}
          data-testid="button-mode-query"
          className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-all flex items-center gap-1.5 ${
            viewMode === "query"
              ? "border-amber-400 bg-amber-500/15 text-amber-400"
              : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-amber-400/40"
          }`}
        >
          <Zap size={12} />
          Query by Time
        </button>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin p-4 space-y-4">

        {/* ══════════════════════════════════════════════════════════════════
            QUERY MODE — Direct Date + Time input
        ═══════════════════════════════════════════════════════════════════ */}
        {viewMode === "query" && (
          <div className="space-y-4">

            {/* Info card */}
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-xs text-amber-200/80">
              <span className="font-semibold text-amber-400">Query any snapshot instantly.</span>
              {" "}Enter a date and time (IST) to pull up the exact option chain captured at that moment.
              Snapshots are stored every 15 min from 19:30 to 17:15 IST.
            </div>

            {/* Input row */}
            <div className="flex flex-wrap gap-3 items-end">
              {/* Date */}
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-muted-foreground/60 flex items-center gap-1">
                  <CalendarDays size={11} className="text-amber-400" /> Date (DD/MM/YYYY)
                </label>
                <Input
                  data-testid="input-query-date"
                  className={`h-8 w-36 font-mono text-xs bg-card border-border ${
                    queryDate && !isValidDate(queryDate) ? "border-red-500/60 focus-visible:ring-red-500/30" : ""
                  }`}
                  placeholder={todayStr}
                  value={queryDate}
                  maxLength={10}
                  onChange={e => {
                    let v = e.target.value.replace(/[^\d/]/g, "");
                    // Auto-insert slashes
                    if (v.length === 2 && !v.includes("/")) v = v + "/";
                    if (v.length === 5 && v.split("/").length === 2) v = v + "/";
                    setQueryDate(v);
                    setQuerySubmitted(false);
                    setQueryExpiry("");
                  }}
                />
                {queryDate && !isValidDate(queryDate) && (
                  <span className="text-[10px] text-red-400">Invalid date</span>
                )}
              </div>

              {/* Time */}
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-muted-foreground/60 flex items-center gap-1">
                  <Clock size={11} className="text-amber-400" /> Time (HH:MM IST)
                </label>
                <Input
                  data-testid="input-query-time"
                  className={`h-8 w-28 font-mono text-xs bg-card border-border ${
                    queryTime && !isValidTime(queryTime) ? "border-red-500/60 focus-visible:ring-red-500/30" : ""
                  }`}
                  placeholder={nowTimeStr}
                  value={queryTime}
                  maxLength={5}
                  onChange={e => {
                    let v = e.target.value.replace(/[^\d:]/g, "");
                    if (v.length === 2 && !v.includes(":")) v = v + ":";
                    setQueryTime(v);
                    setQuerySubmitted(false);
                    setQueryExpiry("");
                  }}
                />
                {queryTime && !isValidTime(queryTime) && (
                  <span className="text-[10px] text-red-400">Use HH:MM</span>
                )}
              </div>

              {/* Search button */}
              <Button
                data-testid="button-query-search"
                size="sm"
                onClick={() => { setQuerySubmitted(true); setQueryExpiry(""); }}
                disabled={!isValidDate(queryDate) || !isValidTime(queryTime)}
                className="h-8 text-xs gap-1.5 bg-amber-500 hover:bg-amber-400 text-black font-semibold"
              >
                <Search size={12} /> Show Data
              </Button>

              {querySubmitted && (
                <button
                  onClick={resetQuery}
                  className="text-[11px] text-muted-foreground/50 hover:text-red-400 flex items-center gap-1 h-8"
                >
                  <X size={12} /> Clear
                </button>
              )}
            </div>

            {/* ── Query Result ─────────────────────────────────────────── */}
            {querySubmitted && isValidDate(queryDate) && isValidTime(queryTime) && (
              <>
                {!queriedSnap ? (
                  <div className="rounded-lg border border-border bg-card/40 px-4 py-6 text-center space-y-1">
                    <p className="text-sm text-muted-foreground">
                      No snapshot found for <span className="font-mono text-amber-400">{queryDate} {queryTime} IST</span>
                    </p>
                    <p className="text-xs text-muted-foreground/50">
                      Snapshots are saved automatically at every scheduled 15-min slot.
                      You can also click <span className="text-amber-400 font-medium">Capture Now</span> above to save one immediately.
                    </p>
                    {/* Show nearby snapshots */}
                    {snapshots.length > 0 && (() => {
                      const nearby = snapshots
                        .filter(s => toIstDate(s.fetchedAt) === queryDate)
                        .sort((a, b) => a.fetchedAt.localeCompare(b.fetchedAt));
                      return nearby.length > 0 ? (
                        <div className="mt-3 text-xs text-muted-foreground/70">
                          <p className="mb-1">Available times on <span className="font-mono">{queryDate}</span>:</p>
                          <div className="flex flex-wrap gap-1.5 justify-center">
                            {nearby.map(s => {
                              const t = toIstTime(s.fetchedAt);
                              return (
                                <button
                                  key={s.id}
                                  onClick={() => { setQueryTime(t); setQuerySubmitted(true); setQueryExpiry(""); }}
                                  className="px-2 py-0.5 rounded border border-border/60 bg-muted/20 font-mono text-[11px] text-muted-foreground hover:border-amber-400/40 hover:text-amber-400 transition-colors"
                                >
                                  {t}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : null;
                    })()}
                  </div>
                ) : loadingFull ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground py-4">
                    <div className="w-3 h-3 border border-amber-400 border-t-transparent rounded-full animate-spin" />
                    Loading snapshot…
                  </div>
                ) : snapFull ? (
                  <div className="space-y-3">
                    {/* Snapshot header */}
                    <div className="flex items-center gap-3 px-3 py-2 rounded-lg bg-amber-500/5 border border-amber-500/20 text-xs flex-wrap gap-y-1">
                      <Zap size={12} className="text-amber-400" />
                      <span className="font-semibold text-amber-400">Snapshot at {queryDate} {queryTime} IST</span>
                      <span className="text-muted-foreground/60">{snapFull.expiries.length} expiries</span>
                      <button
                        onClick={() => deleteSnap.mutate(queriedSnap.id)}
                        className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground/40 hover:text-red-400 transition-colors"
                      >
                        <Trash2 size={11} /> Delete
                      </button>
                    </div>

                    {/* Expiry tabs */}
                    <div className="flex flex-wrap gap-2">
                      {availableExpiries.map(exp => {
                        const label = (() => {
                          try {
                            const [dd, mm, yyyy] = exp.split("-");
                            return new Date(+yyyy, +mm - 1, +dd).toLocaleDateString("en-IN", {
                              day: "2-digit", month: "short", year: "numeric",
                            });
                          } catch { return exp; }
                        })();
                        const isActive = activeExpiry === exp;
                        return (
                          <button key={exp}
                            onClick={() => setQueryExpiry(exp)}
                            className={`px-3 py-1.5 rounded-md border text-xs font-mono transition-all ${
                              isActive
                                ? "border-amber-400 bg-amber-500/15 text-amber-400 font-semibold"
                                : "border-border bg-card text-muted-foreground hover:border-amber-400/40 hover:text-foreground"
                            }`}>
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Chain table */}
                    {activeExpirySnap && (
                      <div className="space-y-0">
                        <div className="flex items-center gap-3 px-3 py-2 rounded-t-md bg-card border border-border border-b-0 text-xs">
                          <Search size={12} className="text-amber-400" />
                          <span className="font-semibold">BTC Options — {activeExpiry}</span>
                          {activeExpirySnap.spotPrice && (
                            <span className="ml-auto font-mono font-bold text-amber-400">
                              BTC ${activeExpirySnap.spotPrice.toLocaleString()}
                            </span>
                          )}
                        </div>
                        <div className="rounded-b-md border border-border overflow-hidden">
                          <DualChainTable snap={activeExpirySnap} />
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            BROWSE MODE — Chip-based drill-down
        ═══════════════════════════════════════════════════════════════════ */}
        {viewMode === "browse" && (
          <>
            {isLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 rounded-lg bg-muted/30" />
                ))}
              </div>
            ) : snapshots.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-3 text-center">
                <History size={32} className="text-muted-foreground/20" />
                <p className="text-sm text-muted-foreground">No snapshots yet</p>
                <p className="text-xs text-muted-foreground/50">
                  Auto-snapshots fire every 15 min from 19:30 to 17:15 IST.
                  Or click <span className="text-amber-400 font-medium">Capture Now</span> above.
                </p>
              </div>
            ) : (
              <>
                {(selDate || selTime || selExpiry) && (
                  <button onClick={resetFilters}
                    className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-red-400 transition-colors">
                    <X size={12} /> Clear filters
                  </button>
                )}

                {/* STEP 1 — Select Date */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    <CalendarDays size={13} className="text-amber-400" />
                    Step 1 — Select Date
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {availableDates.map(date => (
                      <button key={date}
                        data-testid={`button-date-${date}`}
                        onClick={() => { setSelDate(date); setSelTime(""); setSelExpiry(""); }}
                        className={`px-3 py-1.5 rounded-md border text-xs font-mono transition-all ${
                          selDate === date
                            ? "border-amber-400 bg-amber-500/15 text-amber-400 font-semibold"
                            : "border-border bg-card text-muted-foreground hover:border-amber-400/40 hover:text-foreground"
                        }`}>
                        {date}
                      </button>
                    ))}
                  </div>
                </div>

                {/* STEP 2 — Select Time */}
                {selDate && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                      <Clock size={13} className="text-amber-400" />
                      Step 2 — Select Time (IST)
                      <span className="text-muted-foreground/40 normal-case font-normal ml-1">
                        {availableTimes.length} snapshots on {selDate}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {availableTimes.map(time => (
                        <button key={time}
                          data-testid={`button-time-${time}`}
                          onClick={() => { setSelTime(time); setSelExpiry(""); }}
                          className={`px-3 py-1.5 rounded-md border text-xs font-mono transition-all ${
                            selTime === time
                              ? "border-amber-400 bg-amber-500/15 text-amber-400 font-semibold"
                              : "border-border bg-card text-muted-foreground hover:border-amber-400/40 hover:text-foreground"
                          }`}>
                          {time}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* STEP 3 — Select Expiry */}
                {selDate && selTime && (
                  <div className="space-y-2">
                    {loadingFull ? (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <div className="w-3 h-3 border border-amber-400 border-t-transparent rounded-full animate-spin" />
                        Loading snapshot…
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                          <ChevronRight size={13} className="text-amber-400" />
                          Step 3 — Select Expiry
                          {matchedSnap && (
                            <span className="normal-case font-normal text-muted-foreground/50 ml-1">
                              Snapshot: {toIstFull(matchedSnap.fetchedAt)}
                            </span>
                          )}
                          {matchedSnap && (
                            <button
                              onClick={() => deleteSnap.mutate(matchedSnap.id)}
                              className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground/40 hover:text-red-400 transition-colors">
                              <Trash2 size={11} /> Delete this snapshot
                            </button>
                          )}
                        </div>

                        {availableExpiries.length === 0 ? (
                          <p className="text-xs text-muted-foreground/50">No expiry data in this snapshot</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {availableExpiries.map(exp => {
                              const label = (() => {
                                try {
                                  const [dd, mm, yyyy] = exp.split("-");
                                  return new Date(+yyyy, +mm - 1, +dd).toLocaleDateString("en-IN", {
                                    day: "2-digit", month: "short", year: "numeric",
                                  });
                                } catch { return exp; }
                              })();
                              const isActive = activeExpiry === exp;
                              return (
                                <button key={exp}
                                  onClick={() => setSelExpiry(exp)}
                                  className={`px-3 py-1.5 rounded-md border text-xs font-mono transition-all ${
                                    isActive
                                      ? "border-amber-400 bg-amber-500/15 text-amber-400 font-semibold"
                                      : "border-border bg-card text-muted-foreground hover:border-amber-400/40 hover:text-foreground"
                                  }`}>
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* RESULT — Option Chain Table */}
                {selDate && selTime && activeExpirySnap && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-3 px-3 py-2 rounded-t-md bg-card border border-border border-b-0 text-xs">
                      <Search size={12} className="text-amber-400" />
                      <span className="font-semibold text-foreground">
                        BTC Options — {activeExpiry}
                      </span>
                      <span className="text-muted-foreground/60">
                        Snapshot at
                        <span className="font-mono ml-1 text-amber-400">{selDate} {selTime} IST</span>
                      </span>
                      {activeExpirySnap.spotPrice && (
                        <span className="ml-auto font-mono font-bold text-amber-400">
                          BTC ${activeExpirySnap.spotPrice.toLocaleString()}
                        </span>
                      )}
                    </div>
                    <div className="rounded-b-md border border-border overflow-hidden">
                      <DualChainTable snap={activeExpirySnap} />
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

      </div>
    </div>
  );
}
