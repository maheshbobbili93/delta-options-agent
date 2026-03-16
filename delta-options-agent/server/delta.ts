import crypto from "crypto";

const BASE_URL = "https://api.india.delta.exchange";

// ─── Types ────────────────────────────────────────────────────────────────────
// Each row represents ONE strike price with BOTH call & put data side-by-side
// (mirrors Delta Exchange dual-pane layout)
export interface StrikeRow {
  strike: number;
  isAtm: boolean;
  // CALL side
  call: {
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
  };
  // PUT side
  put: {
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
  };
}

// Legacy single-side row kept for snapshots compatibility
export interface OptionStrike {
  strike: number;
  strikeLabel: string;
  type: "call" | "put" | "atm_call" | "atm_put";
  symbol: string | null;
  ltp: number | null;
  bid: number | null;
  bidQty: number | null;
  ask: number | null;
  askQty: number | null;
  bidIv: number | null;
  askIv: number | null;
  iv: number | null;
  delta: number | null;
  theta: number | null;
  vega: number | null;
  gamma: number | null;
  oi: number | null;
  oiValue: number | null;
  volume: number | null;
  markPrice: number | null;
  markIv: number | null;
  spotPrice: number | null;
  expiry: string;
  fetchedAt: string;
  isAtm: boolean;
}

export interface ExpirySnapshot {
  expiry: string;        // DD-MM-YYYY
  spotPrice: number | null;
  fetchedAt: string;
  atmStrike: number | null;
  // New dual-side rows (Delta Exchange style)
  strikeRows: StrikeRow[];
  // Legacy rows kept for snapshot detail page
  rows: OptionStrike[];
}

// ─── Auth & fetch ─────────────────────────────────────────────────────────────
function sign(
  method: string,
  path: string,
  qs: string,
  payload: string,
  apiKey: string,
  apiSecret: string
): Record<string, string> {
  const ts = Math.floor(Date.now() / 1000).toString();
  const sig = crypto
    .createHmac("sha256", apiSecret)
    .update(method + ts + path + qs + payload)
    .digest("hex");
  return {
    "api-key": apiKey,
    signature: sig,
    timestamp: ts,
    "Content-Type": "application/json",
    "User-Agent": "delta-options-agent/3.0",
  };
}

async function get(path: string, qs: string, apiKey: string, apiSecret: string): Promise<any> {
  const headers = sign("GET", path, qs, "", apiKey, apiSecret);
  const res = await fetch(BASE_URL + path + qs, { headers });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`GET ${path}${qs} → ${res.status}: ${t.slice(0, 300)}`);
  }
  return res.json();
}

function pf(v: any): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = parseFloat(String(v));
  return isNaN(n) ? null : n;
}

// ─── Symbol parsing ───────────────────────────────────────────────────────────
function parseSymbolExpiry(symbol: string): string | null {
  const parts = symbol.split("-");
  if (parts.length < 4) return null;
  const dateStr = parts[parts.length - 1];
  if (dateStr.length !== 6) return null;
  const dd = dateStr.slice(0, 2);
  const mm = dateStr.slice(2, 4);
  const yy = dateStr.slice(4, 6);
  return `${dd}-${mm}-20${yy}`;
}

function parseSymbolStrike(symbol: string): number | null {
  const parts = symbol.split("-");
  if (parts.length < 4) return null;
  return pf(parts[parts.length - 2]);
}

function parseSymbolType(symbol: string): "call" | "put" | null {
  const t = symbol.split("-")[0]?.toUpperCase();
  if (t === "C") return "call";
  if (t === "P") return "put";
  return null;
}

