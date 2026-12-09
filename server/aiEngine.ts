import type {
  Candle,
  ConfluenceAnalysis,
  RiskConfig,
  StrategyCheckResult,
  StrategyConfig,
  Timeframe,
  TradeDirection,
} from '../src/types/trading.ts';
import {
  adx,
  atr,
  bollingerBands,
  ema,
  getVolumeArray,
  macd,
  rsi,
  sma,
  vwap,
} from './indicators.ts';

function evaluateFimathe(
  candles: Candle[],
  cfg: StrategyConfig,
  atrVal: number
): StrategyCheckResult {
  if (!cfg.enabled) {
    return {
      strategyId: 'FIMATHE',
      strategyName: cfg.name,
      enabled: false,
      status: 'DISABLED',
      direction: 'NONE',
      scoreContribution: 0,
      details: 'Estratégia desativada pelo usuário.',
    };
  }

  const lookback = Math.max(10, Number(cfg.params.rangeLookbackBars ?? 24));
  if (candles.length < lookback + 6) {
    return {
      strategyId: 'FIMATHE',
      strategyName: cfg.name,
      enabled: true,
      status: 'NEUTRAL',
      direction: 'NONE',
      scoreContribution: 0,
      details: 'Histórico insuficiente para mapear canal Fimathe.',
    };
  }

  // Range zone before the last 5 candles
  const rangeEnd = candles.length - 4;
  const rangeStart = Math.max(0, rangeEnd - lookback);
  const rangeSlice = candles.slice(rangeStart, rangeEnd);
  const rangeHigh = Math.max(...rangeSlice.map((c) => c.high));
  const rangeLow = Math.min(...rangeSlice.map((c) => c.low));
  const rangeHeight = Math.max(rangeHigh - rangeLow, atrVal * 0.5);
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];

  const maxWickRatio = Number(cfg.params.maxFakeoutWickRatio ?? 0.55);
  const lastRange = Math.max(last.high - last.low, 1e-9);
  const upperWickRatio = (last.high - Math.max(last.open, last.close)) / lastRange;
  const lowerWickRatio = (Math.min(last.open, last.close) - last.low) / lastRange;

  // Bullish breakout + retest / continuation above rangeHigh
  const recentRetestUp = candles
    .slice(-4, -1)
    .some((c) => c.high > rangeHigh && c.low <= rangeHigh + rangeHeight * 0.25);

  if (last.close > rangeHigh && last.close > last.open) {
    if (upperWickRatio > maxWickRatio) {
      return {
        strategyId: 'FIMATHE',
        strategyName: cfg.name,
        enabled: true,
        status: 'NEUTRAL',
        direction: 'NONE',
        scoreContribution: Math.round(cfg.weight * 0.2),
        details: `Possível falsa ruptura superior acima de ${rangeHigh.toFixed(5)} (pavio de rejeição ${(upperWickRatio * 100).toFixed(0)}%).`,
      };
    }
    const bonus = recentRetestUp || prev.low <= rangeHigh + atrVal * 0.35 ? 1.0 : 0.78;
    return {
      strategyId: 'FIMATHE',
      strategyName: cfg.name,
      enabled: true,
      status: 'CONFIRMED',
      direction: 'BUY',
      scoreContribution: Math.round(cfg.weight * bonus),
      details: recentRetestUp
        ? `Rompimento e reteste confirmado do canal Fimathe (${rangeLow.toFixed(5)} – ${rangeHigh.toFixed(5)}).`
        : `Rompimento de continuidade acima da máxima do canal (${rangeHigh.toFixed(5)}).`,
      indicators: { rangeHigh: Number(rangeHigh.toFixed(5)), rangeLow: Number(rangeLow.toFixed(5)) },
    };
  }

  const recentRetestDown = candles
    .slice(-4, -1)
    .some((c) => c.low < rangeLow && c.high >= rangeLow - rangeHeight * 0.25);

  if (last.close < rangeLow && last.close < last.open) {
    if (lowerWickRatio > maxWickRatio) {
      return {
        strategyId: 'FIMATHE',
        strategyName: cfg.name,
        enabled: true,
        status: 'NEUTRAL',
        direction: 'NONE',
        scoreContribution: Math.round(cfg.weight * 0.2),
        details: `Possível falsa ruptura inferior abaixo de ${rangeLow.toFixed(5)} (rejeição compradora).`,
      };
    }
    const bonus = recentRetestDown || prev.high >= rangeLow - atrVal * 0.35 ? 1.0 : 0.78;
    return {
      strategyId: 'FIMATHE',
      strategyName: cfg.name,
      enabled: true,
      status: 'CONFIRMED',
      direction: 'SELL',
      scoreContribution: Math.round(cfg.weight * bonus),
      details: recentRetestDown
        ? `Rompimento e reteste vendedor do canal Fimathe (${rangeLow.toFixed(5)} – ${rangeHigh.toFixed(5)}).`
        : `Rompimento de continuidade abaixo da mínima do canal (${rangeLow.toFixed(5)}).`,
      indicators: { rangeHigh: Number(rangeHigh.toFixed(5)), rangeLow: Number(rangeLow.toFixed(5)) },
    };
  }

  return {
    strategyId: 'FIMATHE',
    strategyName: cfg.name,
    enabled: true,
    status: 'NEUTRAL',
    direction: 'NONE',
    scoreContribution: Math.round(cfg.weight * 0.25),
    details: `Preço consolidado dentro do canal Fimathe (${rangeLow.toFixed(5)} – ${rangeHigh.toFixed(5)}).`,
    indicators: { rangeHigh: Number(rangeHigh.toFixed(5)), rangeLow: Number(rangeLow.toFixed(5)) },
  };
}

