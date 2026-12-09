import type {
  BacktestResult,
  Candle,
  ClosedTrade,
  RiskConfig,
  StrategyConfig,
  SymbolCategory,
  SymbolInfo,
  Timeframe,
} from '../src/types/trading.ts';
import { evaluateConfluence } from './aiEngine.ts';
import { getPipSize, normalizeBrokerLot } from './riskManager.ts';

export interface SimSymbolSeed {
  symbol: string;
  category: SymbolCategory;
  description: string;
  basePrice: number;
  digits: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  tickSize: number;
  tickValue: number;
}

export const SANDBOX_SIM_SEEDS: SimSymbolSeed[] = [
  {
    symbol: 'EURUSD',
    category: 'FOREX',
    description: 'Euro vs US Dollar (Simulação)',
    basePrice: 1.0845,
    digits: 5,
    volumeMin: 0.01,
    volumeMax: 50,
    volumeStep: 0.01,
    tickSize: 0.00001,
    tickValue: 1.0,
  },
  {
    symbol: 'GBPUSD',
    category: 'FOREX',
    description: 'British Pound vs US Dollar (Simulação)',
    basePrice: 1.268,
    digits: 5,
    volumeMin: 0.01,
    volumeMax: 50,
    volumeStep: 0.01,
    tickSize: 0.00001,
    tickValue: 1.0,
  },
  {
    symbol: 'USDJPY',
    category: 'FOREX',
    description: 'US Dollar vs Japanese Yen (Simulação)',
    basePrice: 151.42,
    digits: 3,
    volumeMin: 0.01,
    volumeMax: 50,
    volumeStep: 0.01,
    tickSize: 0.001,
    tickValue: 0.66,
  },
  {
    symbol: 'AUDUSD',
    category: 'FOREX',
    description: 'Australian Dollar vs US Dollar (Simulação)',
    basePrice: 0.6542,
    digits: 5,
    volumeMin: 0.01,
    volumeMax: 50,
    volumeStep: 0.01,
    tickSize: 0.00001,
    tickValue: 1.0,
  },
  {
    symbol: 'USDCAD',
    category: 'FOREX',
    description: 'US Dollar vs Canadian Dollar (Simulação)',
    basePrice: 1.3895,
    digits: 5,
    volumeMin: 0.01,
    volumeMax: 50,
    volumeStep: 0.01,
    tickSize: 0.00001,
    tickValue: 0.72,
  },
  {
    symbol: 'XAUUSD',
    category: 'METALS',
    description: 'Gold vs US Dollar (Simulação)',
    basePrice: 2648.5,
    digits: 2,
    volumeMin: 0.01,
    volumeMax: 20,
    volumeStep: 0.01,
    tickSize: 0.01,
    tickValue: 1.0,
  },
  {
    symbol: 'XAGUSD',
    category: 'METALS',
    description: 'Silver vs US Dollar (Simulação)',
    basePrice: 31.42,
    digits: 3,
    volumeMin: 0.01,
    volumeMax: 20,
    volumeStep: 0.01,
    tickSize: 0.001,
    tickValue: 5.0,
  },
  {
    symbol: 'BTCUSD',
    category: 'CRYPTO',
    description: 'Bitcoin vs US Dollar (Simulação)',
    basePrice: 96450.0,
    digits: 2,
    volumeMin: 0.01,
    volumeMax: 10,
    volumeStep: 0.01,
    tickSize: 0.01,
    tickValue: 0.01,
  },
  {
    symbol: 'ETHUSD',
    category: 'CRYPTO',
    description: 'Ethereum vs US Dollar (Simulação)',
    basePrice: 3480.0,
    digits: 2,
    volumeMin: 0.01,
    volumeMax: 20,
    volumeStep: 0.01,
    tickSize: 0.01,
    tickValue: 0.01,
  },
];

