import type {
  AccountMetrics,
  AIStatus,
  ConfluenceAnalysis,
  ExecutionMode,
  OpenPosition,
  RiskConfig,
  SymbolInfo,
} from '../src/types/trading.ts';

export interface RiskEvaluationResult {
  allowed: boolean;
  reason: string;
  normalizedLot: number;
  slPrice: number;
  tpPrice: number;
  triggeredDailyLimit: boolean;
  nextAiStatus?: AIStatus;
}

export function isWithinTradingHours(risk: RiskConfig, now = new Date()): boolean {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: risk.timezone || 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const hhmm = formatter.format(now);
    const start = risk.tradingStartHour || '00:00';
    const end = risk.tradingEndHour || '23:59';
    if (start <= end) {
      return hhmm >= start && hhmm <= end;
    }
    // Overnight window (e.g. 22:00 - 06:00)
    return hhmm >= start || hhmm <= end;
  } catch {
    return true;
  }
}

export function normalizeBrokerLot(rawLot: number, sym: SymbolInfo): number {
  const min = sym.volumeMin > 0 ? sym.volumeMin : 0.01;
  const max = sym.volumeMax > 0 ? sym.volumeMax : 100;
  const step = sym.volumeStep > 0 ? sym.volumeStep : 0.01;
  const clamped = Math.max(min, Math.min(max, rawLot));
  const steps = Math.round((clamped - min) / step);
  const rounded = min + steps * step;
  return Number(Math.max(min, Math.min(max, rounded)).toFixed(4));
}

export function getPipSize(sym: SymbolInfo): number {
  if (sym.category === 'CRYPTO') {
    return sym.digits <= 2 ? 1.0 : Math.pow(10, -(sym.digits - 1));
  }
  if (sym.category === 'METALS') {
    return 0.1;
  }
  if (sym.digits === 3 || sym.digits === 5) {
    return Math.pow(10, -(sym.digits - 1));
  }
  return sym.tickSize > 0 ? sym.tickSize * 10 : 0.0001;
}

