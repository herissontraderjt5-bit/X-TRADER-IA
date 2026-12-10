import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {
  claimFirstRunPasscode,
  getBridgeToken,
  isAuthConfigured,
  issueSessionToken,
  requireMt5BridgeAuth,
  requireOperatorAuth,
  rotateBridgeToken,
  verifyMt5BridgeToken,
  verifyOperatorPasscode,
} from './auth.ts';
import { evaluateConfluence } from './aiEngine.ts';
import {
  generateHistoricalCandles,
  runBacktestSimulation,
  SANDBOX_SIM_SEEDS,
} from './backtester.ts';
import {
  bulkUpdateSymbolsAi,
  categorizeSymbol,
  deleteOpenPosition,
  getAiLogs,
  getAllSymbolCandles,
  getAppState,
  getMt5Runtime,
  getOpenPositions,
  getPendingMt5OrderById,
  getPendingMt5Orders,
  getProfiles,
  getRiskConfig,
  getStrategies,
  getSymbolCandles,
  getSymbols,
  getTradeHistory,
  hasPendingMt5OrderForSymbol,
  initDatabase,
  insertAiLog,
  insertClosedTrade,
  insertPendingMt5Order,
  saveMt5Runtime,
  saveProfile,
  saveRiskConfig,
  saveStrategy,
  updateAppState,
  updatePendingMt5OrderStatus,
  updateSymbolPreferences,
  upsertOpenPosition,
  upsertSymbol,
  upsertSymbolCandlesBatch,
  upsertSymbolsBatch,
} from './db.ts';
import { atr, getVolumeArray } from './indicators.ts';
import { evaluateRiskGate, getPipSize } from './riskManager.ts';
import type {
  AccountMetrics,
  AIStatus,
  Candle,
  ClosedTrade,
  ConfluenceAnalysis,
  ExecutionMode,
  MT5ConnectionStatus,
  OpenPosition,
  RiskConfig,
  StrategyConfig,
  SymbolInfo,
  TerminalSnapshot,
  Timeframe,
} from '../src/types/trading.ts';

export const app = express();
app.use(express.json({ limit: '6mb' }));

let dbInitPromise: Promise<void> | null = null;
export function ensureDbInitialized(): Promise<void> {
  if (!dbInitPromise) {
    dbInitPromise = initDatabase().catch((err) => {
      dbInitPromise = null;
      throw err;
    });
  }
  return dbInitPromise;
}

app.use('/api', async (_req, _res, next) => {
  try {
    await ensureDbInitialized();
    next();
  } catch (err) {
    next(err);
  }
});

let onBroadcastSnapshot: (() => Promise<void>) | null = null;
export function setOnBroadcastSnapshot(fn: () => Promise<void>): void {
  onBroadcastSnapshot = fn;
}

// In-memory live telemetry & candle buffers (populated by MT5 EA or explicit Sandbox Simulator)
const candleStore = new Map<string, Candle[]>();
const latestConfluences: Record<string, ConfluenceAnalysis> = {};
const enteredRegions = new Set<string>();

let simBalance = 500.0;
let simTickCounter = 0;

let liveMt5Account: AccountMetrics = {
  balance: 0,
  equity: 0,
  freeMargin: 0,
  marginUsed: 0,
  marginLevel: 0,
  dailyPnL: 0,
  totalTrades: 0,
  wins: 0,
  losses: 0,
  winRate: 0,
  cumulativePnL: 0,
  consecutiveLosses: 0,
  dailyTradeCount: 0,
  brokerName: 'Aguardando EA MetaTrader 5',
  accountNumber: '—',
  currency: 'USD',
  leverage: 0,
  tradeAllowed: false,
  mt5TradeMode: 'UNKNOWN',
  lastHeartbeatAt: null,
};

function isMt5Connected(lastHeartbeatAt: string | null = liveMt5Account.lastHeartbeatAt): boolean {
  if (!lastHeartbeatAt) return false;
  const ageMs = Date.now() - new Date(lastHeartbeatAt).getTime();
  return ageMs < 30000;
}

function getConnectionStatus(
  mode: ExecutionMode,
  lastHeartbeatAt: string | null = liveMt5Account.lastHeartbeatAt
): MT5ConnectionStatus {
  if (mode === 'SIMULATION') return 'SIMULATION_ACTIVE';
  return isMt5Connected(lastHeartbeatAt) ? 'CONNECTED_EA' : 'DISCONNECTED';
}

async function computeStatsFromHistory(mode: ExecutionMode): Promise<{
  dailyPnL: number;
  dailyTradeCount: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  cumulativePnL: number;
  consecutiveLosses: number;
}> {
  const history = (await getTradeHistory(500)).filter((t) =>
    mode === 'SIMULATION' ? t.mode === 'SIMULATION' : t.mode !== 'SIMULATION' && t.mode !== 'BACKTEST'
  );
  const today = new Date().toISOString().slice(0, 10);
  const todayTrades = history.filter((t) => t.closeTime.slice(0, 10) === today);
  const dailyPnL = Number(todayTrades.reduce((sum, t) => sum + t.profit, 0).toFixed(2));
  const cumulativePnL = Number(history.reduce((sum, t) => sum + t.profit, 0).toFixed(2));
  const wins = history.filter((t) => t.outcome === 'WIN').length;
  const losses = history.length - wins;
  const winRate = history.length > 0 ? Number(((wins / history.length) * 100).toFixed(1)) : 0;

  let consecutiveLosses = 0;
  for (const t of todayTrades) {
    if (t.outcome === 'LOSS') consecutiveLosses += 1;
    else break;
  }

  return {
    dailyPnL,
    dailyTradeCount: todayTrades.length,
    totalTrades: history.length,
    wins,
    losses,
    winRate,
    cumulativePnL,
    consecutiveLosses,
  };
}

async function getEffectiveAccount(
  mode: ExecutionMode,
  runtimeAccount?: AccountMetrics
): Promise<AccountMetrics> {
  const [stats, positions] = await Promise.all([
    computeStatsFromHistory(mode),
    getOpenPositions(mode),
  ]);
  const floating = Number(positions.reduce((s, p) => s + p.profit, 0).toFixed(2));

  if (mode === 'SIMULATION') {
    const usedMargin = Number(
      positions.reduce((s, p) => s + p.lot * 1000 * 0.25, 0).toFixed(2)
    );
    const equity = Number((simBalance + floating).toFixed(2));
    const freeMargin = Number(Math.max(0, equity - usedMargin).toFixed(2));
    const marginLevel = usedMargin > 0 ? Number(((equity / usedMargin) * 100).toFixed(1)) : 0;
    return {
      balance: Number(simBalance.toFixed(2)),
      equity,
      freeMargin,
      marginUsed: usedMargin,
      marginLevel,
      dailyPnL: Number((stats.dailyPnL + floating).toFixed(2)),
      totalTrades: stats.totalTrades,
      wins: stats.wins,
      losses: stats.losses,
      winRate: stats.winRate,
      cumulativePnL: stats.cumulativePnL,
      consecutiveLosses: stats.consecutiveLosses,
      dailyTradeCount: stats.dailyTradeCount,
      brokerName: 'Simulador Sandbox Local (Dados Sintéticos)',
      accountNumber: 'SIM-500',
      currency: 'USD',
      leverage: 100,
      tradeAllowed: true,
      mt5TradeMode: 'DEMO',
      lastHeartbeatAt: new Date().toISOString(),
    };
  }

  // Real/Demo MT5 telemetry (prefer persisted runtimeAccount from Supabase)
  const baseAccount = runtimeAccount ?? liveMt5Account;
  const connected = isMt5Connected(baseAccount.lastHeartbeatAt);
  return {
    ...baseAccount,
    dailyPnL: Number((stats.dailyPnL + floating).toFixed(2)),
    totalTrades: stats.totalTrades,
    wins: stats.wins,
    losses: stats.losses,
    winRate: stats.winRate,
    cumulativePnL: stats.cumulativePnL,
    consecutiveLosses: stats.consecutiveLosses,
    dailyTradeCount: stats.dailyTradeCount,
    tradeAllowed: connected ? baseAccount.tradeAllowed : false,
  };
}