export function generateHistoricalCandles(
  basePrice: number,
  digits: number,
  count = 240,
  stepSeconds = 900
): Candle[] {
  const nowSec = Math.floor(Date.now() / 1000);
  const startSec = nowSec - count * stepSeconds;
  const candles: Candle[] = [];
  let price = basePrice;
  const volScale = basePrice * 0.0014;

  // Deterministic cyclical market regimes (consolidation -> breakout -> retest -> trend)
  for (let i = 0; i < count; i++) {
    const cycle = i % 36;
    let drift = 0;
    let amplitude = volScale;
    let volBoost = 1.0;

    if (cycle < 18) {
      // Consolidation box
      drift = Math.sin(i * 0.7) * volScale * 0.25;
      amplitude = volScale * 0.55;
      volBoost = 0.75;
    } else if (cycle < 22) {
      // Expansion breakout
      const dir = Math.floor(i / 36) % 2 === 0 ? 1 : -1;
      drift = dir * volScale * 1.15;
      amplitude = volScale * 1.45;
      volBoost = 2.2;
    } else if (cycle < 26) {
      // Retest pullback
      const dir = Math.floor(i / 36) % 2 === 0 ? -1 : 1;
      drift = dir * volScale * 0.45;
      amplitude = volScale * 0.8;
      volBoost = 1.15;
    } else {
      // Continuation trend
      const dir = Math.floor(i / 36) % 2 === 0 ? 1 : -1;
      drift = dir * volScale * 0.75;
      amplitude = volScale * 1.1;
      volBoost = 1.55;
    }

    const noise = (Math.sin(i * 1.93) + Math.cos(i * 0.67)) * 0.35 * amplitude;
    const open = Number(price.toFixed(digits));
    const close = Number(Math.max(basePrice * 0.5, open + drift + noise).toFixed(digits));
    const wickUp = Math.abs(Math.sin(i * 2.11)) * amplitude * 0.75;
    const wickDown = Math.abs(Math.cos(i * 1.47)) * amplitude * 0.75;
    const high = Number((Math.max(open, close) + wickUp).toFixed(digits));
    const low = Number((Math.min(open, close) - wickDown).toFixed(digits));
    const tickVolume = Math.round((450 + Math.abs(Math.sin(i * 0.85)) * 400) * volBoost);

    candles.push({
      time: startSec + i * stepSeconds,
      open,
      high,
      low,
      close,
      tickVolume,
      realVolume: 0,
    });
    price = close;
  }
  return candles;
}