export function evaluateRiskGate(params: {
  mode: ExecutionMode;
  realModeConfirmed: boolean;
  connectionOk: boolean;
  aiStatus: AIStatus;
  account: AccountMetrics;
  risk: RiskConfig;
  symbol: SymbolInfo;
  confluence: ConfluenceAnalysis;
  openPositions: OpenPosition[];
  alreadyEnteredRegions: Set<string>;
}): RiskEvaluationResult {
  const {
    mode,
    realModeConfirmed,
    connectionOk,
    aiStatus,
    account,
    risk,
    symbol,
    confluence,
    openPositions,
    alreadyEnteredRegions,
  } = params;

  const baseLot = symbol.customLot ?? risk.defaultLot;
  const normalizedLot = normalizeBrokerLot(baseLot, symbol);
  const pipSize = getPipSize(symbol);
  const entryPrice = confluence.direction === 'BUY' ? symbol.ask : symbol.bid;
  const slDist = risk.defaultSlPips * pipSize;
  const tpDist = risk.defaultTpPips * pipSize;
  const slPrice =
    confluence.direction === 'BUY'
      ? Number((entryPrice - slDist).toFixed(symbol.digits))
      : Number((entryPrice + slDist).toFixed(symbol.digits));
  const tpPrice =
    confluence.direction === 'BUY'
      ? Number((entryPrice + tpDist).toFixed(symbol.digits))
      : Number((entryPrice - tpDist).toFixed(symbol.digits));

  // 1. Check AI Active State
  if (aiStatus === 'PAUSED' || aiStatus === 'DISABLED') {
    return {
      allowed: false,
      reason: aiStatus === 'PAUSED' ? 'IA em pausa pelo operador.' : 'IA desativada.',
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
    };
  }

  // 2. Connection & Real Mode Safety Gate
  if ((mode === 'DEMO' || mode === 'REAL') && !connectionOk) {
    return {
      allowed: false,
      reason: 'Desconectado do MetaTrader 5. Entradas bloqueadas por segurança.',
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
      nextAiStatus: 'CONNECTION_ERROR',
    };
  }

  if (mode === 'REAL' && !realModeConfirmed) {
    return {
      allowed: false,
      reason: 'Modo REAL exige confirmação explícita do operador antes de enviar ordens.',
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
    };
  }

  if ((mode === 'DEMO' || mode === 'REAL') && !account.tradeAllowed) {
    return {
      allowed: false,
      reason: 'AlgoTrading / Execução automática desabilitada no terminal MT5.',
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
    };
  }

  // 3. Daily Stop Loss
  if (risk.dailyStopLossMoney > 0 && account.dailyPnL <= -Math.abs(risk.dailyStopLossMoney)) {
    return {
      allowed: false,
      reason: `Stop Loss diário atingido (${account.dailyPnL.toFixed(2)} / -${risk.dailyStopLossMoney.toFixed(2)} ${account.currency}).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: true,
      nextAiStatus: risk.autoStopOnLimit ? 'DAILY_LIMIT_REACHED' : undefined,
    };
  }

  // 4. Daily Take Profit Target
  if (risk.dailyTakeProfitMoney > 0 && account.dailyPnL >= risk.dailyTakeProfitMoney) {
    return {
      allowed: false,
      reason: `Meta diária de lucro atingida (+${account.dailyPnL.toFixed(2)} / +${risk.dailyTakeProfitMoney.toFixed(2)} ${account.currency}).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: true,
      nextAiStatus: risk.autoStopOnLimit ? 'DAILY_LIMIT_REACHED' : undefined,
    };
  }

  // 5. Max Daily Trades
  if (risk.maxDailyTrades > 0 && account.dailyTradeCount >= risk.maxDailyTrades) {
    return {
      allowed: false,
      reason: `Limite máximo de ${risk.maxDailyTrades} operações diárias atingido.`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: true,
      nextAiStatus: risk.autoStopOnLimit ? 'DAILY_LIMIT_REACHED' : undefined,
    };
  }

  // 6. Max Consecutive Losses
  if (risk.maxConsecutiveLosses > 0 && account.consecutiveLosses >= risk.maxConsecutiveLosses) {
    return {
      allowed: false,
      reason: `Limite de ${risk.maxConsecutiveLosses} perdas consecutivas atingido.`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: true,
      nextAiStatus: risk.autoStopOnLimit ? 'DAILY_LIMIT_REACHED' : undefined,
    };
  }

  // 7. Max Simultaneous Positions
  if (openPositions.length >= risk.maxSimultaneousPositions) {
    return {
      allowed: false,
      reason: `Limite de ${risk.maxSimultaneousPositions} posições simultâneas atingido.`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
    };
  }

  // 8. Duplicate position on same symbol / region guard
  if (openPositions.some((p) => p.symbol === symbol.symbol)) {
    return {
      allowed: false,
      reason: `Já existe posição aberta em ${symbol.symbol}. Entrada duplicada evitada.`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
    };
  }

  if (alreadyEnteredRegions.has(confluence.regionKey)) {
    return {
      allowed: false,
      reason: `Região de preço ${confluence.regionKey} já operada recentemente (anti-duplicidade).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
    };
  }

  // 9. Trading Schedule
  if (!isWithinTradingHours(risk)) {
    return {
      allowed: false,
      reason: `Fora do horário autorizado (${risk.tradingStartHour} – ${risk.tradingEndHour} ${risk.timezone}).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
    };
  }

  // 10. Confluence Score
  if (confluence.direction === 'NONE' || confluence.score < risk.minAiScore) {
    return {
      allowed: false,
      reason: `Pontuação insuficiente (${confluence.score}/100 < mínimo ${risk.minAiScore}/100).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
    };
  }

  // 11. Margin & Max Risk Per Operation Check
  const estimatedMarginRequired = (normalizedLot * 100000 * entryPrice) / Math.max(account.leverage || 100, 1);
  if (symbol.category === 'FOREX' && account.freeMargin < estimatedMarginRequired * 0.1) {
    return {
      allowed: false,
      reason: `Margem livre insuficiente (${account.freeMargin.toFixed(2)} ${account.currency}).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
    };
  }

  const estimatedRiskMoney =
    risk.defaultSlPips * (symbol.tickValue > 0 ? symbol.tickValue * 10 : 10) * normalizedLot;
  const maxAllowedRiskMoney = account.balance * (risk.maxRiskPerTradePct / 100);
  if (account.balance > 0 && estimatedRiskMoney > maxAllowedRiskMoney * 1.5) {
    return {
      allowed: false,
      reason: `Risco estimado ($${estimatedRiskMoney.toFixed(2)}) excede o máximo permitido por operação (${risk.maxRiskPerTradePct}% = $${maxAllowedRiskMoney.toFixed(2)}).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
    };
  }

  if (symbol.bid <= 0 || symbol.ask <= 0) {
    return {
      allowed: false,
      reason: `Cotação inválida recebida para ${symbol.symbol}.`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
    };
  }

  return {
    allowed: true,
    reason: `Aprovado: Confluência ${confluence.score}/100 e todos os critérios de risco validados.`,
    normalizedLot,
    slPrice,
    tpPrice,
    triggeredDailyLimit: false,
  };
}