export async function buildSnapshot(): Promise<TerminalSnapshot> {
  const [appState, runtime, candleData] = await Promise.all([
    getAppState(),
    getMt5Runtime(),
    getAllSymbolCandles(),
  ]);
  const connectionStatus = getConnectionStatus(appState.executionMode, runtime.account.lastHeartbeatAt);
  const [
    account,
    allSymbols,
    riskConfig,
    strategies,
    profiles,
    openPositions,
    tradeHistory,
    aiLogs,
  ] = await Promise.all([
    getEffectiveAccount(appState.executionMode, runtime.account),
    getSymbols(),
    getRiskConfig(),
    getStrategies(),
    getProfiles(),
    getOpenPositions(appState.executionMode),
    getTradeHistory(200),
    getAiLogs(100),
  ]);
  const visibleSymbols =
    appState.executionMode === 'SIMULATION'
      ? allSymbols
      : allSymbols.filter((s) => !s.description.includes('(Simulação)'));

  return {
    aiStatus: appState.aiStatus,
    aiStatusReason: appState.aiStatusReason,
    executionMode: appState.executionMode,
    realModeConfirmed: appState.realModeConfirmed,
    connectionStatus,
    activeProfileName: appState.activeProfileName,
    account,
    riskConfig,
    strategies,
    profiles,
    symbols: visibleSymbols,
    openPositions,
    tradeHistory,
    aiLogs,
    latestConfluences: { ...latestConfluences, ...candleData.confluencesMap },
    serverTime: new Date().toISOString(),
  };
}

async function broadcastSnapshot(): Promise<void> {
  if (onBroadcastSnapshot) {
    await onBroadcastSnapshot();
  }
}

async function ensureSimulationMarketSeeded(): Promise<void> {
  const existing = await getSymbols();
  if (existing.some((s) => SANDBOX_SIM_SEEDS.some((seed) => seed.symbol === s.symbol))) {
    // Ensure candleStore has candles for simulation symbols
    for (const seed of SANDBOX_SIM_SEEDS) {
      if (!candleStore.has(seed.symbol)) {
        candleStore.set(seed.symbol, generateHistoricalCandles(seed.basePrice, seed.digits, 140, 900));
      }
    }
    return;
  }

  const now = new Date().toISOString();
  for (const seed of SANDBOX_SIM_SEEDS) {
    const candles = generateHistoricalCandles(seed.basePrice, seed.digits, 140, 900);
    candleStore.set(seed.symbol, candles);
    const last = candles[candles.length - 1];
    const spread = seed.tickSize * 12;
    await upsertSymbol({
      symbol: seed.symbol,
      baseSymbol: seed.symbol,
      category: seed.category,
      description: seed.description,
      bid: last.close,
      ask: Number((last.close + spread).toFixed(seed.digits)),
      spread: 12,
      digits: seed.digits,
      volumeMin: seed.volumeMin,
      volumeMax: seed.volumeMax,
      volumeStep: seed.volumeStep,
      tickSize: seed.tickSize,
      tickValue: seed.tickValue,
      changePct: 0,
      trend: 'NEUTRAL',
      volume: last.tickVolume,
      volumeSource: 'TICK_VOLUME',
      volatility: 0.1,
      signal: 'NONE',
      aiScore: 0,
      analysisStatus: 'Aguardando análise',
      isFavorite: ['EURUSD', 'GBPUSD', 'XAUUSD', 'BTCUSD'].includes(seed.symbol),
      aiEnabled: ['EURUSD', 'XAUUSD', 'BTCUSD'].includes(seed.symbol),
      customLot: null,
      updatedAt: now,
    });
  }
}

