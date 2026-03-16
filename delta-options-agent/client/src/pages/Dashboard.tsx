import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import {
  RefreshCw, Camera, AlertTriangle, Activity, Clock, ChevronUp, ChevronDown,
} from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────
interface OptionSide {
  symbol: string | null;
  bid: number | null;
  bidQty: number | null;
  bidIv: number | null;
  markPrice: number | null;
  markIv: number | null;
  ask: number | null;
  askQty: number | null;
  askIv: number | null;
  ltp: number | null;
  oi: number | null;
  oiValue: number | null;
  volume: number | null;
  delta: number | null;
  theta: number | null;
  vega: number | null;
  gamma: number | null;
  iv: number | null;
}

interface StrikeRow {
  strike: number;
  isAtm: boolean;
  call: OptionSide;
  put: OptionSide;
}

interface ExpirySnapshot {
  expiry: string;
  spotPrice: number | null;
  fetchedAt: string;
  atmStrike: number | null;
  strikeRows: StrikeRow[];
  daysLabel?: string;
}

interface LiveChainResult {
  ok: boolean;
  expiries: ExpirySnapshot[];
  error?: string;
}

// ─── Schedule (88 slots: 19:30 IST → 17:15 IST next day, every 15 min) ───────
const SCHEDULE: string[] = [];
for (let h = 19, m = 30; h < 24; ) {
  SCHEDULE.push(`${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}`);
  m += 15; if (m >= 60) { m = 0; h++; }
}
for (let h = 0, m = 0; h < 17 || (h === 17 && m <= 15); ) {
  SCHEDULE.push(`${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}`);
  m += 15; if (m >= 60) { m = 0; h++; }
}

// ─── Format helpers ───────────────────────────────────────────────────────────
const f = (v: number | null | undefined, dp = 2): string =>
  v == null ? "—" : v.toFixed(dp);

const fOi = (v: number | null | undefined): string => {
  if (v == null) return "—";
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(2) + "M";
  if (v >= 1_000) return (v / 1_000).toFixed(1) + "K";
  return v.toFixed(0);
};

const fIv = (v: number | null | undefined): string =>
  v == null ? "—" : (v * 100 > 1 ? v.toFixed(1) : (v * 100).toFixed(1)) + "%";

const fPrice = (v: number | null | undefined): string =>
  v == null ? "—" : v.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// ─── Color helpers ────────────────────────────────────────────────────────────
const ivColor = (iv: number | null): string => {
  if (iv == null) return "text-muted-foreground/40";
  // iv is raw (e.g. 0.57 = 57%)
  const pct = iv > 10 ? iv : iv * 100;
  if (pct > 100) return "text-orange-400";
  if (pct > 60)  return "text-yellow-400";
  return "text-sky-400";
};

