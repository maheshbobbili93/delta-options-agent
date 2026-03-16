import type { Express } from "express";
import { Server } from "http";
import { storage } from "./storage";
import { fetchAllExpiries, fetchExpiryChain, fetchExpiries } from "./delta";

const API_KEY = "XCVaZxAFDRGThxKWohuEmUURzidgTB";
const API_SECRET = "EpZGb52vZQGSPU3yZ75DoLWu0OWC5mQ4p9HyXKOkgx3B0WLQqa5chpsq2MZg";

// Pre-load credentials on startup
storage.setApiCredentials(API_KEY, API_SECRET);

// ─── Schedule: 19:30 IST → 17:15 IST next day, every 15 min (88 slots) ────────
const SCHEDULE_TIMES_IST: string[] = [];
// Evening block: 19:30 – 23:45
for (let h = 19, m = 30; h < 24; ) {
  SCHEDULE_TIMES_IST.push(`${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}`);
  m += 15;
  if (m >= 60) { m = 0; h++; }
}
// Night/morning/afternoon block: 00:00 – 17:15
for (let h = 0, m = 0; h < 17 || (h === 17 && m <= 15); ) {
  SCHEDULE_TIMES_IST.push(`${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}`);
  m += 15;
  if (m >= 60) { m = 0; h++; }
}

/** Get IST time string HH:MM */
function getIstHHMM(): string {
  return new Date().toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).slice(0, 5);
}

/** Get IST date string YYYY-MM-DD */
function getIstDate(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

let schedulerStarted = false;
const triggeredKeys = new Set<string>();

function startScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  setInterval(async () => {
    const apiKey = storage.getApiKey();
    const apiSecret = storage.getApiSecret();
    if (!apiKey || !apiSecret) return;

    const hhmm = getIstHHMM();
    const dateKey = getIstDate();
    const key = `${hhmm}_${dateKey}`;

    if (SCHEDULE_TIMES_IST.includes(hhmm) && !triggeredKeys.has(key)) {
      triggeredKeys.add(key);
      console.log(`[Scheduler] Auto-snapshot at ${hhmm} IST`);
      try {
        const expiries = await fetchAllExpiries("BTC", apiKey, apiSecret);
        storage.createSnapshot({
          label: `Auto ${hhmm} IST`,
          underlying: "BTC",
          fetchedAt: new Date().toISOString(),
          expiries,
        });
        console.log(`[Scheduler] Saved ${expiries.length} expiries`);
      } catch (e: any) {
        console.error(`[Scheduler] Error: ${e.message}`);
      }
    }

    // Prune old keys (keep only today's)
    for (const k of triggeredKeys) {
      if (!k.endsWith(dateKey)) triggeredKeys.delete(k);
    }
  }, 30_000);
}

// ─── Helper: days to expiry label ───────────────────────────────────────────
function expiryDaysLabel(expiry: string): string {
  // expiry = "DD-MM-YYYY"
  const [dd, mm, yyyy] = expiry.split("-").map(Number);
  const expDate = new Date(Date.UTC(yyyy, mm - 1, dd));
  const nowIst = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const todayIst = new Date(Date.UTC(nowIst.getFullYear(), nowIst.getMonth(), nowIst.getDate()));
  const diffMs = expDate.getTime() - todayIst.getTime();
  const diffDays = Math.round(diffMs / 86_400_000);
  if (diffDays === 0) return "🔴 Expiry TODAY";
  if (diffDays === 1) return "🟡 Expiry TOMORROW";
  if (diffDays < 0) return `Expired ${Math.abs(diffDays)}d ago`;
  return `${diffDays} days to expiry`;
}