function evaluateVolumeOrderFlow(candles: Candle[], cfg: StrategyConfig): StrategyCheckResult {
  if (!cfg.enabled) {
    return {
      strategyId: 'VOLUME_ORDER_FLOW',
      strategyName: cfg.name,
      enabled: false,
      status: 'DISABLED',
      direction: 'NONE',
      scoreContribution: 0,
      details: 'Estratégia desativada pelo usuário.',
    };
  }

  const { volumes, source } = getVolumeArray(candles);
  const maPeriod = Number(cfg.params.volumeMaPeriod ?? 20);
  const volMa = sma(volumes, maPeriod);
  const idx = candles.length - 1;
  const avgVol = volMa[idx];
  if (!Number.isFinite(avgVol) || avgVol <= 0) {
    return {
      strategyId: 'VOLUME_ORDER_FLOW',
      strategyName: cfg.name,
      enabled: true,
      status: 'NEUTRAL',
      direction: 'NONE',
      scoreContribution: 0,
      details: 'Aguardando base histórica de volume.',
    };
  }

  const curVol = volumes[idx];
  const rvol = curVol / avgVol;
  const c = candles[idx];
  const candleRange = Math.max(c.high - c.low, 1e-9);
  const buyPressurePct = ((c.close - c.low) / candleRange) * 100;
  const sellPressurePct = 100 - buyPressurePct;
  const bodyRatio = Math.abs(c.close - c.open) / candleRange;
  const spikeThreshold = Number(cfg.params.abnormalSpikeMultiplier ?? 1.8);
  const sourceLabel = source === 'REAL_VOLUME' ? 'Volume Real' : 'Volume de Ticks';

  // Absorption/Exhaustion check: huge volume spike with tiny body
  if (rvol >= spikeThreshold && bodyRatio < 0.25) {
    const dir: TradeDirection = buyPressurePct >= 60 ? 'BUY' : sellPressurePct >= 60 ? 'SELL' : 'BUY';
    return {
      strategyId: 'VOLUME_ORDER_FLOW',
      strategyName: cfg.name,
      enabled: true,
      status: 'CONFIRMED',
      direction: dir,
      scoreContribution: Math.round(cfg.weight * 0.85),
      details: `Absorção detectada (${sourceLabel}, RVOL ${rvol.toFixed(2)}x) com defesa institucional ${dir === 'BUY' ? 'compradora' : 'vendedora'}.`,
      indicators: { rvol: Number(rvol.toFixed(2)), source: sourceLabel, buyPressure: Math.round(buyPressurePct) },
    };
  }

  if (rvol >= cfg.volumeFilterMultiplier) {
    if (c.close > c.open && buyPressurePct >= 62) {
      return {
        strategyId: 'VOLUME_ORDER_FLOW',
        strategyName: cfg.name,
        enabled: true,
        status: 'CONFIRMED',
        direction: 'BUY',
        scoreContribution: Math.round(cfg.weight * (rvol >= spikeThreshold ? 1 : 0.85)),
        details: `Pressão compradora dominante (${buyPressurePct.toFixed(0)}%) com RVOL ${rvol.toFixed(2)}x via ${sourceLabel}.`,
        indicators: { rvol: Number(rvol.toFixed(2)), source: sourceLabel, buyPressure: Math.round(buyPressurePct) },
      };
    }
    if (c.close < c.open && sellPressurePct >= 62) {
      return {
        strategyId: 'VOLUME_ORDER_FLOW',
        strategyName: cfg.name,
        enabled: true,
        status: 'CONFIRMED',
        direction: 'SELL',
        scoreContribution: Math.round(cfg.weight * (rvol >= spikeThreshold ? 1 : 0.85)),
        details: `Pressão vendedora dominante (${sellPressurePct.toFixed(0)}%) com RVOL ${rvol.toFixed(2)}x via ${sourceLabel}.`,
        indicators: { rvol: Number(rvol.toFixed(2)), source: sourceLabel, sellPressure: Math.round(sellPressurePct) },
      };
    }
  }

  return {
    strategyId: 'VOLUME_ORDER_FLOW',
    strategyName: cfg.name,
    enabled: true,
    status: 'NEUTRAL',
    direction: 'NONE',
    scoreContribution: Math.round(cfg.weight * 0.3),
    details: `Fluxo equilibrado (${sourceLabel}, RVOL ${rvol.toFixed(2)}x).`,
    indicators: { rvol: Number(rvol.toFixed(2)), source: sourceLabel },
  };
}