// ─── Dual-side Strike Row ─────────────────────────────────────────────────────
function DualStrikeRow({ row, spotPrice }: { row: StrikeRow; spotPrice: number | null }) {
  const { call, put } = row;
  const isAtm = row.isAtm;

  // ITM detection
  const callItm = spotPrice != null && row.strike < spotPrice;
  const putItm  = spotPrice != null && row.strike > spotPrice;

  const atmRowCls = isAtm
    ? "bg-amber-500/8 border-y border-amber-500/30"
    : "";
  const callBg = !isAtm && callItm ? "bg-emerald-500/4" : "";
  const putBg  = !isAtm && putItm  ? "bg-red-500/4"     : "";

  const callLtpCls = isAtm ? "text-amber-400" : "text-emerald-400";
  const putLtpCls  = isAtm ? "text-amber-400" : "text-red-400";

  // helpers for Bid(Price/IV) combined cell
  const bidCell = (side: OptionSide, isCall: boolean) => (
    <td className={`px-2 py-1.5 text-right min-w-[80px] ${isCall ? callBg : putBg}`}>
      <div className={`font-mono text-xs ${isCall ? "text-emerald-300" : "text-red-300"}`}>
        {fPrice(side.bid)}
      </div>
      <div className="font-mono text-[10px] text-muted-foreground/60">
        {side.bidIv != null ? fIv(side.bidIv) : (side.iv != null ? fIv(side.iv) : "—")}
      </div>
    </td>
  );

  const markCell = (side: OptionSide, bg: string) => (
    <td className={`px-2 py-1.5 text-center min-w-[80px] ${bg}`}>
      <div className="font-mono text-xs text-foreground/80">{fPrice(side.markPrice)}</div>
      <div className={`font-mono text-[10px] ${ivColor(side.markIv ?? side.iv)}`}>
        {side.markIv != null ? fIv(side.markIv) : (side.iv != null ? fIv(side.iv) : "—")}
      </div>
    </td>
  );

  const askCell = (side: OptionSide, isCall: boolean) => (
    <td className={`px-2 py-1.5 text-left min-w-[80px] ${isCall ? callBg : putBg}`}>
      <div className={`font-mono text-xs ${isCall ? "text-emerald-400/80" : "text-red-400/80"}`}>
        {fPrice(side.ask)}
      </div>
      <div className="font-mono text-[10px] text-muted-foreground/60">
        {side.askIv != null ? fIv(side.askIv) : "—"}
      </div>
    </td>
  );

  return (
    <tr
      className={`border-b border-border/20 transition-colors group text-xs hover:bg-muted/10 ${atmRowCls}`}
      data-testid={`row-${row.strike}`}
    >
      {/* ── CALLS SIDE (left → right: OI | AskQty | Bid | Mark | Ask) ── */}

      {/* Call OI */}
      <td className={`px-2 py-1.5 text-right font-mono text-muted-foreground/70 min-w-[60px] ${callBg}`}>
        {fOi(call.oiValue ?? call.oi)}
      </td>

      {/* Call Ask Qty */}
      <td className={`px-2 py-1.5 text-right font-mono text-[11px] text-muted-foreground/50 min-w-[50px] ${callBg}`}>
        {call.askQty != null ? call.askQty.toFixed(3) : "—"}
      </td>

      {/* Call Bid (Price / IV) */}
      {bidCell(call, true)}

      {/* Call Mark (Price / IV) */}
      {markCell(call, callBg)}

      {/* Call Ask (Price / IV) */}
      {askCell(call, true)}

      {/* ── STRIKE CENTER ── */}
      <td className={`px-3 py-1.5 text-center font-mono font-bold min-w-[90px] select-none ${
        isAtm
          ? "text-amber-400 text-sm"
          : callItm
          ? "text-emerald-300/80 text-xs"
          : putItm
          ? "text-red-300/80 text-xs"
          : "text-foreground text-xs"
      }`}>
        {row.strike.toLocaleString()}
        {isAtm && (
          <span className="block text-[9px] text-amber-500/80 font-normal leading-none mt-0.5">ATM</span>
        )}
      </td>

      {/* ── PUTS SIDE (left → right: Bid | Mark | Ask | BidQty | OI) ── */}

      {/* Put Bid (Price / IV) */}
      {bidCell(put, false)}

      {/* Put Mark (Price / IV) */}
      {markCell(put, putBg)}

      {/* Put Ask (Price / IV) */}
      {askCell(put, false)}

      {/* Put Bid Qty */}
      <td className={`px-2 py-1.5 text-left font-mono text-[11px] text-muted-foreground/50 min-w-[50px] ${putBg}`}>
        {put.bidQty != null ? put.bidQty.toFixed(3) : "—"}
      </td>

      {/* Put OI */}
      <td className={`px-2 py-1.5 text-left font-mono text-muted-foreground/70 min-w-[60px] ${putBg}`}>
        {fOi(put.oiValue ?? put.oi)}
      </td>
    </tr>
  );
}

