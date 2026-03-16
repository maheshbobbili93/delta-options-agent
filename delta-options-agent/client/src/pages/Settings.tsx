import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ShieldCheck, Clock, Calendar, Activity } from "lucide-react";

// 88 slots: 19:30 IST → 17:15 IST next day, every 15 min
const SCHEDULE_TIMES: string[] = [];
for (let h = 19, m = 30; h < 24; ) {
  SCHEDULE_TIMES.push(`${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}`);
  m += 15; if (m >= 60) { m = 0; h++; }
}
for (let h = 0, m = 0; h < 17 || (h === 17 && m <= 15); ) {
  SCHEDULE_TIMES.push(`${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}`);
  m += 15; if (m >= 60) { m = 0; h++; }
}

export default function Settings() {
  const { data: scheduleData } = useQuery<{ times: string[]; firedToday: string[]; totalSlots: number; currentIst: string }>({
    queryKey: ["/api/schedule"],
    refetchInterval: 60_000,
  });

  const triggeredTimes = new Set(scheduleData?.firedToday ?? []);

  return (
    <div className="h-full overflow-y-auto scrollbar-thin p-6 space-y-5">
      <div>
        <h1 className="text-base font-semibold text-foreground">Settings & Schedule</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Agent configuration and auto-snapshot schedule for BTC options
        </p>
      </div>

      {/* API Status */}
      <Card className="bg-card border-border max-w-lg">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-emerald-400" />
            <CardTitle className="text-sm">API Credentials</CardTitle>
            <Badge variant="outline" className="text-emerald-400 border-emerald-400/30 ml-auto text-[11px]">
              Active
            </Badge>
          </div>
          <CardDescription className="text-xs">
            Delta Exchange India API connected. Credentials are pre-configured.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <div className="flex items-center gap-2 rounded-md bg-muted/40 border border-border px-3 py-2">
            <span className="text-muted-foreground w-20">API Key</span>
            <span className="font-mono text-foreground/80">XCVaZxAFDRGT••••••••••••</span>
          </div>
          <div className="flex items-center gap-2 rounded-md bg-muted/40 border border-border px-3 py-2">
            <span className="text-muted-foreground w-20">Exchange</span>
            <span className="font-mono text-foreground/80">Delta Exchange India (api.india.delta.exchange)</span>
          </div>
          <p className="text-muted-foreground/60 text-[11px] pt-1">
            ⚠ Consider regenerating your API key since it was shared in chat.
            Visit{" "}
            <a href="https://www.delta.exchange/app/account/manageapikeys"
              target="_blank" rel="noopener noreferrer"
              className="text-amber-400 hover:underline">
              delta.exchange → Manage API Keys
            </a>{" "}
            to rotate it.
          </p>
        </CardContent>
      </Card>

      {/* Data Config */}
      <Card className="bg-card border-border max-w-lg">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Activity size={16} className="text-amber-400" />
            <CardTitle className="text-sm">Data Configuration</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {[
            ["Underlying", "BTC (Bitcoin)"],
            ["Strike Selection", "ATM + 12 OTM Calls (C+1 to C+12) + 12 OTM Puts (P+1 to P+12)"],
            ["Total Strikes", "26 per expiry (1 ATM call + 1 ATM put + 12 OTM calls + 12 OTM puts)"],
            ["Expiries", "All available monthly expiries on Delta Exchange"],
            ["Data Fields", "LTP, Mark, Bid, Ask, IV, Delta, Theta, Vega, Gamma, OI, Volume"],
          ].map(([label, value]) => (
            <div key={label} className="flex items-start gap-2 rounded-md bg-muted/40 border border-border px-3 py-2">
              <span className="text-muted-foreground w-32 flex-shrink-0">{label}</span>
              <span className="text-foreground/85">{value}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Auto-Schedule */}
      <Card className="bg-card border-border max-w-lg">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Clock size={16} className="text-amber-400" />
            <CardTitle className="text-sm">Auto-Snapshot Schedule</CardTitle>
          </div>
          <CardDescription className="text-xs">
            88 auto-snapshots daily — every 15 minutes from 7:30 PM to 5:15 PM IST next day.
            Captures ATM + 12 OTM calls + 12 OTM puts across all expiries.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {scheduleData?.currentIst && (
            <p className="text-[11px] text-muted-foreground/70 mb-3 font-mono">
              Current IST: <span className="text-amber-400">{scheduleData.currentIst}</span>
              {" "}·{" "}
              {(scheduleData?.firedToday?.length ?? 0)} fired today
            </p>
          )}
          <div className="grid grid-cols-6 gap-1.5 max-h-64 overflow-y-auto scrollbar-thin pr-1">
            {SCHEDULE_TIMES.map((t) => {
              const fired = triggeredTimes.has(t);
              const isCurrent = scheduleData?.currentIst === t;
              return (
                <div key={t}
                  className={`rounded border px-1.5 py-1 text-[11px] font-mono text-center transition-colors ${
                    isCurrent
                      ? "border-amber-400/60 bg-amber-400/15 text-amber-400 ring-1 ring-amber-400/30"
                      : fired
                      ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-400"
                      : "border-border bg-muted/30 text-muted-foreground/60"
                  }`}>
                  {t}
                  {fired && !isCurrent && <span className="block text-[8px] leading-none mt-0.5">✓</span>}
                  {isCurrent && <span className="block text-[8px] leading-none mt-0.5">NOW</span>}
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-muted-foreground mt-3">
            88 snapshots/day · 19:30 IST to 17:15 IST next day · Every 15 minutes
          </p>
        </CardContent>
      </Card>

      {/* Calendar */}
      <Card className="bg-card border-border max-w-lg">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Calendar size={16} className="text-amber-400" />
            <CardTitle className="text-sm">How Snapshots Work</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="text-xs space-y-2 text-muted-foreground">
          <p>1. At each scheduled time, the agent fetches all live BTC option expiries from Delta Exchange.</p>
          <p>2. For each expiry, it identifies the ATM strike (closest to current BTC spot price).</p>
          <p>3. It then captures 12 OTM calls (strikes above ATM) and 12 OTM puts (strikes below ATM).</p>
          <p>4. All data is saved as a snapshot — viewable in the Snapshots tab anytime.</p>
          <p>5. Use the "Snapshot" button on the Live Chain page to capture manually at any time.</p>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground/40">
        <a href="https://www.perplexity.ai/computer" target="_blank" rel="noopener noreferrer"
          className="hover:text-amber-400/70">Created with Perplexity Computer</a>
      </p>
    </div>
  );
}