async function advanceSimulationTick(): Promise<void> {
  await ensureSimulationMarketSeeded();
  simTickCounter += 1;
  const nowSec = Math.floor(Date.now() / 1000);
  const nowIso = new Date().toISOString();
  const allSymbols = await getSymbols();

  for (const sym of allSymbols) {
    const seed = SANDBOX_SIM_SEEDS.find((s) => s.symbol === sym.symbol);
    if (!seed) continue;

    let candles = candleStore.get(sym.symbol);
    if (!candles || candles.length < 60) {
      candles = generateHistoricalCandles(seed.basePrice, seed.digits, 140, 900);
      candleStore.set(sym.symbol, candles);
    }

    const lastCandle = candles[candles.length - 1];
    const stepSize = seed.basePrice * 0.00065;
    const wave =
      Math.sin((simTickCounter + sym.symbol.charCodeAt(0)) * 0.45) * stepSize +
      Math.cos(simTickCounter * 0.19) * stepSize * 0.6;
    const nextPrice = Number(Math.max(seed.basePrice * 0.6, lastCandle.close + wave).toFixed(sym.digits));

    // Append a new 15m bar every 6 ticks for active pattern transitions in sandbox
    if (simTickCounter % 6 === 0) {
      candles.push({
        time: nowSec,
        open: lastCandle.close,
        high: Number((Math.max(lastCandle.close, nextPrice) + stepSize * 0.3).toFixed(sym.digits)),
        low: Number((Math.min(lastCandle.close, nextPrice) - stepSize * 0.3).toFixed(sym.digits)),
        close: nextPrice,
        tickVolume: Math.round(500 + Math.abs(Math.sin(simTickCounter * 0.9)) * 1200),
        realVolume: 0,
      });
      if (candles.length > 200) candles.shift();
    } else {
      lastCandle.close = nextPrice;
      lastCandle.high = Number(Math.max(lastCandle.high, nextPrice).toFixed(sym.digits));
      lastCandle.low = Number(Math.min(lastCandle.low, nextPrice).toFixed(sym.digits));
      lastCandle.tickVolume += Math.round(45 + Math.abs(Math.sin(simTickCounter)) * 90);
    }

    const spreadVal = sym.tickSize * 12;
    const prevClose = candles[Math.max(0, candles.length - 20)].close;
    const changePct = prevClose > 0 ? Number((((nextPrice - prevClose) / prevClose) * 100).toFixed(3)) : 0;

    await upsertSymbol({
      ...sym,
      bid: nextPrice,
      ask: Number((nextPrice + spreadVal).toFixed(sym.digits)),
      changePct,
      volume: candles[candles.length - 1].tickVolume,
      volumeSource: 'TICK_VOLUME',
      updatedAt: nowIso,
    });
  }

  // Update simulation open positions PnL + SL/TP/Trailing/Break-even
  const [risk, simPositions, updatedSymbols] = await Promise.all([
    getRiskConfig(),
    getOpenPositions('SIMULATION'),
    getSymbols(),
  ]);
  const updatedSymbolsMap = new Map(updatedSymbols.map((s) => [s.symbol, s]));

  for (const pos of simPositions) {
    const sym = updatedSymbolsMap.get(pos.symbol);
    if (!sym) continue;
    const pipSize = getPipSize(sym);
    const curPrice = pos.direction === 'BUY' ? sym.bid : sym.ask;
    const pips =
      pos.direction === 'BUY' ? (curPrice - pos.openPrice) / pipSize : (pos.openPrice - curPrice) / pipSize;
    const pipValue = sym.category === 'CRYPTO' ? 1 : 10;
    const profit = Number((pips * pipValue * pos.lot).toFixed(2));

    let nextSl = pos.sl;
    // Break-even
    if (risk.breakEvenPips > 0 && pips >= risk.breakEvenPips) {
      if (pos.direction === 'BUY' && nextSl < pos.openPrice) nextSl = pos.openPrice;
      if (pos.direction === 'SELL' && nextSl > pos.openPrice) nextSl = pos.openPrice;
    }
    // Trailing Stop
    if (risk.trailingStopPips > 0 && pips > risk.trailingStopPips) {
      const trailDist = risk.trailingStopPips * pipSize;
      if (pos.direction === 'BUY') {
        const cand = Number((curPrice - trailDist).toFixed(sym.digits));
        if (cand > nextSl) nextSl = cand;
      } else {
        const cand = Number((curPrice + trailDist).toFixed(sym.digits));
        if (cand < nextSl) nextSl = cand;
      }
    }

    const hitSl = pos.direction === 'BUY' ? curPrice <= nextSl : curPrice >= nextSl;
    const hitTp = pos.direction === 'BUY' ? curPrice >= pos.tp : curPrice <= pos.tp;

    if (hitSl || hitTp) {
      const closePrice = hitTp ? pos.tp : nextSl;
      const finalPips =
        pos.direction === 'BUY' ? (closePrice - pos.openPrice) / pipSize : (pos.openPrice - closePrice) / pipSize;
      const finalProfit = Number((finalPips * pipValue * pos.lot).toFixed(2));
      simBalance = Number((simBalance + finalProfit).toFixed(2));
      await deleteOpenPosition(pos.ticket);
      await insertClosedTrade({
        id: `sim_close_${pos.ticket}_${Date.now()}`,
        ticket: pos.ticket,
        symbol: pos.symbol,
        direction: pos.direction,
        lot: pos.lot,
        openPrice: pos.openPrice,
        closePrice,
        sl: nextSl,
        tp: pos.tp,
        strategy: pos.strategy,
        aiScore: pos.aiScore,
        openTime: pos.openTime,
        closeTime: nowIso,
        profit: finalProfit,
        outcome: finalProfit >= 0 ? 'WIN' : 'LOSS',
        mode: 'SIMULATION',
      });
    } else {
      await upsertOpenPosition({
        ...pos,
        currentPrice: curPrice,
        sl: nextSl,
        profit,
      });
    }
  }
}

