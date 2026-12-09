import type { Candle, VolumeSource } from '../src/types/trading.ts';

export function getVolumeArray(candles: Candle[]): { volumes: number[]; source: VolumeSource } {
  const hasReal = candles.some((c) => c.realVolume > 0);
  if (hasReal) {
    return {
      volumes: candles.map((c) => c.realVolume),
      source: 'REAL_VOLUME',
    };
  }
  return {
    volumes: candles.map((c) => c.tickVolume),
    source: 'TICK_VOLUME',
  };
}

export function sma(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  if (period <= 0 || values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  out[period - 1] = sum / period;
  for (let i = period; i < values.length; i++) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

export function rsi(closes: number[], period = 14): number[] {
  const out: number[] = new Array(closes.length).fill(NaN);
  if (closes.length <= period) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function macd(
  closes: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): { macdLine: number[]; signalLine: number[]; histogram: number[] } {
  const fast = ema(closes, fastPeriod);
  const slow = ema(closes, slowPeriod);
  const macdLine = closes.map((_, i) =>
    Number.isFinite(fast[i]) && Number.isFinite(slow[i]) ? fast[i] - slow[i] : NaN
  );

  const validStart = macdLine.findIndex((v) => Number.isFinite(v));
  const signalLine: number[] = new Array(closes.length).fill(NaN);
  if (validStart !== -1) {
    const sub = macdLine.slice(validStart);
    const sigSub = ema(sub, signalPeriod);
    for (let i = 0; i < sigSub.length; i++) {
      signalLine[validStart + i] = sigSub[i];
    }
  }

  const histogram = macdLine.map((m, i) =>
    Number.isFinite(m) && Number.isFinite(signalLine[i]) ? m - signalLine[i] : NaN
  );
  return { macdLine, signalLine, histogram };
}

export function atr(candles: Candle[], period = 14): number[] {
  const out: number[] = new Array(candles.length).fill(NaN);
  if (candles.length <= period) return out;
  const trs: number[] = [candles[0].high - candles[0].low];
  for (let i = 1; i < candles.length; i++) {
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - prevClose),
      Math.abs(candles[i].low - prevClose)
    );
    trs.push(tr);
  }
  let sum = 0;
  for (let i = 1; i <= period; i++) sum += trs[i];
  out[period] = sum / period;
  for (let i = period + 1; i < candles.length; i++) {
    out[i] = (out[i - 1] * (period - 1) + trs[i]) / period;
  }
  return out;
}

export function bollingerBands(
  closes: number[],
  period = 20,
  stdDevMult = 2
): { upper: number[]; middle: number[]; lower: number[] } {
  const middle = sma(closes, period);
  const upper: number[] = new Array(closes.length).fill(NaN);
  const lower: number[] = new Array(closes.length).fill(NaN);

  for (let i = period - 1; i < closes.length; i++) {
    const mean = middle[i];
    let sqSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sqSum += (closes[j] - mean) ** 2;
    }
    const sd = Math.sqrt(sqSum / period);
    upper[i] = mean + stdDevMult * sd;
    lower[i] = mean - stdDevMult * sd;
  }
  return { upper, middle, lower };
}

export function vwap(candles: Candle[]): number[] {
  const { volumes } = getVolumeArray(candles);
  const out: number[] = new Array(candles.length).fill(NaN);
  let cumPV = 0;
  let cumV = 0;
  let lastDay = '';
  for (let i = 0; i < candles.length; i++) {
    const day = new Date(candles[i].time * 1000).toISOString().slice(0, 10);
    if (day !== lastDay) {
      cumPV = 0;
      cumV = 0;
      lastDay = day;
    }
    const typical = (candles[i].high + candles[i].low + candles[i].close) / 3;
    const vol = Math.max(volumes[i], 1);
    cumPV += typical * vol;
    cumV += vol;
    out[i] = cumV > 0 ? cumPV / cumV : typical;
  }
  return out;
}

export function adx(candles: Candle[], period = 14): { adx: number[]; plusDI: number[]; minusDI: number[] } {
  const len = candles.length;
  const adxArr = new Array(len).fill(NaN);
  const plusDI = new Array(len).fill(NaN);
  const minusDI = new Array(len).fill(NaN);
  if (len < period * 2 + 2) return { adx: adxArr, plusDI, minusDI };

  const tr: number[] = new Array(len).fill(0);
  const pdm: number[] = new Array(len).fill(0);
  const mdm: number[] = new Array(len).fill(0);

  for (let i = 1; i < len; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    pdm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    mdm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    tr[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
  }

  let smoothTR = 0;
  let smoothPDM = 0;
  let smoothMDM = 0;
  for (let i = 1; i <= period; i++) {
    smoothTR += tr[i];
    smoothPDM += pdm[i];
    smoothMDM += mdm[i];
  }

  const dxArr: number[] = new Array(len).fill(NaN);
  for (let i = period; i < len; i++) {
    if (i > period) {
      smoothTR = smoothTR - smoothTR / period + tr[i];
      smoothPDM = smoothPDM - smoothPDM / period + pdm[i];
      smoothMDM = smoothMDM - smoothMDM / period + mdm[i];
    }
    const pdi = smoothTR > 0 ? (smoothPDM / smoothTR) * 100 : 0;
    const mdi = smoothTR > 0 ? (smoothMDM / smoothTR) * 100 : 0;
    plusDI[i] = pdi;
    minusDI[i] = mdi;
    const denom = pdi + mdi;
    dxArr[i] = denom > 0 ? (Math.abs(pdi - mdi) / denom) * 100 : 0;
  }

  let dxSum = 0;
  for (let i = period; i < period * 2; i++) dxSum += dxArr[i] || 0;
  adxArr[period * 2 - 1] = dxSum / period;
  for (let i = period * 2; i < len; i++) {
    adxArr[i] = (adxArr[i - 1] * (period - 1) + (dxArr[i] || 0)) / period;
  }

  return { adx: adxArr, plusDI, minusDI };
}
