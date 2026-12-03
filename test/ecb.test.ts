import { describe, expect, it } from 'vitest';
import {
  getAaaYieldCurve,
  getHistoricalYieldSeries,
  getYieldByMaturity,
  getYieldSpread10y2y,
  InputError,
  listYieldCurveMaturities,
  parseSdmxYieldData,
} from '../src/core.js';
import { normalizeProtocolVersion } from '../src/worker.js';
import { TOOL_INFO } from '../src/tools.js';
import type { FetchText } from '../src/types.js';

const MULTI_SDMX = JSON.stringify({
  header: { prepared: '2026-12-03T12:00:00Z' },
  dataSets: [
    {
      series: {
        '0:0:0:0:0:0:0': { observations: { '0': [2.15, 0], '1': [2.2, 0] } },
        '0:0:0:0:0:0:1': { observations: { '0': [2.85, 0], '1': [2.95, 0] } },
      },
    },
  ],
  structure: {
    dimensions: {
      series: [
        { id: 'FREQ', values: [{ id: 'B' }] },
        { id: 'REF_AREA', values: [{ id: 'U2' }] },
        { id: 'CURRENCY', values: [{ id: 'EUR' }] },
        { id: 'PROVIDER_FM', values: [{ id: '4F' }] },
        { id: 'INSTRUMENT_FM', values: [{ id: 'G_N_A' }] },
        { id: 'PROVIDER_FM_ID', values: [{ id: 'SV_C_YM' }] },
        { id: 'DATA_TYPE_FM', values: [{ id: 'SR_2Y' }, { id: 'SR_10Y' }] },
      ],
      observation: [
        { id: 'TIME_PERIOD', values: [{ id: '2026-12-01' }, { id: '2026-12-02' }] },
      ],
    },
  },
});

const SINGLE_10Y_SDMX = JSON.stringify({
  header: { prepared: '2026-12-03T12:00:00Z' },
  dataSets: [
    {
      series: {
        '0:0:0:0:0:0:0': { observations: { '0': [3.1, 0], '1': [3.35, 0] } },
      },
    },
  ],
  structure: {
    dimensions: {
      series: [
        { id: 'FREQ', values: [{ id: 'B' }] },
        { id: 'REF_AREA', values: [{ id: 'U2' }] },
        { id: 'CURRENCY', values: [{ id: 'EUR' }] },
        { id: 'PROVIDER_FM', values: [{ id: '4F' }] },
        { id: 'INSTRUMENT_FM', values: [{ id: 'G_N_A' }] },
        { id: 'PROVIDER_FM_ID', values: [{ id: 'SV_C_YM' }] },
        { id: 'DATA_TYPE_FM', values: [{ id: 'SR_10Y' }] },
      ],
      observation: [
        { id: 'TIME_PERIOD', values: [{ id: '2026-12-01' }, { id: '2026-12-02' }] },
      ],
    },
  },
});

const mockFetch: FetchText = async (url) => {
  if (url.includes('SR_2Y+SR_10Y') || url.includes('SR_3M+')) return MULTI_SDMX;
  if (url.includes('data-api.ecb.europa.eu/service/data/YC/')) return SINGLE_10Y_SDMX;
  throw new Error(`Unexpected URL: ${url}`);
};

describe('ecb-euro-area-yield-curve-mcp', () => {
  it('registers all 5 expected tools', () => {
    expect(TOOL_INFO.map((t) => t.name)).toEqual([
      'get_aaa_yield_curve',
      'get_yield_by_maturity',
      'get_yield_spread_10y_2y',
      'get_historical_yield_series',
      'list_yield_curve_maturities',
    ]);
  });

  it('parseSdmxYieldData extracts multiple maturities sorted by date', () => {
    const parsed = parseSdmxYieldData(MULTI_SDMX);
    expect(parsed.series.length).toBe(2);
    expect(parsed.series[0].maturity).toBe('2Y');
    expect(parsed.series[1].observations[1]).toEqual({ date: '2026-12-02', rate_pct: 2.95 });
  });

  it('getAaaYieldCurve returns latest points and summary', async () => {
    const res = await getAaaYieldCurve(mockFetch, {});
    expect(res.as_of_date).toBe('2026-12-02');
    expect(res.points.length).toBe(2);
    expect(res.summary).toContain('2Y 2.2% / 10Y 2.95%');
  });

  it('getAaaYieldCurve rejects bad date format', async () => {
    await expect(getAaaYieldCurve(mockFetch, { date: '12-03-2026' })).rejects.toThrow(InputError);
  });

  it('getYieldByMaturity normalizes maturity and returns latest observation', async () => {
    const res = await getYieldByMaturity(mockFetch, { maturity: '10y', last_n: 2 });
    expect(res.maturity).toBe('10Y');
    expect(res.latest?.rate_pct).toBe(3.35);
  });

  it('getYieldByMaturity rejects unsupported maturity', async () => {
    await expect(getYieldByMaturity(mockFetch, { maturity: '99Y' })).rejects.toThrow(InputError);
  });

  it('getYieldSpread10y2y computes spread in bps and normal curve shape', async () => {
    const res = await getYieldSpread10y2y(mockFetch, { last_n: 2 });
    expect(res.latest?.spread_bps).toBe(75);
    expect(res.curve_shape).toBe('normal');
  });

  it('getHistoricalYieldSeries calculates min, max, and net bps change', async () => {
    const res = await getHistoricalYieldSeries(mockFetch, {
      maturity: '10Y',
      start_period: '2026-12-01',
      end_period: '2026-12-02',
    });
    expect(res.stats?.min_pct).toBe(3.1);
    expect(res.stats?.max_pct).toBe(3.35);
    expect(res.stats?.change_bps).toBe(25);
  });

  it('getHistoricalYieldSeries rejects inverted date range', async () => {
    await expect(
      getHistoricalYieldSeries(mockFetch, {
        maturity: '10Y',
        start_period: '2026-12-10',
        end_period: '2026-12-01',
      })
    ).rejects.toThrow(InputError);
  });

  it('listYieldCurveMaturities returns 11 maturities and latest ECB date', async () => {
    const res = await listYieldCurveMaturities(mockFetch);
    expect(res.maturities.length).toBe(11);
    expect(res.latest_business_day).toBe('2026-12-01');
  });

  it('normalizeProtocolVersion clamps 2026-07-28 to SDK version', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });
});