export async function runAiCycle(): Promise<void> {
  const [appState, runtime, candleData] = await Promise.all([
    getAppState(),
    getMt5Runtime(),
    getAllSymbolCandles(),
  ]);
  const mode = appState.executionMode;

  // Hydrate in-memory caches from Supabase for serverless consistency
  for (const [sym, candles] of candleData.candlesMap.entries()) {
    if (!candleStore.has(sym)) {
      candleStore.set(sym, candles);
    }
  }
  for (const r of runtime.enteredRegions) {
    enteredRegions.add(r);
  }

  if (mode === 'SIMULATION') {
    await advanceSimulationTick();
  }

  // Connection integrity watch for DEMO/REAL
  if ((mode === 'DEMO' || mode === 'REAL') && !isMt5Connected(runtime.account.lastHeartbeatAt)) {
    if (appState.aiStatus === 'ANALYZING' || appState.aiStatus === 'TRADING') {
      await updateAppState({
        aiStatus: 'CONNECTION_ERROR',
        aiStatusReason: 'Conexão com o MetaTrader 5 perdida. Novas entradas bloqueadas.',
      });
    }
    await broadcastSnapshot();
    return;
  }

  // If connection recovered from CONNECTION_ERROR
  if ((mode === 'DEMO' || mode === 'REAL') && isMt5Connected(runtime.account.lastHeartbeatAt) && appState.aiStatus === 'CONNECTION_ERROR') {
    await updateAppState({
      aiStatus: 'PAUSED',
      aiStatusReason: 'Conexão MT5 restabelecida. Retome a IA quando estiver pronto.',
    });
  }

  const [risk, strategies, symbols, account, openPositions, pendingOrders] = await Promise.all([
    getRiskConfig(),
    getStrategies(),
    getSymbols(),
    getEffectiveAccount(mode, runtime.account),
    getOpenPositions(mode),
    getPendingMt5Orders(100),
  ]);

  const effectiveOpenPositions: OpenPosition[] = [
    ...openPositions,
    ...pendingOrders
      .filter((o) => o.mode === mode && (o.action_type === 'OPEN_BUY' || o.action_type === 'OPEN_SELL'))
      .map((o) => ({
        ticket: o.id,
        symbol: o.symbol,
        direction: (o.direction === 'SELL' ? 'SELL' : 'BUY') as 'BUY' | 'SELL',
        lot: Number(o.lot ?? 0.01),
        openPrice: 0,
        currentPrice: 0,
        sl: Number(o.sl ?? 0),
        tp: Number(o.tp ?? 0),
        profit: 0,
        swap: 0,
        commission: 0,
        strategy: String(o.strategy || 'IA'),
        aiScore: Number(o.ai_score ?? 0),
        openTime: o.created_at,
        mode,
        confirmedByMt5: false,
      })),
  ];

  const isAiActive = appState.aiStatus === 'ANALYZING' || appState.aiStatus === 'TRADING';
  const symbolUpdates: SymbolInfo[] = [];
  const confluenceUpdates: { symbol: string; confluence: ConfluenceAnalysis }[] = [];
  const initialRegionsCount = enteredRegions.size;
  const candidates: { sym: SymbolInfo; confluence: ConfluenceAnalysis }[] = [];

  for (const sym of symbols) {
    if (mode !== 'SIMULATION' && sym.description.includes('(Simulação)')) continue;
    const candles = candleStore.get(sym.symbol);
    if (!candles || candles.length < 30) continue;

    const confluence = evaluateConfluence(sym.symbol, risk.primaryTimeframe, candles, strategies, risk);
    latestConfluences[sym.symbol] = confluence;
    confluenceUpdates.push({ symbol: sym.symbol, confluence });

    const atrArr = atr(candles, 14);
    const curAtr = Number.isFinite(atrArr[atrArr.length - 1]) ? atrArr[atrArr.length - 1] : 0;
    const relVol = sym.bid > 0 ? Number(((curAtr / sym.bid) * 100).toFixed(3)) : 0;
    const { volumes, source } = getVolumeArray(candles);

    let analysisStatus = 'Monitorando';
    if (!sym.aiEnabled) {
      analysisStatus = 'Não autorizado';
    } else if (confluence.meetsMinimumScore) {
      analysisStatus = `Sinal ${confluence.direction} (${confluence.score}/100)`;
    } else if (confluence.score > 0) {
      analysisStatus = `Aguardando confluência (${confluence.score}/${risk.minAiScore})`;
    }

    symbolUpdates.push({
      ...sym,
      trend: confluence.trend,
      volatility: relVol,
      volume: volumes[volumes.length - 1] ?? sym.volume,
      volumeSource: source,
      signal: confluence.meetsMinimumScore ? confluence.direction : 'NONE',
      aiScore: confluence.score,
      analysisStatus,
      updatedAt: new Date().toISOString(),
    });

    if (!isAiActive || !sym.aiEnabled) continue;

    // Evaluate only when minimum confluence is reached (or when daily limits trigger)
    const dailyLimitCrossed =
      (risk.dailyStopLossMoney > 0 && account.dailyPnL <= -Math.abs(risk.dailyStopLossMoney)) ||
      (risk.dailyTakeProfitMoney > 0 && account.dailyPnL >= risk.dailyTakeProfitMoney) ||
      (risk.maxDailyTrades > 0 && account.dailyTradeCount >= risk.maxDailyTrades) ||
      (risk.maxConsecutiveLosses > 0 && account.consecutiveLosses >= risk.maxConsecutiveLosses);

    if (!confluence.meetsMinimumScore && !dailyLimitCrossed) continue;
    candidates.push({ sym, confluence });
  }

  // Prioritize strongest confluence signals first so available position slots go to top setups
  candidates.sort((a, b) => b.confluence.score - a.confluence.score);

  for (const { sym, confluence } of candidates) {
    const riskGate = evaluateRiskGate({
      mode,
      realModeConfirmed: appState.realModeConfirmed,
      connectionOk: getConnectionStatus(mode, runtime.account.lastHeartbeatAt) !== 'DISCONNECTED',
      aiStatus: appState.aiStatus,
      account,
      risk,
      symbol: sym,
      confluence,
      openPositions: effectiveOpenPositions,
      alreadyEnteredRegions: enteredRegions,
    });

    if (!riskGate.allowed) {
      if (riskGate.triggeredDailyLimit && riskGate.nextAiStatus) {
        await updateAppState({
          aiStatus: riskGate.nextAiStatus,
          aiStatusReason: riskGate.reason,
          dailyLockDate: new Date().toISOString().slice(0, 10),
        });
        await insertAiLog({
          id: `log_${crypto.randomUUID()}`,
          timestamp: new Date().toISOString(),
          symbol: sym.symbol,
          direction: confluence.direction,
          score: confluence.score,
          action: 'BLOCKED_RISK',
          reason: riskGate.reason,
          mode,
          breakdown: confluence.checks,
        });
        break;
      }

      if (confluence.meetsMinimumScore) {
        const logAction = riskGate.reason.includes('duplicada') || riskGate.reason.includes('região')
          ? 'BLOCKED_DUPLICATE'
          : 'BLOCKED_RISK';
        await insertAiLog({
          id: `log_${crypto.randomUUID()}`,
          timestamp: new Date().toISOString(),
          symbol: sym.symbol,
          direction: confluence.direction,
          score: confluence.score,
          action: logAction,
          reason: riskGate.reason,
          mode,
          breakdown: confluence.checks,
        });
      }
      continue;
    }

    // Approved for execution!
    const topStrat =
      confluence.checks
        .filter((c) => c.status === 'CONFIRMED' && c.direction === confluence.direction)
        .sort((a, b) => b.scoreContribution - a.scoreContribution)[0]?.strategyName || 'Confluência IA';

    enteredRegions.add(confluence.regionKey);

    if (mode === 'SIMULATION') {
      const ticket = `SIM-${Math.floor(100000 + Math.random() * 899999)}`;
      const entryPrice = confluence.direction === 'BUY' ? sym.ask : sym.bid;
      const newPos: OpenPosition = {
        ticket,
        symbol: sym.symbol,
        direction: confluence.direction as 'BUY' | 'SELL',
        lot: riskGate.normalizedLot,
        openPrice: entryPrice,
        currentPrice: entryPrice,
        sl: riskGate.slPrice,
        tp: riskGate.tpPrice,
        profit: 0,
        swap: 0,
        commission: 0,
        strategy: topStrat,
        aiScore: confluence.score,
        openTime: new Date().toISOString(),
        mode: 'SIMULATION',
        confirmedByMt5: true,
      };
      await upsertOpenPosition(newPos);
      effectiveOpenPositions.push(newPos);
      await updateAppState({ aiStatus: 'TRADING', aiStatusReason: `Operando em ${sym.symbol} (${confluence.direction})` });
      await insertAiLog({
        id: `log_${crypto.randomUUID()}`,
        timestamp: new Date().toISOString(),
        symbol: sym.symbol,
        direction: confluence.direction,
        score: confluence.score,
        action: 'EXECUTED',
        reason: `Ordem simulada executada: ${confluence.direction} ${riskGate.normalizedLot} lote em ${entryPrice}.`,
        mode: 'SIMULATION',
        breakdown: confluence.checks,
      });
    } else if (mode === 'DEMO' || mode === 'REAL') {
      // Never mark executed until MT5 confirms! Queue for EA execution.
      const existingPending = await hasPendingMt5OrderForSymbol(sym.symbol);
      if (!existingPending) {
        const orderId = `ord_${crypto.randomUUID()}`;
        const nowIso = new Date().toISOString();
        await insertPendingMt5Order({
          id: orderId,
          action_type: confluence.direction === 'BUY' ? 'OPEN_BUY' : 'OPEN_SELL',
          symbol: sym.symbol,
          direction: confluence.direction,
          lot: riskGate.normalizedLot,
          sl: riskGate.slPrice,
          tp: riskGate.tpPrice,
          ticket: null,
          strategy: topStrat,
          ai_score: confluence.score,
          mode,
          status: 'PENDING_EA',
          created_at: nowIso,
          updated_at: nowIso,
        });
        effectiveOpenPositions.push({
          ticket: orderId,
          symbol: sym.symbol,
          direction: confluence.direction as 'BUY' | 'SELL',
          lot: riskGate.normalizedLot,
          openPrice: 0,
          currentPrice: 0,
          sl: riskGate.slPrice,
          tp: riskGate.tpPrice,
          profit: 0,
          swap: 0,
          commission: 0,
          strategy: topStrat,
          aiScore: confluence.score,
          openTime: nowIso,
          mode,
          confirmedByMt5: false,
        });
        await updateAppState({
          aiStatus: 'TRADING',
          aiStatusReason: `Ordem enviada ao MT5 (${sym.symbol} ${confluence.direction}) aguardando confirmação.`,
        });
        await insertAiLog({
          id: `log_${crypto.randomUUID()}`,
          timestamp: nowIso,
          symbol: sym.symbol,
          direction: confluence.direction,
          score: confluence.score,
          action: 'QUEUED_MT5',
          reason: `Ordem enfileirada para o EA MT5 (${confluence.direction} ${riskGate.normalizedLot} lotes, SL ${riskGate.slPrice}, TP ${riskGate.tpPrice}).`,
          mode,
          breakdown: confluence.checks,
        });
      }
    }
  }

  await Promise.all([
    upsertSymbolsBatch(symbolUpdates),
    upsertSymbolCandlesBatch(confluenceUpdates),
    enteredRegions.size !== initialRegionsCount
      ? saveMt5Runtime({ enteredRegions: Array.from(enteredRegions) })
      : Promise.resolve(),
  ]);

  await broadcastSnapshot();
}

