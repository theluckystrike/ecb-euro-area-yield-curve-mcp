// Pure domain logic for ECB Euro Area Yield Curve SDMX API (data-api.ecb.europa.eu/service/data/YC/).
import type { FetchText } from './types.js';

export const REPO = 'ecb-euro-area-yield-curve-mcp';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export const ECB_YC_BASE = 'https://data-api.ecb.europa.eu/service/data/YC';

export const STANDARD_MATURITIES = ['3M', '6M', '1Y', '2Y', '3Y', '5Y', '7Y', '10Y', '15Y', '20Y', '30Y'] as const;
export type MaturityCode = (typeof STANDARD_MATURITIES)[number];

export const RATE_PREFIX: Record<'spot' | 'par' | 'forward', { prefix: string; label: string }> = {
  spot: { prefix: 'SR', label: 'Zero-coupon spot rate' },
  par: { prefix: 'PY', label: 'Par yield' },
  forward: { prefix: 'IF', label: 'Instantaneous forward rate' },
};

export const BOND_GROUP_CODE: Record<'aaa' | 'all', { code: string; label: string }> = {
  aaa: { code: 'G_N_A', label: 'AAA-rated euro area central government bonds' },
  all: { code: 'G_N_C', label: 'All euro area central government bonds' },
};

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

interface SdmxDimVal {
  id: string;
  name?: string;
}

interface SdmxResponse {
  header?: { prepared?: string };
  dataSets?: Array<{
    series?: Record<string, { observations?: Record<string, [number | null, ...unknown[]]> }>;
  }>;
  structure?: {
    dimensions?: {
      series?: Array<{ id?: string; values?: SdmxDimVal[] }>;
      observation?: Array<{ id?: string; values?: SdmxDimVal[] }>;
    };
  };
}

export interface YieldPoint {
  date: string;
  rate_pct: number;
}

export interface ParsedSeries {
  data_type_fm: string;
  maturity: string;
  observations: YieldPoint[];
}

function normalizeMaturity(raw: string): MaturityCode {
  const m = raw.trim().toUpperCase().replace(/^(SR_|PY_|IF_)/, '');
  if (!(STANDARD_MATURITIES as readonly string[]).includes(m)) {
    throw new InputError(`Unsupported maturity "${raw}". Choose one of: ${STANDARD_MATURITIES.join(', ')}.`);
  }
  return m as MaturityCode;
}

function validateDate(raw: string | undefined, field: string): string | undefined {
  if (!raw) return undefined;
  const d = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    throw new InputError(`${field} must be YYYY-MM-DD (got "${raw}").`);
  }
  return d;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function parseSdmxYieldData(rawJson: string): { prepared: string | null; series: ParsedSeries[] } {
  const parsed = JSON.parse(rawJson) as SdmxResponse;
  const ds = parsed.dataSets?.[0]?.series ?? {};
  const seriesDims = parsed.structure?.dimensions?.series ?? [];
  const obsValues = parsed.structure?.dimensions?.observation?.[0]?.values ?? [];
  const dataTypeDimIdx = seriesDims.findIndex((d) => d.id === 'DATA_TYPE_FM');
  const dataTypeVals = dataTypeDimIdx >= 0 ? (seriesDims[dataTypeDimIdx].values ?? []) : [];

  const result: ParsedSeries[] = [];
  for (const [key, entry] of Object.entries(ds)) {
    const parts = key.split(':').map((x) => Number(x));
    const dtCode = dataTypeDimIdx >= 0 && dataTypeVals[parts[dataTypeDimIdx]] ? dataTypeVals[parts[dataTypeDimIdx]].id : key;
    const maturity = dtCode.replace(/^(SR_|PY_|IF_)/, '');
    const obsMap = entry.observations ?? {};
    const points: YieldPoint[] = [];
    for (const [idxStr, tuple] of Object.entries(obsMap)) {
      const idx = Number(idxStr);
      const val = Array.isArray(tuple) ? tuple[0] : null;
      const date = obsValues[idx]?.id;
      if (date && typeof val === 'number' && Number.isFinite(val)) {
        points.push({ date, rate_pct: round4(val) });
      }
    }
    points.sort((a, b) => a.date.localeCompare(b.date));
    result.push({ data_type_fm: dtCode, maturity, observations: points });
  }
  return { prepared: parsed.header?.prepared ?? null, series: result };
}