// ─── Extract option data from a raw ticker ───────────────────────────────────
function extractSide(ticker: any | null, spotPrice: number | null): StrikeRow["call"] {
  if (!ticker) {
    return {
      symbol: null, bid: null, bidQty: null, bidIv: null,
      markPrice: null, markIv: null, ask: null, askQty: null, askIv: null,
      ltp: null, oi: null, oiValue: null, volume: null,
      delta: null, theta: null, vega: null, gamma: null, iv: null,
    };
  }
  return {
    symbol: ticker.symbol ?? null,
    bid: pf(ticker.quotes?.best_bid),
    bidQty: pf(ticker.quotes?.best_bid_size),
    bidIv: pf(ticker.quotes?.bid_iv),
    markPrice: pf(ticker.mark_price),
    markIv: pf(ticker.quotes?.mark_iv),
    ask: pf(ticker.quotes?.best_ask),
    askQty: pf(ticker.quotes?.best_ask_size),
    askIv: pf(ticker.quotes?.ask_iv),
    ltp: pf(ticker.close),
    oi: pf(ticker.oi),
    oiValue: pf(ticker.oi_value),
    volume: pf(ticker.volume),
    delta: pf(ticker.greeks?.delta),
    theta: pf(ticker.greeks?.theta),
    vega: pf(ticker.greeks?.vega),
    gamma: pf(ticker.greeks?.gamma),
    iv: pf(ticker.quotes?.mark_iv ?? ticker.quotes?.ask_iv),
  };
}

// ─── Spot price ───────────────────────────────────────────────────────────────
export async function fetchSpotPrice(underlying: string, apiKey: string, apiSecret: string): Promise<number | null> {
  const candidates = [`.${underlying}USD`, `.DE${underlying}USDT`, `.${underlying}USDT`];
  for (const sym of candidates) {
    try {
      const path = `/v2/tickers/${sym}`;
      const json = await get(path, "", apiKey, apiSecret);
      const price = pf(json.result?.close ?? json.result?.mark_price ?? json.result?.spot_price ?? json.result?.last_price);
      if (price && price > 0) return price;
    } catch { /* try next */ }
  }
  return null;
}

// ─── Fetch all expiries ───────────────────────────────────────────────────────
export async function fetchExpiries(underlying: string, apiKey: string, apiSecret: string): Promise<string[]> {
  const path = "/v2/tickers";
  const qs = `?contract_types=call_options&underlying_asset_symbols=${underlying}`;
  const json = await get(path, qs, apiKey, apiSecret);
  const tickers: any[] = json.result || [];

  const expSet = new Set<string>();
  for (const t of tickers) {
    const exp = parseSymbolExpiry(t.symbol as string);
    if (exp) expSet.add(exp);
  }

  return Array.from(expSet).sort((a, b) => {
    const [da, ma, ya] = a.split("-").map(Number);
    const [db, mb, yb] = b.split("-").map(Number);
    return new Date(ya, ma - 1, da).getTime() - new Date(yb, mb - 1, db).getTime();
  });
}