// ============================================================================
// AUTHENTICATION ROUTES
// ============================================================================
app.get('/api/auth/status', async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(await isAuthConfigured());
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/claim', async (req, res, next) => {
  try {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = await claimFirstRunPasscode(passcode);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const token = issueSessionToken();
    res.json({ token });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!(await verifyOperatorPasscode(passcode))) {
      res.status(401).json({ error: 'Senha inválida.' });
      return;
    }
    const token = issueSessionToken();
    res.json({ token });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// OPERATOR TERMINAL ROUTES (Authenticated)
// ============================================================================
app.get('/api/terminal/snapshot', requireOperatorAuth, async (_req, res, next) => {
  try {
    const appState = await getAppState();
    if (appState.executionMode === 'SIMULATION') {
      await ensureSimulationMarketSeeded();
      await runAiCycle();
    }
    res.json(await buildSnapshot());
  } catch (err) {
    next(err);
  }
});

app.get('/api/terminal/candles/:symbol', requireOperatorAuth, async (req, res, next) => {
  try {
    const symbol = String(req.params.symbol || '').trim();
    const appState = await getAppState();
    if (appState.executionMode === 'SIMULATION' && !candleStore.has(symbol)) {
      await ensureSimulationMarketSeeded();
    }
    let candles = candleStore.get(symbol) || [];
    let confluence = latestConfluences[symbol] || null;
    if (candles.length === 0) {
      const persisted = await getSymbolCandles(symbol);
      candles = persisted.candles;
      confluence = confluence || persisted.confluence;
    }
    res.json({
      symbol,
      candles,
      confluence,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/ai/control', requireOperatorAuth, async (req, res, next) => {
  try {
    const action = String(req.body?.action || '').toUpperCase();
    const state = await getAppState();
    const mode = state.executionMode;

    if (action === 'PAUSE') {
      await updateAppState({
        aiStatus: 'PAUSED',
        aiStatusReason: 'IA pausada manualmente. Posições abertas permanecem protegidas pelos stops.',
      });
    } else if (action === 'STOP') {
      await updateAppState({
        aiStatus: 'DISABLED',
        aiStatusReason: null,
      });
    } else if (action === 'START') {
      const runtime = await getMt5Runtime();
      if ((mode === 'DEMO' || mode === 'REAL') && !isMt5Connected(runtime.account.lastHeartbeatAt)) {
        await updateAppState({
          aiStatus: 'CONNECTION_ERROR',
          aiStatusReason: 'Conecte o Expert Advisor no MetaTrader 5 ou selecione o Modo Simulação para testar.',
        });
        res.status(409).json({
          error: 'MetaTrader 5 não conectado. Conecte o EA ou altere para Modo Simulação.',
          snapshot: await buildSnapshot(),
        });
        return;
      }
      if (mode === 'REAL' && !state.realModeConfirmed) {
        res.status(403).json({ error: 'Confirme explicitamente o Modo REAL antes de iniciar a IA em conta real.' });
        return;
      }
      enteredRegions.clear();
      await updateAppState({
        aiStatus: 'ANALYZING',
        aiStatusReason: 'Monitorando ativos autorizados e avaliando confluência.',
      });
    } else {
      res.status(400).json({ error: 'Ação inválida.' });
      return;
    }

    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

app.post('/api/mode', requireOperatorAuth, async (req, res, next) => {
  try {
    const nextMode = String(req.body?.mode || '').toUpperCase() as ExecutionMode;
    const confirmReal = Boolean(req.body?.confirmReal);
    if (!['DEMO', 'BACKTEST', 'SIMULATION', 'REAL'].includes(nextMode)) {
      res.status(400).json({ error: 'Modo de execução inválido.' });
      return;
    }

    if (nextMode === 'REAL' && !confirmReal) {
      res.status(400).json({ error: 'Ativação do modo REAL requer confirmação explícita de risco financeiro.' });
      return;
    }

    if (nextMode === 'SIMULATION') {
      await ensureSimulationMarketSeeded();
    }

    await updateAppState({
      executionMode: nextMode,
      realModeConfirmed: nextMode === 'REAL' ? confirmReal : false,
      aiStatus: 'PAUSED',
      aiStatusReason: `Modo alterado para ${nextMode}. Revise o gerenciamento antes de iniciar a IA.`,
    });

    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

app.put('/api/risk-config', requireOperatorAuth, async (req, res, next) => {
  try {
    const incoming = req.body as Partial<RiskConfig>;
    const current = await getRiskConfig();
    const next: RiskConfig = {
      ...current,
      ...incoming,
      defaultLot: Math.max(0.01, Number(incoming.defaultLot ?? current.defaultLot)),
      dailyStopLossMoney: Math.max(1, Number(incoming.dailyStopLossMoney ?? current.dailyStopLossMoney)),
      dailyTakeProfitMoney: Math.max(1, Number(incoming.dailyTakeProfitMoney ?? current.dailyTakeProfitMoney)),
      maxDailyTrades: Math.max(1, Math.round(Number(incoming.maxDailyTrades ?? current.maxDailyTrades))),
      maxConsecutiveLosses: Math.max(1, Math.round(Number(incoming.maxConsecutiveLosses ?? current.maxConsecutiveLosses))),
      maxRiskPerTradePct: Math.max(0.1, Math.min(25, Number(incoming.maxRiskPerTradePct ?? current.maxRiskPerTradePct))),
      maxSimultaneousPositions: Math.max(
        1,
        Math.round(Number(incoming.maxSimultaneousPositions ?? current.maxSimultaneousPositions))
      ),
      minAiScore: Math.max(0, Math.min(100, Math.round(Number(incoming.minAiScore ?? current.minAiScore)))),
    };

    await saveRiskConfig(next);
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

app.put('/api/strategies/:id', requireOperatorAuth, async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    const strategies = await getStrategies();
    const found = strategies.find((s) => s.id === id);
    if (!found) {
      res.status(404).json({ error: 'Estratégia não encontrada.' });
      return;
    }
    const updated: StrategyConfig = {
      ...found,
      ...req.body,
      id: found.id,
    };
    await saveStrategy(updated);
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

app.post('/api/profiles', requireOperatorAuth, async (req, res, next) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    if (!name || name.length > 40) {
      res.status(400).json({ error: 'Nome de perfil inválido.' });
      return;
    }
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    await saveProfile({
      id,
      name,
      description: description || 'Perfil personalizado de gerenciamento e IA.',
      riskConfig: await getRiskConfig(),
      isSystem: false,
    });
    await updateAppState({ activeProfileName: name });
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

app.post('/api/profiles/:id/apply', requireOperatorAuth, async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    const profile = (await getProfiles()).find((p) => p.id === id);
    if (!profile) {
      res.status(404).json({ error: 'Perfil não encontrado.' });
      return;
    }
    await saveRiskConfig(profile.riskConfig);
    await updateAppState({ activeProfileName: profile.name });
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

app.post('/api/symbols/bulk-ai', requireOperatorAuth, async (req, res, next) => {
  try {
    const aiEnabled = Boolean(req.body?.aiEnabled);
    await bulkUpdateSymbolsAi(aiEnabled);
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/symbols/:symbol', requireOperatorAuth, async (req, res, next) => {
  try {
    const symbol = decodeURIComponent(String(req.params.symbol || ''));
    const patch: Partial<Pick<SymbolInfo, 'isFavorite' | 'aiEnabled' | 'customLot'>> = {};
    if (typeof req.body?.isFavorite === 'boolean') patch.isFavorite = req.body.isFavorite;
    if (typeof req.body?.aiEnabled === 'boolean') patch.aiEnabled = req.body.aiEnabled;
    if (req.body?.customLot === null || typeof req.body?.customLot === 'number') {
      patch.customLot = req.body.customLot === null ? null : Math.max(0.01, Number(req.body.customLot));
    }
    await updateSymbolPreferences(symbol, patch);
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

app.post('/api/positions/:ticket/close', requireOperatorAuth, async (req, res, next) => {
  try {
    const ticket = String(req.params.ticket || '');
    const state = await getAppState();
    const pos = (await getOpenPositions(state.executionMode)).find((p) => p.ticket === ticket);
    if (!pos) {
      res.status(404).json({ error: 'Posição não encontrada.' });
      return;
    }

    if (state.executionMode === 'SIMULATION') {
      simBalance = Number((simBalance + pos.profit).toFixed(2));
      await deleteOpenPosition(ticket);
      await insertClosedTrade({
        id: `sim_manual_${ticket}_${Date.now()}`,
        ticket: pos.ticket,
        symbol: pos.symbol,
        direction: pos.direction,
        lot: pos.lot,
        openPrice: pos.openPrice,
        closePrice: pos.currentPrice,
        sl: pos.sl,
        tp: pos.tp,
        strategy: pos.strategy,
        aiScore: pos.aiScore,
        openTime: pos.openTime,
        closeTime: new Date().toISOString(),
        profit: pos.profit,
        outcome: pos.profit >= 0 ? 'WIN' : 'LOSS',
        mode: 'SIMULATION',
      });
    } else {
      const nowIso = new Date().toISOString();
      await insertPendingMt5Order({
        id: `close_${crypto.randomUUID()}`,
        action_type: 'CLOSE_POSITION',
        symbol: pos.symbol,
        direction: pos.direction,
        lot: pos.lot,
        sl: pos.sl,
        tp: pos.tp,
        ticket: pos.ticket,
        strategy: pos.strategy,
        ai_score: pos.aiScore,
        mode: state.executionMode,
        status: 'PENDING_EA',
        created_at: nowIso,
        updated_at: nowIso,
      });
    }

    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

app.post('/api/orders/manual', requireOperatorAuth, async (req, res, next) => {
  try {
    const symbolName = String(req.body?.symbol || '').trim();
    const direction = String(req.body?.direction || '').toUpperCase();
    const requestedLot = Number(req.body?.lot ?? 0);

    if (!symbolName || (direction !== 'BUY' && direction !== 'SELL')) {
      res.status(400).json({ error: 'Ativo ou direção inválida (use BUY ou SELL).' });
      return;
    }

    const [state, risk, allSymbols] = await Promise.all([
      getAppState(),
      getRiskConfig(),
      getSymbols(),
    ]);
    const sym = allSymbols.find((s) => s.symbol === symbolName);
    if (!sym) {
      res.status(404).json({ error: `Ativo ${symbolName} não encontrado.` });
      return;
    }

    if (state.executionMode === 'REAL' && !state.realModeConfirmed) {
      res.status(403).json({ error: 'Confirme explicitamente o Modo REAL antes de enviar ordens reais.' });
      return;
    }

    const rawLot = requestedLot > 0 ? requestedLot : sym.customLot ?? risk.defaultLot;
    const step = sym.volumeStep > 0 ? sym.volumeStep : 0.01;
    const clamped = Math.min(sym.volumeMax || 100, Math.max(sym.volumeMin || 0.01, rawLot));
    const normalizedLot = Number((Math.round(clamped / step) * step).toFixed(2));

    const pipSize = getPipSize(sym);
    const entryPrice = direction === 'BUY' ? sym.ask || sym.bid : sym.bid || sym.ask;
    const slDist = Math.max(1, risk.defaultSlPips) * pipSize;
    const tpDist = Math.max(1, risk.defaultTpPips) * pipSize;
    const slPrice = Number((direction === 'BUY' ? entryPrice - slDist : entryPrice + slDist).toFixed(sym.digits));
    const tpPrice = Number((direction === 'BUY' ? entryPrice + tpDist : entryPrice - tpDist).toFixed(sym.digits));
    const nowIso = new Date().toISOString();

    if (state.executionMode === 'SIMULATION') {
      const ticket = `SIM-MAN-${Math.floor(100000 + Math.random() * 899999)}`;
      await upsertOpenPosition({
        ticket,
        symbol: sym.symbol,
        direction: direction as 'BUY' | 'SELL',
        lot: normalizedLot,
        openPrice: entryPrice,
        currentPrice: entryPrice,
        sl: slPrice,
        tp: tpPrice,
        profit: 0,
        swap: 0,
        commission: 0,
        strategy: 'Ordem Manual',
        aiScore: sym.aiScore,
        openTime: nowIso,
        mode: 'SIMULATION',
        confirmedByMt5: true,
      });
      await insertAiLog({
        id: `log_${crypto.randomUUID()}`,
        timestamp: nowIso,
        symbol: sym.symbol,
        direction: direction as 'BUY' | 'SELL',
        score: sym.aiScore,
        action: 'EXECUTED',
        reason: `Ordem manual simulada: ${direction} ${normalizedLot} lote em ${entryPrice}.`,
        mode: 'SIMULATION',
        breakdown: [],
      });
    } else {
      const orderId = `man_${crypto.randomUUID()}`;
      await insertPendingMt5Order({
        id: orderId,
        action_type: direction === 'BUY' ? 'OPEN_BUY' : 'OPEN_SELL',
        symbol: sym.symbol,
        direction,
        lot: normalizedLot,
        sl: slPrice,
        tp: tpPrice,
        ticket: null,
        strategy: 'Ordem Manual',
        ai_score: sym.aiScore,
        mode: state.executionMode,
        status: 'PENDING_EA',
        created_at: nowIso,
        updated_at: nowIso,
      });
      await insertAiLog({
        id: `log_${crypto.randomUUID()}`,
        timestamp: nowIso,
        symbol: sym.symbol,
        direction: direction as 'BUY' | 'SELL',
        score: sym.aiScore,
        action: 'QUEUED_MT5',
        reason: `Ordem manual enfileirada para o EA MT5 (${direction} ${normalizedLot} lotes, SL ${slPrice}, TP ${tpPrice}).`,
        mode: state.executionMode,
        breakdown: [],
      });
    }

    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});

app.post('/api/backtest/run', requireOperatorAuth, async (req, res, next) => {
  try {
    const symbolName = typeof req.body?.symbol === 'string' ? req.body.symbol : 'EURUSD';
    const timeframe = (typeof req.body?.timeframe === 'string' ? req.body.timeframe : 'M15') as Timeframe;
    const initialBalance = Math.max(50, Number(req.body?.initialBalance ?? 500));

    await ensureSimulationMarketSeeded();
    const allSymbols = await getSymbols();
    const sym = allSymbols.find((s) => s.symbol === symbolName) || allSymbols[0];
    const seed = SANDBOX_SIM_SEEDS.find((s) => s.symbol === sym.symbol) || SANDBOX_SIM_SEEDS[0];
    const candles =
      candleStore.get(sym.symbol) && candleStore.get(sym.symbol)!.length >= 160
        ? candleStore.get(sym.symbol)!
        : generateHistoricalCandles(seed.basePrice, seed.digits, 260, 900);

    const [strategies, riskConfig] = await Promise.all([getStrategies(), getRiskConfig()]);
    const result = runBacktestSimulation({
      symbolInfo: sym,
      timeframe,
      candles,
      strategies,
      riskConfig,
      initialBalance,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

let lastBridgeAttemptAt: string | null = null;
let lastBridgeStatus: 'NO_REQUEST_YET' | 'CONNECTED' | 'AUTH_ERROR' = 'NO_REQUEST_YET';
let lastBridgeNote = 'Nenhuma requisição do EA MT5 chegou a este servidor ainda.';

app.get('/api/mt5/bridge-config', requireOperatorAuth, async (req, res, next) => {
  try {
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000');
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https');
    const isAiStudioPreviewProxy = host.startsWith('ais-dev-') || host.startsWith('ais-pre-');
    const [bridgeToken, appState, runtime] = await Promise.all([
      getBridgeToken(),
      getAppState(),
      getMt5Runtime(),
    ]);
    res.json({
      bridgeToken,
      serverUrl: `${proto}://${host}`,
      eaDownloadUrl: '/mql5/AI_Trading_MT5_Bridge.mq5',
      connectionStatus: getConnectionStatus(appState.executionMode, runtime.account.lastHeartbeatAt),
      lastHeartbeatAt: runtime.account.lastHeartbeatAt,
      isAiStudioPreviewProxy,
      lastBridgeAttemptAt: runtime.lastBridgeAttemptAt ?? lastBridgeAttemptAt,
      lastBridgeStatus: runtime.bridgeStatus !== 'NO_REQUEST_YET' ? runtime.bridgeStatus : lastBridgeStatus,
      lastBridgeNote: runtime.bridgeStatus !== 'NO_REQUEST_YET' ? runtime.bridgeNote : lastBridgeNote,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/mt5/rotate-token', requireOperatorAuth, async (_req, res, next) => {
  try {
    const token = await rotateBridgeToken();
    res.json({ bridgeToken: token });
  } catch (err) {
    next(err);
  }
});

app.get('/api/mt5/ea-source', requireOperatorAuth, async (req, res, next) => {
  try {
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const serverUrl = `${proto}://${host}`;
    const bridgeToken = await getBridgeToken();

    const filePath = path.resolve(process.cwd(), 'public/mql5/AI_Trading_MT5_Bridge.mq5');
    const raw = fs.readFileSync(filePath, 'utf8');
    const configuredSource = raw
      .replace('https://YOUR_APP_URL', serverUrl)
      .replace('COLE_SEU_TOKEN_AQUI', bridgeToken);

    res.json({
      filename: 'AI_Trading_MT5_Bridge.mq5',
      content: configuredSource,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// METATRADER 5 EXPERT ADVISOR BRIDGE ROUTES (Authenticated via Bridge Token)
// ============================================================================
app.use('/api/mt5', async (req, res, next) => {
  try {
    if (
      req.path === '/bridge-config' ||
      req.path === '/rotate-token' ||
      req.path === '/ea-source'
    ) {
      next();
      return;
    }
    lastBridgeAttemptAt = new Date().toISOString();
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const headerToken = typeof req.headers['x-mt5-token'] === 'string' ? req.headers['x-mt5-token'] : '';
    if (!(await verifyMt5BridgeToken(bearer || headerToken))) {
      lastBridgeStatus = 'AUTH_ERROR';
      lastBridgeNote = `Requisição ${req.method} ${req.path} bloqueada: token de ponte MT5 inválido ou desatualizado.`;
      await saveMt5Runtime({
        bridgeStatus: lastBridgeStatus,
        bridgeNote: lastBridgeNote,
        lastBridgeAttemptAt,
      });
    } else {
      lastBridgeStatus = 'CONNECTED';
      lastBridgeNote = `Pacote autenticado recebido via ${req.method} ${req.path}.`;
    }
    next();
  } catch (err) {
    next(err);
  }
});

app.post('/api/mt5/heartbeat', requireMt5BridgeAuth, async (req, res, next) => {
  try {
    const b = req.body || {};
    const tradeMode = b.tradeMode === 'REAL' ? 'REAL' : 'DEMO';

    liveMt5Account = {
      ...liveMt5Account,
      balance: Number(b.balance ?? 0),
      equity: Number(b.equity ?? 0),
      marginUsed: Number(b.marginUsed ?? 0),
      freeMargin: Number(b.freeMargin ?? 0),
      marginLevel: Number(b.marginLevel ?? 0),
      brokerName: String(b.brokerName || 'Corretora MT5'),
      accountNumber: String(b.accountNumber || '—'),
      currency: String(b.currency || 'USD'),
      leverage: Number(b.leverage ?? 100),
      tradeAllowed: Boolean(b.tradeAllowed),
      mt5TradeMode: tradeMode,
      lastHeartbeatAt: new Date().toISOString(),
    };

    await saveMt5Runtime({
      account: liveMt5Account,
      bridgeStatus: 'CONNECTED',
      bridgeNote: 'Pacote autenticado recebido via POST /heartbeat.',
      lastBridgeAttemptAt: liveMt5Account.lastHeartbeatAt,
    });

    // Sync open positions reported by MT5 (authoritative broker state)
    if (Array.isArray(b.positions)) {
      const appMode = tradeMode === 'REAL' ? 'REAL' : 'DEMO';
      const existingPositions = await getOpenPositions(appMode);
      const existingMap = new Map(existingPositions.map((p) => [p.ticket, p]));
      const currentDbTickets = new Set(existingPositions.map((p) => p.ticket));
      const liveTickets = new Set<string>();

      for (const p of b.positions) {
        const ticket = String(p.ticket || '');
        if (!ticket) continue;
        liveTickets.add(ticket);
        const existing = existingMap.get(ticket);
        await upsertOpenPosition({
          ticket,
          symbol: String(p.symbol || ''),
          direction: p.direction === 'SELL' ? 'SELL' : 'BUY',
          lot: Number(p.lot ?? 0.01),
          openPrice: Number(p.openPrice ?? 0),
          currentPrice: Number(p.currentPrice ?? 0),
          sl: Number(p.sl ?? 0),
          tp: Number(p.tp ?? 0),
          profit: Number(p.profit ?? 0),
          swap: Number(p.swap ?? 0),
          commission: Number(p.commission ?? 0),
          strategy: existing?.strategy || 'MetaTrader 5',
          aiScore: existing?.aiScore || 0,
          openTime: String(p.openTime || new Date().toISOString()),
          mode: appMode,
          confirmedByMt5: true,
        });
      }

      // Move positions that were closed on MT5 (e.g. SL/TP hit on broker) to trade_history
      for (const oldTicket of currentDbTickets) {
        if (!liveTickets.has(oldTicket)) {
          const closedPos = existingMap.get(oldTicket);
          if (closedPos) {
            await deleteOpenPosition(oldTicket);
            await insertClosedTrade({
              id: `mt5_closed_${oldTicket}_${Date.now()}`,
              ticket: oldTicket,
              symbol: closedPos.symbol,
              direction: closedPos.direction,
              lot: closedPos.lot,
              openPrice: closedPos.openPrice,
              closePrice: closedPos.currentPrice,
              sl: closedPos.sl,
              tp: closedPos.tp,
              strategy: closedPos.strategy,
              aiScore: closedPos.aiScore,
              openTime: closedPos.openTime,
              closeTime: new Date().toISOString(),
              profit: closedPos.profit,
              outcome: closedPos.profit >= 0 ? 'WIN' : 'LOSS',
              mode: appMode,
            });
          }
        }
      }
    }

    await broadcastSnapshot();
    res.json({ ok: true, serverTime: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

app.post('/api/mt5/symbols', requireMt5BridgeAuth, async (req, res, next) => {
  try {
    const list = Array.isArray(req.body?.symbols) ? req.body.symbols : [];
    const nowIso = new Date().toISOString();
    const existingMap = new Map((await getSymbols()).map((s) => [s.symbol, s]));
    const syncedSymbols: SymbolInfo[] = [];
    const candleUpdates: { symbol: string; candles: Candle[] }[] = [];

    for (const item of list) {
      const symName = String(item.symbol || '').trim();
      if (!symName) continue;
      const prev = existingMap.get(symName);
      const candles: Candle[] = Array.isArray(item.candles)
        ? item.candles.map((c: Record<string, unknown>) => ({
            time: Number(c.time ?? 0),
            open: Number(c.open ?? 0),
            high: Number(c.high ?? 0),
            low: Number(c.low ?? 0),
            close: Number(c.close ?? 0),
            tickVolume: Number(c.tickVolume ?? 0),
            realVolume: Number(c.realVolume ?? 0),
          }))
        : [];

      if (candles.length > 0) {
        candleStore.set(symName, candles);
        candleUpdates.push({ symbol: symName, candles });
      }

      const { volumes, source } = candles.length > 0 ? getVolumeArray(candles) : { volumes: [0], source: 'TICK_VOLUME' as const };
      const bid = Number(item.bid ?? 0);
      const ask = Number(item.ask ?? 0);
      const digits = Number(item.digits ?? 5);
      const point = Math.pow(10, -digits);
      const spread = point > 0 ? Math.round((ask - bid) / point) : 0;

      let changePct = prev?.changePct ?? 0;
      if (candles.length >= 2) {
        const ref = candles[0].open;
        const last = candles[candles.length - 1].close;
        changePct = ref > 0 ? Number((((last - ref) / ref) * 100).toFixed(3)) : 0;
      }

      syncedSymbols.push({
        symbol: symName,
        baseSymbol: symName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6),
        category: categorizeSymbol(symName, String(item.path || '')),
        description: String(item.description || symName),
        bid,
        ask,
        spread,
        digits,
        volumeMin: Number(item.volumeMin ?? 0.01),
        volumeMax: Number(item.volumeMax ?? 100),
        volumeStep: Number(item.volumeStep ?? 0.01),
        tickSize: Number(item.tickSize ?? point),
        tickValue: Number(item.tickValue ?? 1),
        changePct,
        trend: prev?.trend ?? 'NEUTRAL',
        volume: volumes[volumes.length - 1] ?? 0,
        volumeSource: source,
        volatility: prev?.volatility ?? 0,
        signal: prev?.signal ?? 'NONE',
        aiScore: prev?.aiScore ?? 0,
        analysisStatus: prev?.analysisStatus ?? 'Sincronizado via MT5',
        isFavorite: prev?.isFavorite ?? false,
        aiEnabled: prev?.aiEnabled ?? false,
        customLot: prev?.customLot ?? null,
        updatedAt: nowIso,
      });
    }

    await Promise.all([
      upsertSymbolsBatch(syncedSymbols),
      upsertSymbolCandlesBatch(candleUpdates),
    ]);

    // Trigger AI evaluation immediately on fresh market data (essential for serverless)
    await runAiCycle();
    res.json({ ok: true, syncedCount: list.length });
  } catch (err) {
    next(err);
  }
});

app.get('/api/mt5/orders', requireMt5BridgeAuth, async (_req, res, next) => {
  try {
    const [state, rows] = await Promise.all([getAppState(), getPendingMt5Orders(10)]);
    // Safety check: Never dispense REAL orders if realModeConfirmed is false
    const safeRows = rows.filter((r) => {
      if (r.mode === 'REAL' && !state.realModeConfirmed) return false;
      return true;
    });

    res.json({ orders: safeRows });
  } catch (err) {
    next(err);
  }
});

app.post('/api/mt5/confirmations', requireMt5BridgeAuth, async (req, res, next) => {
  try {
    const { orderId, success, ticket, executionPrice, retcode, message } = req.body || {};
    const row = await getPendingMt5OrderById(String(orderId || ''));
    if (!row) {
      res.status(404).json({ error: 'Ordem não encontrada.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const nextStatus = success ? 'CONFIRMED' : 'REJECTED';
    await updatePendingMt5OrderStatus(row.id, nextStatus, Number(retcode ?? 0), String(message || ''));

    if (success && (row.action_type === 'OPEN_BUY' || row.action_type === 'OPEN_SELL')) {
      const newTicket = String(ticket || `MT5-${Date.now()}`);
      await upsertOpenPosition({
        ticket: newTicket,
        symbol: String(row.symbol),
        direction: row.action_type === 'OPEN_BUY' ? 'BUY' : 'SELL',
        lot: Number(row.lot ?? 0.01),
        openPrice: Number(executionPrice ?? 0),
        currentPrice: Number(executionPrice ?? 0),
        sl: Number(row.sl ?? 0),
        tp: Number(row.tp ?? 0),
        profit: 0,
        swap: 0,
        commission: 0,
        strategy: String(row.strategy || 'Confluência IA'),
        aiScore: Number(row.ai_score ?? 0),
        openTime: nowIso,
        mode: String(row.mode) as ExecutionMode,
        confirmedByMt5: true,
      });
      await insertAiLog({
        id: `log_${crypto.randomUUID()}`,
        timestamp: nowIso,
        symbol: String(row.symbol),
        direction: row.action_type === 'OPEN_BUY' ? 'BUY' : 'SELL',
        score: Number(row.ai_score ?? 0),
        action: 'EXECUTED',
        reason: `Ordem confirmada pelo MT5 (Ticket #${newTicket}, Preço ${executionPrice}, Retcode ${retcode}).`,
        mode: String(row.mode) as ExecutionMode,
        breakdown: [],
      });
    } else if (!success) {
      await insertAiLog({
        id: `log_${crypto.randomUUID()}`,
        timestamp: nowIso,
        symbol: String(row.symbol),
        direction: (row.direction as 'BUY' | 'SELL') || 'NONE',
        score: Number(row.ai_score ?? 0),
        action: 'ORDER_FAILED',
        reason: `MT5 rejeitou ordem (${retcode}): ${message || 'Erro desconhecido'}.`,
        mode: String(row.mode) as ExecutionMode,
        breakdown: [],
      });
    }

    await broadcastSnapshot();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Express error handler for async routes
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Erro na requisição API:', err);
  res.status(500).json({ error: err instanceof Error ? err.message : 'Erro interno do servidor.' });
});