function buildYcUrl(
  bondGroup: 'aaa' | 'all',
  dataTypeCodes: string[],
  params: { lastNObservations?: number; startPeriod?: string; endPeriod?: string }
): string {
  const bg = BOND_GROUP_CODE[bondGroup].code;
  const key = `B.U2.EUR.4F.${bg}.SV_C_YM.${dataTypeCodes.join('+')}`;
  const qs = new URLSearchParams({ format: 'jsondata' });
  if (params.lastNObservations !== undefined) qs.set('lastNObservations', String(params.lastNObservations));
  if (params.startPeriod) qs.set('startPeriod', params.startPeriod);
  if (params.endPeriod) qs.set('endPeriod', params.endPeriod);
  return `${ECB_YC_BASE}/${key}?${qs.toString()}`;
}

export async function getAaaYieldCurve(
  fetchText: FetchText,
  args: { date?: string; rate_type?: 'spot' | 'par' | 'forward'; bond_group?: 'aaa' | 'all' }
) {
  const date = validateDate(args.date, 'date');
  const rateType = args.rate_type ?? 'spot';
  const bondGroup = args.bond_group ?? 'aaa';
  const prefix = RATE_PREFIX[rateType].prefix;
  const codes = STANDARD_MATURITIES.map((m) => `${prefix}_${m}`);
  const url = buildYcUrl(
    bondGroup,
    codes,
    date ? { startPeriod: date, endPeriod: date } : { lastNObservations: 1 }
  );
  const parsed = parseSdmxYieldData(await fetchText(url, { cacheTtl: 1800 }));
  const byMaturity = new Map(parsed.series.map((s) => [s.maturity, s]));
  const curve = STANDARD_MATURITIES.map((m) => {
    const s = byMaturity.get(m);
    const latest = s?.observations[s.observations.length - 1] ?? null;
    return {
      maturity: m,
      series_code: `${prefix}_${m}`,
      date: latest?.date ?? null,
      rate_pct: latest?.rate_pct ?? null,
    };
  }).filter((p) => p.rate_pct !== null);

  const asOf = curve[0]?.date ?? date ?? null;
  const r2 = curve.find((c) => c.maturity === '2Y')?.rate_pct ?? null;
  const r10 = curve.find((c) => c.maturity === '10Y')?.rate_pct ?? null;
  return {
    summary: curve.length
      ? `ECB Euro Area ${bondGroup.toUpperCase()} ${rateType} yield curve (${asOf ?? 'latest'}): ${curve.length} maturities${r2 !== null && r10 !== null ? `, 2Y ${r2}% / 10Y ${r10}%` : ''}.`
      : `No ECB yield curve observations found${date ? ` for ${date} (ECB publishes on business days)` : ''}.`,
    as_of_date: asOf,
    bond_group: BOND_GROUP_CODE[bondGroup].label,
    rate_type: RATE_PREFIX[rateType].label,
    points: curve,
    prepared: parsed.prepared,
    source_url: url,
  };
}

export async function getYieldByMaturity(
  fetchText: FetchText,
  args: { maturity: string; rate_type?: 'spot' | 'par' | 'forward'; bond_group?: 'aaa' | 'all'; last_n?: number }
) {
  const maturity = normalizeMaturity(args.maturity);
  const rateType = args.rate_type ?? 'spot';
  const bondGroup = args.bond_group ?? 'aaa';
  const lastN = Math.min(Math.max(1, args.last_n ?? 5), 60);
  const code = `${RATE_PREFIX[rateType].prefix}_${maturity}`;
  const url = buildYcUrl(bondGroup, [code], { lastNObservations: lastN });
  const parsed = parseSdmxYieldData(await fetchText(url, { cacheTtl: 1800 }));
  const obs = parsed.series[0]?.observations ?? [];
  const latest = obs[obs.length - 1] ?? null;
  return {
    summary: latest
      ? `ECB ${bondGroup.toUpperCase()} ${maturity} ${rateType} rate: ${latest.rate_pct}% on ${latest.date} (${obs.length} observations).`
      : `No ECB observations found for ${maturity}.`,
    maturity,
    series_code: code,
    bond_group: BOND_GROUP_CODE[bondGroup].label,
    rate_type: RATE_PREFIX[rateType].label,
    latest,
    observations: obs,
    source_url: url,
  };
}