// ─── Expiry Chain Table ────────────────────────────────────────────────────────
function ExpiryChainTable({ snap }: { snap: ExpirySnapshot }) {
  const rows = snap.strikeRows ?? [];

  const totalCallOi = rows.reduce((s, r) => s + (r.call.oi ?? 0), 0);
  const totalPutOi  = rows.reduce((s, r) => s + (r.put.oi ?? 0), 0);
  const pcr = totalCallOi > 0 ? (totalPutOi / totalCallOi).toFixed(2) : "—";
  const pcrNum = parseFloat(pcr);

  // Parse expiry for display: "27-03-2026" → "27 Mar 2026"
  const expiryDisplay = (() => {
    try {
      const [dd, mm, yyyy] = snap.expiry.split("-");
      return new Date(+yyyy, +mm - 1, +dd).toLocaleDateString("en-IN", {
        day: "2-digit", month: "short", year: "numeric",
      });
    } catch { return snap.expiry; }
  })();

  // Time to expiry
  const timeToExpiry = (() => {
    try {
      const [dd, mm, yyyy] = snap.expiry.split("-").map(Number);
      const expMs = new Date(yyyy, mm - 1, dd, 10, 0, 0).getTime(); // ~10am expiry
      const diffMs = expMs - Date.now();
      if (diffMs <= 0) return "Expired";
      const days = Math.floor(diffMs / 86_400_000);
      const hrs  = Math.floor((diffMs % 86_400_000) / 3_600_000);
      const mins = Math.floor((diffMs % 3_600_000) / 60_000);
      return `${days}d ${hrs}h ${mins}m`;
    } catch { return ""; }
  })();

  const fetchedIst = new Date(snap.fetchedAt).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata", hour12: false,
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });

  return (
    <div className="flex flex-col gap-0">
      {/* ── Stats bar ── */}
      <div className="flex items-center gap-5 px-3 py-2 bg-card/80 border-b border-border text-xs flex-wrap gap-y-1">
        {/* Underlying asset / BTC spot */}
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground/70 text-[11px]">Underlying</span>
          <span className="font-mono font-bold text-amber-400 text-sm">
            BTC
          </span>
          <span className="font-mono font-bold text-foreground text-sm">
            {snap.spotPrice ? `$${snap.spotPrice.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}` : "—"}
          </span>
        </div>

        <div className="w-px h-4 bg-border/60" />

        {/* ATM */}
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground/70 text-[11px]">ATM Strike</span>
          <span className="font-mono font-semibold text-amber-400">{snap.atmStrike?.toLocaleString() ?? "—"}</span>
        </div>

        <div className="w-px h-4 bg-border/60" />

        {/* Expiry date */}
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground/70 text-[11px]">Expiry</span>
          <span className="font-mono text-foreground/90">{expiryDisplay}</span>
        </div>

        {/* Time to expiry */}
        {timeToExpiry && (
          <>
            <div className="w-px h-4 bg-border/60" />
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground/70 text-[11px]">Time Left</span>
              <span className="font-mono text-sky-400">{timeToExpiry}</span>
            </div>
          </>
        )}

        <div className="w-px h-4 bg-border/60" />

        {/* PCR */}
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground/70 text-[11px]">PCR</span>
          <span className={`font-mono font-semibold ${
            !isNaN(pcrNum) && pcrNum > 1 ? "text-emerald-400" : pcrNum < 0.7 ? "text-red-400" : "text-foreground"
          }`}>{pcr}</span>
        </div>

        <div className="w-px h-4 bg-border/60" />

        {/* Call OI / Put OI */}
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground/70 text-[11px]">Call OI</span>
          <span className="font-mono text-emerald-400">{fOi(totalCallOi)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground/70 text-[11px]">Put OI</span>
          <span className="font-mono text-red-400">{fOi(totalPutOi)}</span>
        </div>

        {/* Fetch time */}
        <div className="ml-auto flex items-center gap-1 text-muted-foreground/60">
          <Clock size={10} />
          <span className="font-mono text-[11px]">{fetchedIst} IST</span>
        </div>
      </div>

      {/* ── Option Chain Table ── */}
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full text-xs border-collapse" style={{ minWidth: "860px" }}>
          {/* Column group labels */}
          <thead>
            <tr className="bg-[hsl(220_20%_7%)]">
              <th colSpan={5} className="py-1.5 text-center text-[11px] font-semibold text-emerald-400/80 border-b border-emerald-500/20">
                ▲ CALLS
              </th>
              <th className="py-1.5 text-center text-[11px] font-bold text-amber-400 border-b border-amber-500/20 px-2">
                STRIKE
              </th>
              <th colSpan={5} className="py-1.5 text-center text-[11px] font-semibold text-red-400/80 border-b border-red-500/20">
                ▼ PUTS
              </th>
            </tr>
            <tr className="bg-[hsl(220_20%_8%)] border-b border-border text-[10px] text-muted-foreground/70">
              {/* CALLS headers — reversed (OI on far left, Ask towards center) */}
              <th className="px-2 py-2 text-right font-medium">OI</th>
              <th className="px-2 py-2 text-right font-medium">Ask Qty</th>
              <th className="px-2 py-2 text-right font-medium">Bid (Price / IV)</th>
              <th className="px-2 py-2 text-center font-medium">Mark (Price / IV)</th>
              <th className="px-2 py-2 text-left font-medium">Ask (Price / IV)</th>

              {/* CENTER */}
              <th className="px-3 py-2 text-center font-semibold text-amber-400/80">Strike ↕</th>

              {/* PUTS headers — mirrored */}
              <th className="px-2 py-2 text-right font-medium">Bid (Price / IV)</th>
              <th className="px-2 py-2 text-center font-medium">Mark (Price / IV)</th>
              <th className="px-2 py-2 text-left font-medium">Ask (Price / IV)</th>
              <th className="px-2 py-2 text-left font-medium">Bid Qty</th>
              <th className="px-2 py-2 text-left font-medium">OI</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={11} className="text-center py-12 text-muted-foreground">
                  No option chain data for this expiry
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <DualStrikeRow
                  key={row.strike}
                  row={row}
                  spotPrice={snap.spotPrice}
                />
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Skeleton ─────────────────────────────────────────────────────────────────
function SkeletonTable() {
  return (
    <div className="overflow-hidden border border-border rounded-md">
      <table className="w-full">
        <tbody>
          {Array.from({ length: 20 }).map((_, i) => (
            <tr key={i} className="border-b border-border/20">
              {Array.from({ length: 11 }).map((__, j) => (
                <td key={j} className="px-2 py-2">
                  <Skeleton className="h-3 w-12 bg-muted/30" />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Main Dashboard ────────────────────────────────────────────────────────────
export default function Dashboard() {
  const [activeExpiry, setActiveExpiry] = useState<string>("");
  const [lastFetch, setLastFetch] = useState<Date | null>(null);
  const { toast } = useToast();
  const qc = useQueryClient();

  // IST live clock
  const [istTime, setIstTime] = useState("");
  useEffect(() => {
    const tick = () =>
      setIstTime(new Date().toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata", hour12: false,
      }));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  // Next scheduled snapshot slot
  const hhmm = istTime.slice(0, 5);
  const nextSlot = SCHEDULE.find((t) => t > hhmm);

  // Fetch live chain
  const { data: chain, isLoading, isFetching, error, refetch } = useQuery<LiveChainResult>({
    queryKey: ["/api/live-chain"],
    queryFn: () => apiRequest("GET", "/api/live-chain?underlying=BTC").then(r => (r as any).json ? (r as any).json() : r) as Promise<LiveChainResult>,
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000,
  });

  // Auto-select first expiry
  useEffect(() => {
    if (chain?.expiries?.length && !activeExpiry) {
      setActiveExpiry(chain.expiries[0].expiry);
    }
  }, [chain?.expiries]);

  // Snapshot mutation
  const takeSnapshot = useMutation({
    mutationFn: () => apiRequest("POST", "/api/snapshots", { underlying: "BTC" }).then((r: any) => r.json ? r.json() : r),
    onSuccess: (d: any) => {
      qc.invalidateQueries({ queryKey: ["/api/snapshots"] });
      setLastFetch(new Date());
      toast({ title: "Snapshot saved", description: `${d.expiryCount} expiries captured` });
    },
    onError: (e: any) => toast({ title: "Snapshot failed", description: e.message, variant: "destructive" }),
  });

  const handleRefresh = () => { refetch(); setLastFetch(new Date()); };

  const expiries = chain?.expiries ?? [];
  const activeSnap = expiries.find((e) => e.expiry === activeExpiry) ?? expiries[0];

  // BTC spot from active snap
  const btcSpot = activeSnap?.spotPrice;

  return (
    <div className="flex flex-col h-full overflow-hidden">

      {/* ── TOP HEADER BAR ── */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-border bg-card/60 backdrop-blur-sm flex-shrink-0 flex-wrap gap-y-1.5">
        {/* Logo / Title */}
        <div className="flex items-center gap-2">
          <Activity size={14} className="text-amber-400" />
          <span className="text-sm font-semibold text-foreground">Delta Options</span>
          <Badge variant="outline" className="text-[10px] border-amber-400/30 text-amber-400/70 px-1.5">BTC</Badge>
        </div>

        {/* BTC spot price — prominent */}
        {btcSpot && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/20">
            <span className="text-[11px] text-amber-400/70 font-medium">BTC</span>
            <span className="font-mono font-bold text-amber-400 text-sm">
              ${btcSpot.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
            </span>
          </div>
        )}

        {/* IST Clock */}
        <div className="flex items-center gap-1 text-xs text-muted-foreground border border-border/40 rounded px-2 py-0.5">
          <Clock size={11} className="text-amber-400/60" />
          <span className="font-mono">{istTime} IST</span>
        </div>

        {/* Next auto slot */}
        {nextSlot && (
          <Badge variant="outline" className="text-[10px] border-border text-muted-foreground/60">
            Next auto: {nextSlot}
          </Badge>
        )}

        {/* Last fetched */}
        {lastFetch && (
          <span className="hidden sm:block text-[11px] text-muted-foreground/50 font-mono">
            Updated {lastFetch.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false })}
          </span>
        )}

        {/* Actions */}
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="outline" className="h-7 text-xs border-border"
            onClick={handleRefresh} disabled={isFetching} data-testid="button-refresh">
            <RefreshCw size={11} className={`mr-1 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button size="sm" className="h-7 text-xs bg-amber-500 text-black hover:bg-amber-400"
            onClick={() => takeSnapshot.mutate()} disabled={takeSnapshot.isPending || isLoading}
            data-testid="button-snapshot">
            <Camera size={11} className="mr-1" />
            {takeSnapshot.isPending ? "Saving…" : "Snapshot"}
          </Button>
        </div>
      </div>

      {/* ── ERROR ── */}
      {error && (
        <div className="mx-4 mt-2 p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-xs text-destructive flex items-center gap-2">
          <AlertTriangle size={13} />
          {(error as any).message || "Failed to load option chain. Check API credentials."}
        </div>
      )}

      {/* ── EXPIRY TABS ── */}
      <div className="flex-shrink-0 border-b border-border bg-[hsl(220_20%_8%)] overflow-x-auto scrollbar-thin">
        <div className="flex items-stretch min-w-max">
          {isLoading
            ? Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-28 mx-1 my-1 rounded bg-muted/30" />
              ))
            : expiries.map((exp) => {
                const isActive = exp.expiry === activeExpiry || (!activeExpiry && exp === expiries[0]);

                // Pretty print expiry: "27-03-2026" → "27 Mar"
                const expShort = (() => {
                  try {
                    const [dd, mm, yyyy] = exp.expiry.split("-");
                    return new Date(+yyyy, +mm - 1, +dd).toLocaleDateString("en-IN", {
                      day: "2-digit", month: "short",
                    });
                  } catch { return exp.expiry; }
                })();

                return (
                  <button
                    key={exp.expiry}
                    data-testid={`tab-${exp.expiry}`}
                    onClick={() => setActiveExpiry(exp.expiry)}
                    className={`flex flex-col items-center justify-center px-4 py-2 border-b-2 transition-all text-xs font-medium whitespace-nowrap min-w-[88px] ${
                      isActive
                        ? "border-amber-400 text-amber-400 bg-amber-500/8"
                        : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/20"
                    }`}
                  >
                    <span className={`font-mono font-semibold ${isActive ? "text-amber-400" : ""}`}>{expShort}</span>
                    {exp.daysLabel && (
                      <span className={`text-[9px] mt-0.5 ${
                        exp.daysLabel.includes("TODAY")    ? "text-red-400" :
                        exp.daysLabel.includes("TOMORROW") ? "text-yellow-400" :
                        "text-muted-foreground/50"
                      }`}>
                        {exp.daysLabel}
                      </span>
                    )}
                  </button>
                );
              })
          }
        </div>
      </div>

      {/* ── CHAIN TABLE AREA ── */}
      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {isLoading ? (
          <div className="p-3"><SkeletonTable /></div>
        ) : expiries.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3">
            <AlertTriangle size={24} className="text-muted-foreground/30" />
            <p className="text-sm text-muted-foreground">No option chain data</p>
            <Button size="sm" variant="outline" className="text-xs" onClick={handleRefresh}>
              <RefreshCw size={11} className="mr-1" /> Load Now
            </Button>
          </div>
        ) : activeSnap ? (
          <ExpiryChainTable snap={activeSnap} />
        ) : null}
      </div>

      {/* ── FOOTER ── */}
      <div className="flex items-center justify-between px-4 py-1.5 border-t border-border bg-card/20 flex-shrink-0 text-[11px]">
        <span className="text-muted-foreground/50">
          {expiries.length > 0 ? `${expiries.length} expiries · ${activeSnap?.strikeRows?.length ?? 0} strikes · Auto 19:30–17:15 IST every 15m` : ""}
        </span>
        <a href="https://www.perplexity.ai/computer" target="_blank" rel="noopener noreferrer"
          className="text-muted-foreground/40 hover:text-amber-400/60 transition-colors">
          Created with Perplexity Computer
        </a>
      </div>
    </div>
  );
}
