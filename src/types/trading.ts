export type ExecutionMode = 'DEMO' | 'BACKTEST' | 'SIMULATION' | 'REAL';

export type AIStatus =
  | 'DISABLED'
  | 'ANALYZING'
  | 'TRADING'
  | 'PAUSED'
  | 'DAILY_LIMIT_REACHED'
  | 'CONNECTION_ERROR';

export type MT5ConnectionStatus = 'DISCONNECTED' | 'CONNECTED_EA' | 'SIMULATION_ACTIVE';

export type SymbolCategory = 'FOREX' | 'CRYPTO' | 'METALS' | 'INDICES' | 'OTHER';

export type Timeframe = 'M1' | 'M5' | 'M15' | 'M30' | 'H1' | 'H4' | 'D1';

export type StrategyId =
  | 'FIMATHE'
  | 'VOLUME_ORDER_FLOW'
  | 'PRICE_ACTION'
  | 'SMC'
  | 'TECHNICAL_INDICATORS';

export type TradeDirection = 'BUY' | 'SELL';

export type VolumeSource = 'REAL_VOLUME' | 'TICK_VOLUME';

export interface AccountMetrics {
  balance: number;
  equity: number;
  freeMargin: number;
  marginUsed: number;
  marginLevel: number;
  dailyPnL: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  cumulativePnL: number;
  consecutiveLosses: number;
  dailyTradeCount: number;
  brokerName: string;
  accountNumber: string;
  currency: string;
  leverage: number;
  tradeAllowed: boolean;
  mt5TradeMode: 'DEMO' | 'REAL' | 'UNKNOWN';
  lastHeartbeatAt: string | null;
}

export interface SymbolInfo {
  symbol: string;
  baseSymbol: string;
  category: SymbolCategory;
  description: string;
  bid: number;
  ask: number;
  spread: number;
  digits: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  tickSize: number;
  tickValue: number;
  changePct: number;
  trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  volume: number;
  volumeSource: VolumeSource;
  volatility: number;
  signal: TradeDirection | 'NONE';
  aiScore: number;
  analysisStatus: string;
  isFavorite: boolean;
  aiEnabled: boolean;
  customLot: number | null;
  updatedAt: string;
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  tickVolume: number;
  realVolume: number;
}

export interface StrategyConfig {
  id: StrategyId;
  name: string;
  description: string;
  enabled: boolean;
  timeframe: Timeframe;
  confirmationTimeframe: Timeframe;
  weight: number;
  slPips: number;
  tpPips: number;
  volatilityFilterMin: number;
  volumeFilterMultiplier: number;
  requireTrendConfirmation: boolean;
  params: Record<string, number | boolean | string>;
}

export interface RiskConfig {
  defaultLot: number;
  dailyStopLossMoney: number;
  dailyTakeProfitMoney: number;
  maxDailyTrades: number;
  maxConsecutiveLosses: number;
  maxRiskPerTradePct: number;
  maxSimultaneousPositions: number;
  tradingStartHour: string;
  tradingEndHour: string;
  timezone: string;
  autoStopOnLimit: boolean;
  minAiScore: number;
  primaryTimeframe: Timeframe;
  confirmationTimeframe: Timeframe;
  defaultSlPips: number;
  defaultTpPips: number;
  trailingStopPips: number;
  breakEvenPips: number;
}

export interface ConfigProfile {
  id: string;
  name: string;
  description: string;
  riskConfig: RiskConfig;
  isSystem: boolean;
  updatedAt: string;
}

export interface OpenPosition {
  ticket: string;
  symbol: string;
  direction: TradeDirection;
  lot: number;
  openPrice: number;
  currentPrice: number;
  sl: number;
  tp: number;
  profit: number;
  swap: number;
  commission: number;
  strategy: string;
  aiScore: number;
  openTime: string;
  mode: ExecutionMode;
  confirmedByMt5: boolean;
}

export interface ClosedTrade {
  id: string;
  ticket: string;
  symbol: string;
  direction: TradeDirection;
  lot: number;
  openPrice: number;
  closePrice: number;
  sl: number;
  tp: number;
  strategy: string;
  aiScore: number;
  openTime: string;
  closeTime: string;
  profit: number;
  outcome: 'WIN' | 'LOSS';
  mode: ExecutionMode;
}

export interface StrategyCheckResult {
  strategyId: StrategyId;
  strategyName: string;
  enabled: boolean;
  status: 'CONFIRMED' | 'NEUTRAL' | 'AGAINST' | 'DISABLED';
  direction: TradeDirection | 'NONE';
  scoreContribution: number;
  details: string;
  indicators?: Record<string, string | number>;
}

export interface ConfluenceAnalysis {
  symbol: string;
  timeframe: Timeframe;
  direction: TradeDirection | 'NONE';
  score: number;
  trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  volatilityState: string;
  volumeSource: VolumeSource;
  liquidityNote: string;
  checks: StrategyCheckResult[];
  timestamp: string;
  regionKey: string;
  meetsMinimumScore: boolean;
}

export interface AIDecisionLog {
  id: string;
  timestamp: string;
  symbol: string;
  direction: TradeDirection | 'NONE';
  score: number;
  action:
    | 'EXECUTED'
    | 'QUEUED_MT5'
    | 'BLOCKED_RISK'
    | 'BLOCKED_SCORE'
    | 'BLOCKED_DUPLICATE'
    | 'BLOCKED_DISCONNECTED'
    | 'ORDER_FAILED'
    | 'MONITORED';
  reason: string;
  mode: ExecutionMode;
  breakdown: StrategyCheckResult[];
}

export interface BacktestResult {
  symbol: string;
  timeframe: Timeframe;
  totalBars: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  netProfit: number;
  maxDrawdown: number;
  profitFactor: number;
  equityCurve: { index: number; time: string; equity: number }[];
  trades: ClosedTrade[];
  blockedByRiskCount: number;
}

export interface TerminalSnapshot {
  aiStatus: AIStatus;
  aiStatusReason: string | null;
  executionMode: ExecutionMode;
  realModeConfirmed: boolean;
  connectionStatus: MT5ConnectionStatus;
  activeProfileName: string;
  account: AccountMetrics;
  riskConfig: RiskConfig;
  strategies: StrategyConfig[];
  profiles: ConfigProfile[];
  symbols: SymbolInfo[];
  openPositions: OpenPosition[];
  tradeHistory: ClosedTrade[];
  aiLogs: AIDecisionLog[];
  latestConfluences: Record<string, ConfluenceAnalysis>;
  serverTime: string;
}