function evaluatePriceAction(candles: Candle[], cfg: StrategyConfig): StrategyCheckResult {
  if (!cfg.enabled) {
    return {
      strategyId: 'PRICE_ACTION',
      strategyName: cfg.name,
      enabled: false,
      status: 'DISABLED',
      direction: 'NONE',
      scoreContribution: 0,
      details: 'Estratégia desativada pelo usuário.',
    };
  }

  if (candles.length < 15) {
    return {
      strategyId: 'PRICE_ACTION',
      strategyName: cfg.name,
      enabled: true,
      status: 'NEUTRAL',
      direction: 'NONE',
      scoreContribution: 0,
      details: 'Aguardando candles para leitura de Price Action.',
    };
  }

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const lastBody = Math.abs(last.close - last.open);
  const prevBody = Math.abs(prev.close - prev.open);
  const lastRange = Math.max(last.high - last.low, 1e-9);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const upperWick = last.high - Math.max(last.open, last.close);
  const pinMult = Number(cfg.params.pinBarWickMultiplier ?? 2.0);
  const dojiMax = Number(cfg.params.dojiMaxBodyRatio ?? 0.15);

  // Support / Resistance recent window
  const recent = candles.slice(-20, -1);
  const srHigh = Math.max(...recent.map((c) => c.high));
  const srLow = Math.min(...recent.map((c) => c.low));

  // Bullish Engulfing
  if (
    prev.close < prev.open &&
    last.close > last.open &&
    last.close >= prev.open &&
    last.open <= prev.close &&
    lastBody > prevBody
  ) {
    return {
      strategyId: 'PRICE_ACTION',
      strategyName: cfg.name,
      enabled: true,
      status: 'CONFIRMED',
      direction: 'BUY',
      scoreContribution: cfg.weight,
      details: 'Engolfo de Alta confirmado com força compradora sobre estrutura anterior.',
      indicators: { pattern: 'Engolfo de Alta', support: Number(srLow.toFixed(5)) },
    };
  }

  // Bearish Engulfing
  if (
    prev.close > prev.open &&
    last.close < last.open &&
    last.open >= prev.close &&
    last.close <= prev.open &&
    lastBody > prevBody
  ) {
    return {
      strategyId: 'PRICE_ACTION',
      strategyName: cfg.name,
      enabled: true,
      status: 'CONFIRMED',
      direction: 'SELL',
      scoreContribution: cfg.weight,
      details: 'Engolfo de Baixa confirmado com rejeição da máxima.',
      indicators: { pattern: 'Engolfo de Baixa', resistance: Number(srHigh.toFixed(5)) },
    };
  }

  // Bullish Pin Bar
  if (lowerWick >= Math.max(lastBody, lastRange * 0.08) * pinMult && upperWick < lowerWick * 0.45) {
    return {
      strategyId: 'PRICE_ACTION',
      strategyName: cfg.name,
      enabled: true,
      status: 'CONFIRMED',
      direction: 'BUY',
      scoreContribution: Math.round(cfg.weight * 0.9),
      details: 'Pin Bar compradora rejeitando zona de suporte recente.',
      indicators: { pattern: 'Pin Bar Alta' },
    };
  }

  // Bearish Pin Bar
  if (upperWick >= Math.max(lastBody, lastRange * 0.08) * pinMult && lowerWick < upperWick * 0.45) {
    return {
      strategyId: 'PRICE_ACTION',
      strategyName: cfg.name,
      enabled: true,
      status: 'CONFIRMED',
      direction: 'SELL',
      scoreContribution: Math.round(cfg.weight * 0.9),
      details: 'Pin Bar vendedora rejeitando resistência recente.',
      indicators: { pattern: 'Pin Bar Baixa' },
    };
  }

  // Doji indecision warning
  if (lastBody / lastRange <= dojiMax) {
    return {
      strategyId: 'PRICE_ACTION',
      strategyName: cfg.name,
      enabled: true,
      status: 'NEUTRAL',
      direction: 'NONE',
      scoreContribution: Math.round(cfg.weight * 0.15),
      details: 'Doji identificado — indecisão momentânea de mercado.',
      indicators: { pattern: 'Doji' },
    };
  }

  // Structure Breakout & Continuation
  if (last.close > srHigh) {
    return {
      strategyId: 'PRICE_ACTION',
      strategyName: cfg.name,
      enabled: true,
      status: 'CONFIRMED',
      direction: 'BUY',
      scoreContribution: Math.round(cfg.weight * 0.8),
      details: `Rompimento de resistência em ${srHigh.toFixed(5)} com topos ascendentes.`,
      indicators: { pattern: 'Rompimento Alta' },
    };
  }
  if (last.close < srLow) {
    return {
      strategyId: 'PRICE_ACTION',
      strategyName: cfg.name,
      enabled: true,
      status: 'CONFIRMED',
      direction: 'SELL',
      scoreContribution: Math.round(cfg.weight * 0.8),
      details: `Rompimento de suporte em ${srLow.toFixed(5)} com fundos descendentes.`,
      indicators: { pattern: 'Rompimento Baixa' },
    };
  }

  return {
    strategyId: 'PRICE_ACTION',
    strategyName: cfg.name,
    enabled: true,
    status: 'NEUTRAL',
    direction: 'NONE',
    scoreContribution: Math.round(cfg.weight * 0.3),
    details: 'Sem padrão de gatilho de Price Action no candle atual.',
  };
}

