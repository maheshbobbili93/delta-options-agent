import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useHashLocation } from "wouter/use-hash-location";
import { ChevronLeft, TrendingUp, TrendingDown } from "lucide-react";
import type { OptionRow } from "@shared/schema";

type Snapshot = {
  id: string;
  label: string;
  underlying: string;
  expiry: string;
  fetchedAt: string;
  data: OptionRow[];
};

function fmt(v: number | null | undefined, dp = 2): string {
  if (v === null || v === undefined) return "—";
  return v.toFixed(dp);
}
function fmtOi(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(2) + "M";
  if (v >= 1_000) return (v / 1_000).toFixed(1) + "K";
  return v.toFixed(0);
}

export default function SnapshotDetail() {
  const [location, navigate] = useHashLocation();
  const id = location.replace("/snapshots/", "").replace(/\?.*/, "");

  const { data: snap, isLoading } = useQuery<Snapshot>({
    queryKey: ["/api/snapshots", id],
    queryFn: () => apiRequest("GET", `/api/snapshots/${id}`) as Promise<Snapshot>,
    enabled: !!id,
  });

  if (isLoading) {
    return (
      <div className="p-6 space-y-3">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-8 rounded bg-muted/50" />
        ))}
      </div>
    );
  }

  if (!snap) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
        Snapshot not found.
      </div>
    );
  }

  const rows: OptionRow[] = Array.isArray(snap.data) ? snap.data : [];
  const spotPrice = rows[0]?.spotPrice ?? null;

  const atmStrike = spotPrice
    ? rows.reduce((prev, curr) =>
        Math.abs(curr.strike - spotPrice) < Math.abs(prev.strike - spotPrice) ? curr : prev
      ).strike
    : null;

  const dt = new Date(snap.fetchedAt);
  const timeStr = dt.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });
  const dateStr = dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-card/50 flex-shrink-0 flex-wrap gap-y-2">
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => navigate("/snapshots")}
        >
          <ChevronLeft size={14} className="mr-0.5" />
          Back
        </Button>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-foreground truncate">{snap.label}</p>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-xs text-muted-foreground font-mono">{dateStr} · {timeStr} IST</span>
            <Badge variant="outline" className="text-[10px] border-border">{snap.underlying}</Badge>
            {snap.expiry && snap.expiry !== "N/A" && (
              <Badge variant="outline" className="text-[10px] border-border font-mono">{snap.expiry}</Badge>
            )}
            <span className="text-[10px] text-muted-foreground/60">{rows.length} strikes</span>
            {spotPrice && (
              <span className="text-[10px] text-primary font-mono">Spot: ${spotPrice.toLocaleString()}</span>
            )}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto scrollbar-thin">
        <table className="w-full text-xs min-w-[900px]">
          <thead className="sticky top-0 bg-card border-b border-border z-10">
            <tr>
              <th colSpan={8} className="py-2 text-center text-call text-[11px] font-semibold border-r border-border/50">
                <TrendingUp size={11} className="inline mr-1" /> CALLS
              </th>
              <th className="py-2 px-2 text-center text-atm text-[11px] font-bold w-24">STRIKE</th>
              <th colSpan={8} className="py-2 text-center text-put text-[11px] font-semibold border-l border-border/50">
                <TrendingDown size={11} className="inline mr-1" /> PUTS
              </th>
            </tr>
            <tr className="text-[10px] text-muted-foreground border-b border-border">
              {["LTP", "Bid", "Ask", "IV", "Δ", "θ", "Vega", "OI"].map((h) => (
                <th key={`c-${h}`} className="px-1.5 py-1.5 text-right font-medium">{h}</th>
              ))}
              <th className="px-2 py-1.5 text-center font-bold text-foreground">—</th>
              {["OI", "Vega", "θ", "Δ", "IV", "Ask", "Bid", "LTP"].map((h) => (
                <th key={`p-${h}`} className="px-1.5 py-1.5 text-right font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isAtm = row.strike === atmStrike;
              const atmClass = isAtm ? "bg-atm-subtle" : "";
              const iv = row.callIv;
              const ivColor = iv !== null ? (iv > 1.0 ? "text-orange-400" : iv > 0.5 ? "text-yellow-400" : "text-iv") : "text-muted-foreground/50";
              const piv = row.putIv;
              const pivColor = piv !== null ? (piv > 1.0 ? "text-orange-400" : piv > 0.5 ? "text-yellow-400" : "text-iv") : "text-muted-foreground/50";
              return (
                <tr key={row.strike} className={`border-b border-border/40 hover:bg-accent/30 ${atmClass}`}>
                  <td className="table-cell-num text-call">{fmt(row.callLtp)}</td>
                  <td className="table-cell-num text-muted-foreground">{fmt(row.callBid)}</td>
                  <td className="table-cell-num text-muted-foreground">{fmt(row.callAsk)}</td>
                  <td className={`table-cell-num ${ivColor}`}>{row.callIv !== null ? (row.callIv * 100).toFixed(1) + "%" : "—"}</td>
                  <td className="table-cell-num text-call">{fmt(row.callDelta, 3)}</td>
                  <td className="table-cell-num text-muted-foreground">{fmt(row.callTheta, 3)}</td>
                  <td className="table-cell-num text-muted-foreground">{fmt(row.callVega, 3)}</td>
                  <td className="table-cell-num text-muted-foreground/70">{fmtOi(row.callOi)}</td>
                  <td className={`table-cell-strike px-2 ${isAtm ? "text-atm" : "text-foreground"}`}>
                    {row.strike.toLocaleString()}
                    {isAtm && <span className="ml-1 text-[9px] text-atm">ATM</span>}
                  </td>
                  <td className="table-cell-num text-muted-foreground/70">{fmtOi(row.putOi)}</td>
                  <td className="table-cell-num text-muted-foreground">{fmt(row.putVega, 3)}</td>
                  <td className="table-cell-num text-muted-foreground">{fmt(row.putTheta, 3)}</td>
                  <td className="table-cell-num text-put">{fmt(row.putDelta, 3)}</td>
                  <td className={`table-cell-num ${pivColor}`}>{row.putIv !== null ? (row.putIv * 100).toFixed(1) + "%" : "—"}</td>
                  <td className="table-cell-num text-muted-foreground">{fmt(row.putAsk)}</td>
                  <td className="table-cell-num text-muted-foreground">{fmt(row.putBid)}</td>
                  <td className="table-cell-num text-put">{fmt(row.putLtp)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