export function runBacktestSimulation(params: {
  symbolInfo: SymbolInfo;
  timeframe: Timeframe;
  candles: Candle[];
  strategies: StrategyConfig[];
  riskConfig: RiskConfig;
  initialBalance: number;
}): BacktestResult {
  const { symbolInfo, timeframe, candles, strategies, riskConfig, initialBalance } = params;
  const pipSize = getPipSize(symbolInfo);
  const lot = normalizeBrokerLot(symbolInfo.customLot ?? riskConfig.defaultLot, symbolInfo);
  const pipValuePerLot = symbolInfo.category === 'CRYPTO' ? 1 : 10;

  let balance = initialBalance;
  let peakEquity = initialBalance;
  let maxDrawdown = 0;
  let blockedByRiskCount = 0;

  let currentDay = '';
  let dailyPnL = 0;
  let dailyTrades = 0;
  let consecutiveLosses = 0;

  const trades: ClosedTrade[] = [];
  const equityCurve: { index: number; time: string; equity: number }[] = [
    { index: 0, time: new Date(candles[0].time * 1000).toISOString(), equity: balance },
  ];

  let activeTrade: {
    direction: 'BUY' | 'SELL';
    openPrice: number;
    sl: number;
    tp: number;
    strategy: string;
    aiScore: number;
    openTime: string;
  } | null = null;

  for (let i = 40; i < candles.length; i++) {
    const bar = candles[i];
    const barDate = new Date(bar.time * 1000).toISOString();
    const dayKey = barDate.slice(0, 10);
    if (dayKey !== currentDay) {
      currentDay = dayKey;
      dailyPnL = 0;
      dailyTrades = 0;
      consecutiveLosses = 0;
    }

    // Manage active trade exit + trailing stop / break-even
    if (activeTrade) {
      // Break-even check
      if (riskConfig.breakEvenPips > 0) {
        const profitPips =
          activeTrade.direction === 'BUY'
            ? (bar.high - activeTrade.openPrice) / pipSize
            : (activeTrade.openPrice - bar.low) / pipSize;
        if (profitPips >= riskConfig.breakEvenPips) {
          if (activeTrade.direction === 'BUY' && activeTrade.sl < activeTrade.openPrice) {
            activeTrade.sl = activeTrade.openPrice;
          } else if (activeTrade.direction === 'SELL' && activeTrade.sl > activeTrade.openPrice) {
            activeTrade.sl = activeTrade.openPrice;
          }
        }
      }

      // Trailing stop
      if (riskConfig.trailingStopPips > 0) {
        const trailDist = riskConfig.trailingStopPips * pipSize;
        if (activeTrade.direction === 'BUY') {
          const candidateSl = bar.high - trailDist;
          if (candidateSl > activeTrade.sl) activeTrade.sl = candidateSl;
        } else {
          const candidateSl = bar.low + trailDist;
          if (candidateSl < activeTrade.sl) activeTrade.sl = candidateSl;
        }
      }

      let exitPrice: number | null = null;
      if (activeTrade.direction === 'BUY') {
        if (bar.low <= activeTrade.sl) exitPrice = activeTrade.sl;
        else if (bar.high >= activeTrade.tp) exitPrice = activeTrade.tp;
      } else {
        if (bar.high >= activeTrade.sl) exitPrice = activeTrade.sl;
        else if (bar.low <= activeTrade.tp) exitPrice = activeTrade.tp;
      }

      if (exitPrice !== null) {
        const pips =
          activeTrade.direction === 'BUY'
            ? (exitPrice - activeTrade.openPrice) / pipSize
            : (activeTrade.openPrice - exitPrice) / pipSize;
        const profit = Number((pips * pipValuePerLot * lot).toFixed(2));
        balance = Number((balance + profit).toFixed(2));
        dailyPnL += profit;
        if (profit >= 0) consecutiveLosses = 0;
        else consecutiveLosses += 1;

        trades.push({
          id: `bt_${i}_${bar.time}`,
          ticket: `BT-${1000 + trades.length}`,
          symbol: symbolInfo.symbol,
          direction: activeTrade.direction,
          lot,
          openPrice: activeTrade.openPrice,
          closePrice: Number(exitPrice.toFixed(symbolInfo.digits)),
          sl: Number(activeTrade.sl.toFixed(symbolInfo.digits)),
          tp: Number(activeTrade.tp.toFixed(symbolInfo.digits)),
          strategy: activeTrade.strategy,
          aiScore: activeTrade.aiScore,
          openTime: activeTrade.openTime,
          closeTime: barDate,
          profit,
          outcome: profit >= 0 ? 'WIN' : 'LOSS',
          mode: 'BACKTEST',
        });

        peakEquity = Math.max(peakEquity, balance);
        const dd = peakEquity > 0 ? ((peakEquity - balance) / peakEquity) * 100 : 0;
        maxDrawdown = Math.max(maxDrawdown, dd);
        equityCurve.push({ index: trades.length, time: barDate, equity: balance });
        activeTrade = null;
      }
      continue;
    }

    // Check daily risk limits before evaluating new entry
    const dailyStopHit = riskConfig.dailyStopLossMoney > 0 && dailyPnL <= -riskConfig.dailyStopLossMoney;
    const dailyTpHit = riskConfig.dailyTakeProfitMoney > 0 && dailyPnL >= riskConfig.dailyTakeProfitMoney;
    const maxTradesHit = riskConfig.maxDailyTrades > 0 && dailyTrades >= riskConfig.maxDailyTrades;
    const maxLossStreakHit =
      riskConfig.maxConsecutiveLosses > 0 && consecutiveLosses >= riskConfig.maxConsecutiveLosses;

    const windowCandles = candles.slice(Math.max(0, i - 60), i + 1);
    const confluence = evaluateConfluence(symbolInfo.symbol, timeframe, windowCandles, strategies, riskConfig);

    if (confluence.meetsMinimumScore) {
      if (dailyStopHit || dailyTpHit || maxTradesHit || maxLossStreakHit) {
        blockedByRiskCount += 1;
        continue;
      }

      const slDist = riskConfig.defaultSlPips * pipSize;
      const tpDist = riskConfig.defaultTpPips * pipSize;
      const entry = bar.close;
      const topStrat =
        confluence.checks
          .filter((c) => c.status === 'CONFIRMED' && c.direction === confluence.direction)
          .sort((a, b) => b.scoreContribution - a.scoreContribution)[0]?.strategyName || 'Confluência IA';

      activeTrade = {
        direction: confluence.direction as 'BUY' | 'SELL',
        openPrice: entry,
        sl: confluence.direction === 'BUY' ? entry - slDist : entry + slDist,
        tp: confluence.direction === 'BUY' ? entry + tpDist : entry - tpDist,
        strategy: topStrat,
        aiScore: confluence.score,
        openTime: barDate,
      };
      dailyTrades += 1;
    }
  }

  const wins = trades.filter((t) => t.outcome === 'WIN').length;
  const losses = trades.length - wins;
  const grossWin = trades.filter((t) => t.profit > 0).reduce((acc, t) => acc + t.profit, 0);
  const grossLoss = Math.abs(trades.filter((t) => t.profit < 0).reduce((acc, t) => acc + t.profit, 0));
  const profitFactor = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 99 : 0;

  return {
    symbol: symbolInfo.symbol,
    timeframe,
    totalBars: candles.length,
    totalTrades: trades.length,
    wins,
    losses,
    winRate: trades.length > 0 ? Number(((wins / trades.length) * 100).toFixed(1)) : 0,
    netProfit: Number((balance - initialBalance).toFixed(2)),
    maxDrawdown: Number(maxDrawdown.toFixed(2)),
    profitFactor,
    equityCurve,
    trades: trades.reverse(),
    blockedByRiskCount,
  };
}