function evaluateSmc(candles: Candle[], cfg: StrategyConfig, atrVal: number): StrategyCheckResult {
  if (!cfg.enabled) {
    return {
      strategyId: 'SMC',
      strategyName: cfg.name,
      enabled: false,
      status: 'DISABLED',
      direction: 'NONE',
      scoreContribution: 0,
      details: 'Estratégia desativada pelo usuário.',
    };
  }

  const obLookback = Math.max(15, Number(cfg.params.orderBlockLookback ?? 30));
  if (candles.length < obLookback + 5) {
    return {
      strategyId: 'SMC',
      strategyName: cfg.name,
      enabled: true,
      status: 'NEUTRAL',
      direction: 'NONE',
      scoreContribution: 0,
      details: 'Histórico insuficiente para mapeamento de Order Blocks e FVG.',
    };
  }

  const slice = candles.slice(-obLookback);
  const last = slice[slice.length - 1];
  const prior = slice.slice(0, -3);
  const swingHigh = Math.max(...prior.map((c) => c.high));
  const swingLow = Math.min(...prior.map((c) => c.low));

  // Fair Value Gap in last 6 candles
  let bullishFvg = false;
  let bearishFvg = false;
  for (let i = slice.length - 6; i < slice.length; i++) {
    if (i < 2) continue;
    const gapUp = slice[i].low - slice[i - 2].high;
    const gapDown = slice[i - 2].low - slice[i].high;
    if (gapUp > atrVal * 0.12) bullishFvg = true;
    if (gapDown > atrVal * 0.12) bearishFvg = true;
  }

  // Liquidity sweep detection
  const prev2 = slice[slice.length - 2];
  const sweepLow =
    (prev2.low < swingLow && prev2.close > swingLow) || (last.low < swingLow && last.close > swingLow);
  const sweepHigh =
    (prev2.high > swingHigh && prev2.close < swingHigh) || (last.high > swingHigh && last.close < swingHigh);

  // BOS bullish or Liquidity Sweep + Bullish FVG
  const bosUp = last.close > swingHigh;
  const bosDown = last.close < swingLow;

  if (bosUp || (sweepLow && last.close > last.open)) {
    const tags = [
      bosUp ? 'BOS de Alta' : null,
      sweepLow ? 'Liquidity Sweep em Fundo' : null,
      bullishFvg ? 'FVG Comprador ativo' : null,
    ].filter(Boolean);
    const mult = tags.length >= 2 ? 1.0 : 0.82;
    return {
      strategyId: 'SMC',
      strategyName: cfg.name,
      enabled: true,
      status: 'CONFIRMED',
      direction: 'BUY',
      scoreContribution: Math.round(cfg.weight * mult),
      details: `${tags.join(' + ')} com mitigação de zona de demanda.`,
      indicators: { structure: tags.join(', ') },
    };
  }

  if (bosDown || (sweepHigh && last.close < last.open)) {
    const tags = [
      bosDown ? 'BOS de Baixa' : null,
      sweepHigh ? 'Liquidity Sweep em Topo' : null,
      bearishFvg ? 'FVG Vendedor ativo' : null,
    ].filter(Boolean);
    const mult = tags.length >= 2 ? 1.0 : 0.82;
    return {
      strategyId: 'SMC',
      strategyName: cfg.name,
      enabled: true,
      status: 'CONFIRMED',
      direction: 'SELL',
      scoreContribution: Math.round(cfg.weight * mult),
      details: `${tags.join(' + ')} com pressão em zona de oferta.`,
      indicators: { structure: tags.join(', ') },
    };
  }

  return {
    strategyId: 'SMC',
    strategyName: cfg.name,
    enabled: true,
    status: 'NEUTRAL',
    direction: 'NONE',
    scoreContribution: Math.round(cfg.weight * 0.25),
    details: 'Estrutura institucional em acumulação entre pools de liquidez.',
  };
}