export function registerRoutes(httpServer: Server, app: Express) {
  startScheduler();

  // ── Credentials ──────────────────────────────────────────────────────────
  app.post("/api/credentials", (req, res) => {
    const { apiKey, apiSecret } = req.body;
    if (!apiKey || !apiSecret) return res.status(400).json({ error: "Both required" });
    storage.setApiCredentials(apiKey.trim(), apiSecret.trim());
    return res.json({ ok: true });
  });

  app.get("/api/credentials/status", (_req, res) => {
    return res.json({ configured: !!storage.getApiKey() });
  });

  // ── Expiries ──────────────────────────────────────────────────────────────
  app.get("/api/expiries", async (req, res) => {
    const apiKey = storage.getApiKey()!;
    const apiSecret = storage.getApiSecret()!;
    const underlying = (req.query.underlying as string) || "BTC";
    try {
      const expiries = await fetchExpiries(underlying, apiKey, apiSecret);
      const withLabels = expiries.map(e => ({ expiry: e, label: expiryDaysLabel(e) }));
      return res.json({ expiries, withLabels });
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
    }
  });

  // ── Live chain: all expiries ──────────────────────────────────────────────
  app.get("/api/live-chain", async (req, res) => {
    const apiKey = storage.getApiKey()!;
    const apiSecret = storage.getApiSecret()!;
    const underlying = (req.query.underlying as string) || "BTC";
    try {
      const expiries = await fetchAllExpiries(underlying, apiKey, apiSecret);
      // Attach days-to-expiry label to each snapshot
      const withLabels = expiries.map(e => ({
        ...e,
        daysLabel: expiryDaysLabel(e.expiry),
      }));
      return res.json({ ok: true, expiries: withLabels });
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
    }
  });

  // ── Live chain: single expiry ─────────────────────────────────────────────
  app.get("/api/live-chain/:expiry", async (req, res) => {
    const apiKey = storage.getApiKey()!;
    const apiSecret = storage.getApiSecret()!;
    const underlying = (req.query.underlying as string) || "BTC";
    try {
      const data = await fetchExpiryChain(underlying, req.params.expiry, apiKey, apiSecret);
      return res.json({ ok: true, ...data, daysLabel: expiryDaysLabel(req.params.expiry) });
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
    }
  });

  // ── Snapshots ─────────────────────────────────────────────────────────────
  app.get("/api/snapshots", (_req, res) => {
    const snaps = storage.getSnapshots();
    return res.json(snaps.map(s => ({
      id: s.id,
      label: s.label,
      underlying: s.underlying,
      fetchedAt: s.fetchedAt,
      expiryCount: s.expiries.length,
    })));
  });

  app.get("/api/snapshots/:id", (req, res) => {
    const s = storage.getSnapshot(req.params.id);
    if (!s) return res.status(404).json({ error: "Not found" });
    return res.json(s);
  });

  app.post("/api/snapshots", async (req, res) => {
    const apiKey = storage.getApiKey()!;
    const apiSecret = storage.getApiSecret()!;
    const { underlying = "BTC", label } = req.body;
    try {
      const expiries = await fetchAllExpiries(underlying, apiKey, apiSecret);
      const timeStr = new Date().toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata", hour12: false,
      });
      const snap = storage.createSnapshot({
        label: label || `Snapshot ${timeStr} IST`,
        underlying,
        fetchedAt: new Date().toISOString(),
        expiries,
      });
      return res.json({ ok: true, id: snap.id, expiryCount: expiries.length });
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
    }
  });

  app.delete("/api/snapshots/:id", (req, res) => {
    storage.deleteSnapshot(req.params.id);
    return res.json({ ok: true });
  });

  // ── Schedule info ─────────────────────────────────────────────────────────
  app.get("/api/schedule", (_req, res) => {
    const dateKey = getIstDate();
    const firedToday = Array.from(triggeredKeys)
      .filter(k => k.endsWith(dateKey))
      .map(k => k.split("_")[0]);
    return res.json({
      times: SCHEDULE_TIMES_IST,
      firedToday,
      totalSlots: SCHEDULE_TIMES_IST.length,
      currentIst: getIstHHMM(),
    });
  });

  // ── Health check (for Railway uptime) ────────────────────────────────────
  app.get("/health", (_req, res) => res.json({ ok: true, ts: new Date().toISOString() }));

  return httpServer;
}