// ─── Fetch full option chain for one expiry (Delta Exchange dual-pane style) ──
export async function fetchExpiryChain(
  underlying: string,
  expiry: string,      // "DD-MM-YYYY"
  apiKey: string,
  apiSecret: string
): Promise<ExpirySnapshot> {
  const now = new Date().toISOString();
  const parts = expiry.split("-");
  const expiryCode = `${parts[0]}${parts[1]}${parts[2].slice(2)}`;

  const spotPrice = await fetchSpotPrice(underlying, apiKey, apiSecret);

  const path = "/v2/tickers";
  const qs = `?contract_types=call_options,put_options&underlying_asset_symbols=${underlying}`;
  const json = await get(path, qs, apiKey, apiSecret);
  const allTickers: any[] = json.result || [];

  const tickers = allTickers.filter((t: any) => (t.symbol as string).endsWith(`-${expiryCode}`));

  if (tickers.length === 0) {
    return { expiry, spotPrice, fetchedAt: now, atmStrike: null, strikeRows: [], rows: [] };
  }

  // Build strike → { call, put } map
  const strikeMap = new Map<number, { call: any; put: any }>();
  for (const t of tickers) {
    const strike = parseSymbolStrike(t.symbol);
    const ct = parseSymbolType(t.symbol);
    if (!strike || !ct) continue;
    if (!strikeMap.has(strike)) strikeMap.set(strike, { call: null, put: null });
    const entry = strikeMap.get(strike)!;
    if (ct === "call") entry.call = t;
    else entry.put = t;
  }

  const strikes = Array.from(strikeMap.keys()).sort((a, b) => a - b);
  if (strikes.length === 0) {
    return { expiry, spotPrice, fetchedAt: now, atmStrike: null, strikeRows: [], rows: [] };
  }

  const refPrice = spotPrice ?? pf(tickers[0]?.greeks?.spot) ?? strikes[Math.floor(strikes.length / 2)];
  const atmStrike = strikes.reduce((prev, curr) =>
    Math.abs(curr - refPrice!) < Math.abs(prev - refPrice!) ? curr : prev
  );

  // ── Build dual-side strike rows (ALL strikes, sorted desc = ITM calls at top, OTM at bottom) ──
  const strikeRows: StrikeRow[] = strikes
    .slice()
    .reverse()   // highest strike first (ITM calls at top, like Delta Exchange)
    .map((strike) => {
      const entry = strikeMap.get(strike)!;
      return {
        strike,
        isAtm: strike === atmStrike,
        call: extractSide(entry.call, spotPrice),
        put: extractSide(entry.put, spotPrice),
      };
    });

  // ── Legacy single-side rows (ATM + 12 OTM each side) for backward compatibility ──
  const atmIdx = strikes.indexOf(atmStrike);
  const otmCallStrikes = strikes.slice(atmIdx + 1, atmIdx + 13);
  const otmPutStrikes = strikes.slice(Math.max(0, atmIdx - 12), atmIdx).reverse();

  const makeLegacyRow = (
    strike: number, ticker: any | null,
    type: OptionStrike["type"], label: string
  ): OptionStrike => ({
    strike, strikeLabel: label, type,
    symbol: ticker?.symbol ?? null,
    ltp: pf(ticker?.close),
    bid: pf(ticker?.quotes?.best_bid),
    bidQty: pf(ticker?.quotes?.best_bid_size),
    ask: pf(ticker?.quotes?.best_ask),
    askQty: pf(ticker?.quotes?.best_ask_size),
    bidIv: pf(ticker?.quotes?.bid_iv),
    askIv: pf(ticker?.quotes?.ask_iv),
    iv: pf(ticker?.quotes?.mark_iv ?? ticker?.quotes?.ask_iv),
    markIv: pf(ticker?.quotes?.mark_iv),
    delta: pf(ticker?.greeks?.delta),
    theta: pf(ticker?.greeks?.theta),
    vega: pf(ticker?.greeks?.vega),
    gamma: pf(ticker?.greeks?.gamma),
    oi: pf(ticker?.oi),
    oiValue: pf(ticker?.oi_value),
    volume: pf(ticker?.volume),
    markPrice: pf(ticker?.mark_price),
    spotPrice: pf(ticker?.greeks?.spot) ?? spotPrice,
    expiry, fetchedAt: now, isAtm: strike === atmStrike,
  });

  const atmEntry = strikeMap.get(atmStrike)!;
  const rows: OptionStrike[] = [
    makeLegacyRow(atmStrike, atmEntry?.call, "atm_call", "ATM"),
    makeLegacyRow(atmStrike, atmEntry?.put, "atm_put", "ATM"),
    ...otmCallStrikes.map((s, i) => makeLegacyRow(s, strikeMap.get(s)!?.call, "call", `C+${i + 1}`)),
    ...otmPutStrikes.map((s, i) => makeLegacyRow(s, strikeMap.get(s)!?.put, "put", `P+${i + 1}`)),
  ];

  return {
    expiry,
    spotPrice: spotPrice ?? pf(tickers[0]?.greeks?.spot),
    fetchedAt: now,
    atmStrike,
    strikeRows,
    rows,
  };
}

// ─── Fetch all expiries ───────────────────────────────────────────────────────
export async function fetchAllExpiries(
  underlying: string,
  apiKey: string,
  apiSecret: string
): Promise<ExpirySnapshot[]> {
  const expiries = await fetchExpiries(underlying, apiKey, apiSecret);
  if (expiries.length === 0) return [];

  const results = await Promise.allSettled(
    expiries.map((exp) => fetchExpiryChain(underlying, exp, apiKey, apiSecret))
  );

  return results
    .filter((r): r is PromiseFulfilledResult<ExpirySnapshot> => r.status === "fulfilled")
    .map((r) => r.value)
    .filter((s) => s.strikeRows.length > 0 || s.rows.length > 0);
}