function evaluateTechnicalIndicators(
  candles: Candle[],
  cfg: StrategyConfig
): { result: StrategyCheckResult; trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL'; atrValue: number } {
  const closes = candles.map((c) => c.close);
  const atrArr = atr(candles, 14);
  const atrValue = Number.isFinite(atrArr[atrArr.length - 1])
    ? atrArr[atrArr.length - 1]
    : Math.abs(candles[candles.length - 1].high - candles[candles.length - 1].low);

  const emaFastPeriod = Number(cfg.params.emaFast ?? 9);
  const emaSlowPeriod = Number(cfg.params.emaSlow ?? 21);
  const emaFast = ema(closes, emaFastPeriod);
  const emaSlow = ema(closes, emaSlowPeriod);
  const sma50 = sma(closes, 50);
  const rsiArr = rsi(closes, Number(cfg.params.rsiPeriod ?? 14));
  const macdRes = macd(closes);
  const bbRes = bollingerBands(closes, Number(cfg.params.bbPeriod ?? 20), Number(cfg.params.bbStdDev ?? 2));
  const vwapArr = vwap(candles);
  const adxRes = adx(candles, 14);

  const i = candles.length - 1;
  const price = closes[i];
  const eFast = emaFast[i];
  const eSlow = emaSlow[i];
  const rsiVal = rsiArr[i];
  const macdHist = macdRes.histogram[i];
  const adxVal = adxRes.adx[i];
  const vwapVal = vwapArr[i];
  const s50 = sma50[i];

  const trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    Number.isFinite(eFast) && Number.isFinite(eSlow)
      ? eFast > eSlow && (!Number.isFinite(s50) || price >= s50)
        ? 'BULLISH'
        : eFast < eSlow && (!Number.isFinite(s50) || price <= s50)
          ? 'BEARISH'
          : 'NEUTRAL'
      : 'NEUTRAL';

  if (!cfg.enabled) {
    return {
      result: {
        strategyId: 'TECHNICAL_INDICATORS',
        strategyName: cfg.name,
        enabled: false,
        status: 'DISABLED',
        direction: 'NONE',
        scoreContribution: 0,
        details: 'Estratégia desativada pelo usuário.',
      },
      trend,
      atrValue,
    };
  }

  let bullPoints = 0;
  let bearPoints = 0;

  if (Number.isFinite(eFast) && Number.isFinite(eSlow)) {
    if (eFast > eSlow) bullPoints += 2;
    else if (eFast < eSlow) bearPoints += 2;
  }
  if (Number.isFinite(rsiVal)) {
    const os = Number(cfg.params.rsiOversold ?? 32);
    const ob = Number(cfg.params.rsiOverbought ?? 68);
    if (rsiVal > 50 && rsiVal < ob) bullPoints += 1;
    if (rsiVal <= os) bullPoints += 2;
    if (rsiVal < 50 && rsiVal > os) bearPoints += 1;
    if (rsiVal >= ob) bearPoints += 2;
  }
  if (Number.isFinite(macdHist)) {
    if (macdHist > 0) bullPoints += 1.5;
    else if (macdHist < 0) bearPoints += 1.5;
  }
  if (Number.isFinite(vwapVal)) {
    if (price > vwapVal) bullPoints += 1;
    else if (price < vwapVal) bearPoints += 1;
  }
  if (Number.isFinite(bbRes.lower[i]) && Number.isFinite(bbRes.upper[i])) {
    if (price <= bbRes.lower[i]) bullPoints += 1;
    if (price >= bbRes.upper[i]) bearPoints += 1;
  }
  const adxMin = Number(cfg.params.adxMinTrend ?? 20);
  const strongTrend = Number.isFinite(adxVal) && adxVal >= adxMin;

  if (bullPoints >= 4 && bullPoints > bearPoints + 1.5) {
    return {
      result: {
        strategyId: 'TECHNICAL_INDICATORS',
        strategyName: cfg.name,
        enabled: true,
        status: 'CONFIRMED',
        direction: 'BUY',
        scoreContribution: Math.round(cfg.weight * (strongTrend ? 1.0 : 0.85)),
        details: `RSI ${Number.isFinite(rsiVal) ? rsiVal.toFixed(1) : '-'}, EMA${emaFastPeriod}>EMA${emaSlowPeriod}, MACD positivo${strongTrend ? `, ADX ${adxVal.toFixed(1)}` : ''}.`,
        indicators: {
          rsi: Number.isFinite(rsiVal) ? Number(rsiVal.toFixed(1)) : '-',
          adx: Number.isFinite(adxVal) ? Number(adxVal.toFixed(1)) : '-',
          vwap: Number.isFinite(vwapVal) ? Number(vwapVal.toFixed(5)) : '-',
        },
      },
      trend,
      atrValue,
    };
  }

  if (bearPoints >= 4 && bearPoints > bullPoints + 1.5) {
    return {
      result: {
        strategyId: 'TECHNICAL_INDICATORS',
        strategyName: cfg.name,
        enabled: true,
        status: 'CONFIRMED',
        direction: 'SELL',
        scoreContribution: Math.round(cfg.weight * (strongTrend ? 1.0 : 0.85)),
        details: `RSI ${Number.isFinite(rsiVal) ? rsiVal.toFixed(1) : '-'}, EMA${emaFastPeriod}<EMA${emaSlowPeriod}, MACD negativo${strongTrend ? `, ADX ${adxVal.toFixed(1)}` : ''}.`,
        indicators: {
          rsi: Number.isFinite(rsiVal) ? Number(rsiVal.toFixed(1)) : '-',
          adx: Number.isFinite(adxVal) ? Number(adxVal.toFixed(1)) : '-',
          vwap: Number.isFinite(vwapVal) ? Number(vwapVal.toFixed(5)) : '-',
        },
      },
      trend,
      atrValue,
    };
  }

  return {
    result: {
      strategyId: 'TECHNICAL_INDICATORS',
      strategyName: cfg.name,
      enabled: true,
      status: 'NEUTRAL',
      direction: 'NONE',
      scoreContribution: Math.round(cfg.weight * 0.25),
      details: `Indicadores mistos (RSI ${Number.isFinite(rsiVal) ? rsiVal.toFixed(1) : '-'}, ADX ${Number.isFinite(adxVal) ? adxVal.toFixed(1) : '-'}).`,
      indicators: {
        rsi: Number.isFinite(rsiVal) ? Number(rsiVal.toFixed(1)) : '-',
        adx: Number.isFinite(adxVal) ? Number(adxVal.toFixed(1)) : '-',
      },
    },
    trend,
    atrValue,
  };
}