export async function getYieldSpread10y2y(
  fetchText: FetchText,
  args: { bond_group?: 'aaa' | 'all'; last_n?: number }
) {
  const bondGroup = args.bond_group ?? 'aaa';
  const lastN = Math.min(Math.max(1, args.last_n ?? 10), 60);
  const url = buildYcUrl(bondGroup, ['SR_2Y', 'SR_10Y'], { lastNObservations: lastN });
  const parsed = parseSdmxYieldData(await fetchText(url, { cacheTtl: 1800 }));
  const s2 = parsed.series.find((s) => s.maturity === '2Y')?.observations ?? [];
  const s10 = parsed.series.find((s) => s.maturity === '10Y')?.observations ?? [];
  const map2 = new Map(s2.map((p) => [p.date, p.rate_pct]));
  const spreads = s10
    .filter((p) => map2.has(p.date))
    .map((p) => {
      const y2 = map2.get(p.date)!;
      const spreadPct = round4(p.rate_pct - y2);
      const spreadBps = Math.round(spreadPct * 100);
      return { date: p.date, yield_2y_pct: y2, yield_10y_pct: p.rate_pct, spread_pct: spreadPct, spread_bps: spreadBps };
    });
  const latest = spreads[spreads.length - 1] ?? null;
  const curveShape = !latest ? 'unknown' : latest.spread_bps < 0 ? 'inverted' : latest.spread_bps < 15 ? 'flat' : 'normal';
  return {
    summary: latest
      ? `ECB ${bondGroup.toUpperCase()} 10Y-2Y spread on ${latest.date}: ${latest.spread_bps} bps (${latest.yield_10y_pct}% - ${latest.yield_2y_pct}%, ${curveShape} curve).`
      : 'No overlapping 2Y and 10Y observations found.',
    bond_group: BOND_GROUP_CODE[bondGroup].label,
    curve_shape: curveShape,
    latest,
    history: spreads,
    source_url: url,
  };
}

export async function getHistoricalYieldSeries(
  fetchText: FetchText,
  args: {
    maturity: string;
    start_period?: string;
    end_period?: string;
    last_n?: number;
    rate_type?: 'spot' | 'par' | 'forward';
    bond_group?: 'aaa' | 'all';
  }
) {
  const maturity = normalizeMaturity(args.maturity);
  const start = validateDate(args.start_period, 'start_period');
  const end = validateDate(args.end_period, 'end_period');
  if (start && end && start > end) {
    throw new InputError('start_period must be on or before end_period.');
  }
  const rateType = args.rate_type ?? 'spot';
  const bondGroup = args.bond_group ?? 'aaa';
  const code = `${RATE_PREFIX[rateType].prefix}_${maturity}`;
  const queryParams = start || end ? { startPeriod: start, endPeriod: end } : { lastNObservations: Math.min(Math.max(1, args.last_n ?? 30), 260) };
  const url = buildYcUrl(bondGroup, [code], queryParams);
  const parsed = parseSdmxYieldData(await fetchText(url, { cacheTtl: 3600 }));
  const obs = parsed.series[0]?.observations ?? [];
  const vals = obs.map((o) => o.rate_pct);
  const stats = obs.length
    ? {
        count: obs.length,
        first_date: obs[0].date,
        last_date: obs[obs.length - 1].date,
        min_pct: Math.min(...vals),
        max_pct: Math.max(...vals),
        change_bps: Math.round((obs[obs.length - 1].rate_pct - obs[0].rate_pct) * 100),
      }
    : null;
  return {
    summary: stats
      ? `ECB ${bondGroup.toUpperCase()} ${maturity} ${rateType} series (${stats.first_date} to ${stats.last_date}): ${stats.count} points, min ${stats.min_pct}%, max ${stats.max_pct}%, net change ${stats.change_bps} bps.`
      : `No historical ECB yield data found for ${maturity}.`,
    maturity,
    series_code: code,
    stats,
    observations: obs,
    source_url: url,
  };
}

export async function listYieldCurveMaturities(fetchText: FetchText) {
  const url = buildYcUrl('aaa', ['SR_10Y'], { lastNObservations: 1 });
  const parsed = parseSdmxYieldData(await fetchText(url, { cacheTtl: 3600 }));
  const latest = parsed.series[0]?.observations[0] ?? null;
  return {
    summary: `ECB Euro Area Yield Curve supports ${STANDARD_MATURITIES.length} standard maturities (3M to 30Y). Latest business day: ${latest?.date ?? 'unavailable'}.`,
    latest_business_day: latest?.date ?? null,
    latest_aaa_10y_spot_pct: latest?.rate_pct ?? null,
    maturities: [...STANDARD_MATURITIES],
    rate_types: Object.entries(RATE_PREFIX).map(([key, v]) => ({ key, code_prefix: v.prefix, label: v.label })),
    bond_groups: Object.entries(BOND_GROUP_CODE).map(([key, v]) => ({ key, sdmx_code: v.code, label: v.label })),
    source_url: url,
  };
}