export function evaluateConfluence(
  symbol: string,
  timeframe: Timeframe,
  candles: Candle[],
  strategies: StrategyConfig[],
  riskConfig: RiskConfig
): ConfluenceAnalysis {
  const { source } = getVolumeArray(candles);
  if (candles.length < 30) {
    return {
      symbol,
      timeframe,
      direction: 'NONE',
      score: 0,
      trend: 'NEUTRAL',
      volatilityState: 'Sem dados suficientes',
      volumeSource: source,
      liquidityNote: 'Aguardando série mínima de 30 candles.',
      checks: [],
      timestamp: new Date().toISOString(),
      regionKey: `${symbol}:NONE:0`,
      meetsMinimumScore: false,
    };
  }

  const byId = new Map(strategies.map((s) => [s.id, s]));
  const techStrat = byId.get('TECHNICAL_INDICATORS')!;
  const fimatheStrat = byId.get('FIMATHE')!;
  const volStrat = byId.get('VOLUME_ORDER_FLOW')!;
  const paStrat = byId.get('PRICE_ACTION')!;
  const smcStrat = byId.get('SMC')!;

  const { result: techRes, trend, atrValue } = evaluateTechnicalIndicators(candles, techStrat);
  const fimatheRes = evaluateFimathe(candles, fimatheStrat, atrValue);
  const volRes = evaluateVolumeOrderFlow(candles, volStrat);
  const paRes = evaluatePriceAction(candles, paStrat);
  const smcRes = evaluateSmc(candles, smcStrat, atrValue);

  const checks = [fimatheRes, volRes, paRes, smcRes, techRes];

  // Determine dominant direction across enabled strategies
  let buyWeight = 0;
  let sellWeight = 0;
  let enabledMaxWeight = 0;

  for (const s of strategies) {
    if (s.enabled) enabledMaxWeight += s.weight;
  }

  for (const ch of checks) {
    if (!ch.enabled) continue;
    if (ch.direction === 'BUY') buyWeight += ch.scoreContribution;
    else if (ch.direction === 'SELL') sellWeight += ch.scoreContribution;
  }

  let dominant: TradeDirection | 'NONE' = 'NONE';
  let rawScore = 0;
  if (buyWeight > sellWeight && buyWeight > 0) {
    dominant = 'BUY';
    rawScore = buyWeight;
    // Penalize if another enabled strategy strongly opposes
    for (const ch of checks) {
      if (ch.enabled && ch.direction === 'SELL') {
        ch.status = 'AGAINST';
        rawScore -= Math.round(ch.scoreContribution * 0.45);
      }
    }
  } else if (sellWeight > buyWeight && sellWeight > 0) {
    dominant = 'SELL';
    rawScore = sellWeight;
    for (const ch of checks) {
      if (ch.enabled && ch.direction === 'BUY') {
        ch.status = 'AGAINST';
        rawScore -= Math.round(ch.scoreContribution * 0.45);
      }
    }
  }

  // Normalize to 0-100 based on enabled strategy weights
  const normalizedScore =
    enabledMaxWeight > 0 ? Math.max(0, Math.min(100, Math.round((rawScore / enabledMaxWeight) * 100))) : 0;

  const lastPrice = candles[candles.length - 1].close;
  const relAtr = lastPrice > 0 ? (atrValue / lastPrice) * 100 : 0;
  const volatilityState =
    relAtr > 0.25 ? `Alta (${relAtr.toFixed(3)}%)` : relAtr > 0.08 ? `Moderada (${relAtr.toFixed(3)}%)` : `Baixa (${relAtr.toFixed(3)}%)`;

  const bucketSize = Math.max(atrValue * 1.5, lastPrice * 0.0005);
  const priceBucket = bucketSize > 0 ? Math.round(lastPrice / bucketSize) : 0;
  const regionKey = `${symbol}:${dominant}:${priceBucket}`;

  return {
    symbol,
    timeframe,
    direction: dominant,
    score: normalizedScore,
    trend,
    volatilityState,
    volumeSource: source,
    liquidityNote:
      smcRes.status === 'CONFIRMED'
        ? smcRes.details
        : 'Liquidez concentrada nos extremos do range recente.',
    checks,
    timestamp: new Date().toISOString(),
    regionKey,
    meetsMinimumScore: dominant !== 'NONE' && normalizedScore >= riskConfig.minAiScore,
  };
}
