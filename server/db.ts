import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AIDecisionLog,
  AIStatus,
  ClosedTrade,
  ConfigProfile,
  ExecutionMode,
  OpenPosition,
  RiskConfig,
  StrategyConfig,
  SymbolCategory,
  SymbolInfo,
} from '../src/types/trading.ts';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'trading_mt5.db');
export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      admin_hash TEXT,
      admin_salt TEXT,
      mt5_bridge_token TEXT NOT NULL,
      claimed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS app_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      ai_status TEXT NOT NULL DEFAULT 'DISABLED',
      ai_status_reason TEXT,
      execution_mode TEXT NOT NULL DEFAULT 'DEMO',
      real_mode_confirmed INTEGER NOT NULL DEFAULT 0,
      active_profile_name TEXT NOT NULL DEFAULT 'Moderado',
      daily_lock_date TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS risk_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS strategies (
      id TEXT PRIMARY KEY,
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      config_json TEXT NOT NULL,
      is_system INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS symbols (
      symbol TEXT PRIMARY KEY,
      base_symbol TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      bid REAL NOT NULL DEFAULT 0,
      ask REAL NOT NULL DEFAULT 0,
      spread REAL NOT NULL DEFAULT 0,
      digits INTEGER NOT NULL DEFAULT 5,
      volume_min REAL NOT NULL DEFAULT 0.01,
      volume_max REAL NOT NULL DEFAULT 100.0,
      volume_step REAL NOT NULL DEFAULT 0.01,
      tick_size REAL NOT NULL DEFAULT 0.00001,
      tick_value REAL NOT NULL DEFAULT 1.0,
      change_pct REAL NOT NULL DEFAULT 0,
      trend TEXT NOT NULL DEFAULT 'NEUTRAL',
      volume REAL NOT NULL DEFAULT 0,
      volume_source TEXT NOT NULL DEFAULT 'TICK_VOLUME',
      volatility REAL NOT NULL DEFAULT 0,
      signal TEXT NOT NULL DEFAULT 'NONE',
      ai_score REAL NOT NULL DEFAULT 0,
      analysis_status TEXT NOT NULL DEFAULT 'Aguardando dados',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      ai_enabled INTEGER NOT NULL DEFAULT 0,
      custom_lot REAL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS open_positions (
      ticket TEXT PRIMARY KEY,
      symbol TEXT NOT NULL,
      direction TEXT NOT NULL,
      lot REAL NOT NULL,
      open_price REAL NOT NULL,
      current_price REAL NOT NULL,
      sl REAL NOT NULL,
      tp REAL NOT NULL,
      profit REAL NOT NULL,
      swap REAL NOT NULL DEFAULT 0,
      commission REAL NOT NULL DEFAULT 0,
      strategy TEXT NOT NULL,
      ai_score REAL NOT NULL DEFAULT 0,
      open_time TEXT NOT NULL,
      mode TEXT NOT NULL,
      confirmed_by_mt5 INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS trade_history (
      id TEXT PRIMARY KEY,
      ticket TEXT NOT NULL,
      symbol TEXT NOT NULL,
      direction TEXT NOT NULL,
      lot REAL NOT NULL,
      open_price REAL NOT NULL,
      close_price REAL NOT NULL,
      sl REAL NOT NULL,
      tp REAL NOT NULL,
      strategy TEXT NOT NULL,
      ai_score REAL NOT NULL,
      open_time TEXT NOT NULL,
      close_time TEXT NOT NULL,
      profit REAL NOT NULL,
      outcome TEXT NOT NULL,
      mode TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_decision_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      symbol TEXT NOT NULL,
      direction TEXT NOT NULL,
      score REAL NOT NULL,
      action TEXT NOT NULL,
      reason TEXT NOT NULL,
      mode TEXT NOT NULL,
      breakdown_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_mt5_orders (
      id TEXT PRIMARY KEY,
      action_type TEXT NOT NULL,
      symbol TEXT NOT NULL,
      direction TEXT,
      lot REAL,
      sl REAL,
      tp REAL,
      ticket TEXT,
      strategy TEXT,
      ai_score REAL,
      mode TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING_EA',
      mt5_retcode INTEGER,
      mt5_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const now = new Date().toISOString();

  // Initialize auth_config with generated MT5 Bridge Token if empty
  const authRow = db.prepare('SELECT id FROM auth_config WHERE id = 1').get();
  if (!authRow) {
    const initialBridgeToken = `mt5_${crypto.randomBytes(24).toString('hex')}`;
    db.prepare(
      'INSERT INTO auth_config (id, admin_hash, admin_salt, mt5_bridge_token, claimed_at) VALUES (1, NULL, NULL, ?, NULL)'
    ).run(initialBridgeToken);
  }

  // Initialize app_state
  const stateRow = db.prepare('SELECT id FROM app_state WHERE id = 1').get();
  if (!stateRow) {
    db.prepare(
      `INSERT INTO app_state (id, ai_status, ai_status_reason, execution_mode, real_mode_confirmed, active_profile_name, daily_lock_date, updated_at)
       VALUES (1, 'DISABLED', NULL, 'DEMO', 0, 'Moderado', NULL, ?)`
    ).run(now);
  }

  // Default RiskConfig
  const defaultRisk: RiskConfig = {
    defaultLot: 0.01,
    dailyStopLossMoney: 25,
    dailyTakeProfitMoney: 50,
    maxDailyTrades: 10,
    maxConsecutiveLosses: 3,
    maxRiskPerTradePct: 2.0,
    maxSimultaneousPositions: 3,
    tradingStartHour: '08:00',
    tradingEndHour: '18:00',
    timezone: 'America/Sao_Paulo',
    autoStopOnLimit: true,
    minAiScore: 80,
    primaryTimeframe: 'M15',
    confirmationTimeframe: 'H1',
    defaultSlPips: 20,
    defaultTpPips: 40,
    trailingStopPips: 15,
    breakEvenPips: 12,
  };

  const riskRow = db.prepare('SELECT id FROM risk_config WHERE id = 1').get();
  if (!riskRow) {
    db.prepare('INSERT INTO risk_config (id, config_json, updated_at) VALUES (1, ?, ?)').run(
      JSON.stringify(defaultRisk),
      now
    );
  }

  // Seed 5 institutional strategies if empty
  const strategyCount = (db.prepare('SELECT COUNT(*) as c FROM strategies').get() as { c: number }).c;
  if (strategyCount === 0) {
    const defaultStrategies: StrategyConfig[] = [
      {
        id: 'FIMATHE',
        name: 'Fimathe',
        description:
          'Identifica canais de consolidação (máxima/mínima do range), rompimento estrutural, reteste de zona rompida, continuidade e filtro de falsas rupturas.',
        enabled: true,
        timeframe: 'M15',
        confirmationTimeframe: 'H1',
        weight: 25,
        slPips: 20,
        tpPips: 40,
        volatilityFilterMin: 0.0004,
        volumeFilterMultiplier: 1.1,
        requireTrendConfirmation: true,
        params: {
          rangeLookbackBars: 24,
          breakoutBufferPips: 2,
          maxFakeoutWickRatio: 0.55,
          requireRetest: true,
        },
      },
      {
        id: 'VOLUME_ORDER_FLOW',
        name: 'Volume e Order Flow',
        description:
          'Analisa volume relativo, picos anormais institucionais, pressão compradora/vendedora, absorção, exaustão e confirmação em suportes e resistências.',
        enabled: true,
        timeframe: 'M15',
        confirmationTimeframe: 'M5',
        weight: 20,
        slPips: 18,
        tpPips: 36,
        volatilityFilterMin: 0.0003,
        volumeFilterMultiplier: 1.4,
        requireTrendConfirmation: false,
        params: {
          volumeMaPeriod: 20,
          abnormalSpikeMultiplier: 1.8,
          absorptionWickRatio: 0.6,
          minDeltaImbalancePct: 58,
        },
      },
      {
        id: 'PRICE_ACTION',
        name: 'Price Action',
        description:
          'Detecta engolfo de alta/baixa, Pin Bar, Doji em extremos, rompimento com reteste, suportes/resistências e estrutura de topos e fundos.',
        enabled: true,
        timeframe: 'M15',
        confirmationTimeframe: 'H1',
        weight: 20,
        slPips: 20,
        tpPips: 40,
        volatilityFilterMin: 0.0003,
        volumeFilterMultiplier: 1.0,
        requireTrendConfirmation: true,
        params: {
          swingLookback: 10,
          pinBarWickMultiplier: 2.0,
          dojiMaxBodyRatio: 0.15,
          srTolerancePips: 5,
        },
      },
      {
        id: 'SMC',
        name: 'Smart Money Concepts (SMC)',
        description:
          'Mapeia Order Blocks, Fair Value Gaps (FVG), Liquidity Sweep, Break of Structure (BOS), Change of Character (CHOCH) e zonas de oferta e demanda.',
        enabled: true,
        timeframe: 'M15',
        confirmationTimeframe: 'H1',
        weight: 20,
        slPips: 22,
        tpPips: 45,
        volatilityFilterMin: 0.0004,
        volumeFilterMultiplier: 1.15,
        requireTrendConfirmation: true,
        params: {
          swingWindow: 8,
          fvgMinGapRatio: 0.15,
          orderBlockLookback: 30,
          detectLiquiditySweep: true,
        },
      },
      {
        id: 'TECHNICAL_INDICATORS',
        name: 'Indicadores Técnicos',
        description:
          'Combina RSI, MACD, EMA (9/21/50), SMA (20/50), VWAP, ATR, Bandas de Bollinger e ADX para validação quantitativa de tendência e momentum.',
        enabled: true,
        timeframe: 'M15',
        confirmationTimeframe: 'H1',
        weight: 15,
        slPips: 20,
        tpPips: 40,
        volatilityFilterMin: 0.0003,
        volumeFilterMultiplier: 1.0,
        requireTrendConfirmation: true,
        params: {
          rsiPeriod: 14,
          rsiOversold: 32,
          rsiOverbought: 68,
          emaFast: 9,
          emaSlow: 21,
          adxMinTrend: 20,
          bbPeriod: 20,
          bbStdDev: 2,
        },
      },
    ];

    const insertStrat = db.prepare(
      'INSERT INTO strategies (id, config_json, updated_at) VALUES (?, ?, ?)'
    );
    for (const s of defaultStrategies) {
      insertStrat.run(s.id, JSON.stringify(s), now);
    }
  }

  // Seed default profiles (Conservador, Moderado, Agressivo)
  const profileCount = (db.prepare('SELECT COUNT(*) as c FROM profiles').get() as { c: number }).c;
  if (profileCount === 0) {
    const profiles: ConfigProfile[] = [
      {
        id: 'conservador',
        name: 'Conservador',
        description: 'Exige confluência elevada (85+), risco diário reduzido e menor exposição simultânea.',
        isSystem: true,
        updatedAt: now,
        riskConfig: {
          ...defaultRisk,
          defaultLot: 0.01,
          dailyStopLossMoney: 15,
          dailyTakeProfitMoney: 30,
          maxDailyTrades: 5,
          maxConsecutiveLosses: 2,
          maxRiskPerTradePct: 1.0,
          maxSimultaneousPositions: 2,
          minAiScore: 85,
          primaryTimeframe: 'H1',
          confirmationTimeframe: 'H4',
          trailingStopPips: 12,
          breakEvenPips: 10,
        },
      },
      {
        id: 'moderado',
        name: 'Moderado',
        description: 'Equilíbrio entre frequência de sinais e proteção de capital com pontuação mínima 80/100.',
        isSystem: true,
        updatedAt: now,
        riskConfig: defaultRisk,
      },
      {
        id: 'agressivo',
        name: 'Agressivo',
        description: 'Maior exposição e cadência operacional em M5/M15 com metas ampliadas e trailing dinâmico.',
        isSystem: true,
        updatedAt: now,
        riskConfig: {
          ...defaultRisk,
          defaultLot: 0.03,
          dailyStopLossMoney: 60,
          dailyTakeProfitMoney: 140,
          maxDailyTrades: 18,
          maxConsecutiveLosses: 4,
          maxRiskPerTradePct: 3.0,
          maxSimultaneousPositions: 5,
          minAiScore: 72,
          primaryTimeframe: 'M5',
          confirmationTimeframe: 'M15',
          defaultSlPips: 15,
          defaultTpPips: 35,
          trailingStopPips: 10,
          breakEvenPips: 8,
        },
      },
    ];
    const insertProfile = db.prepare(
      'INSERT INTO profiles (id, name, description, config_json, is_system, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const p of profiles) {
      insertProfile.run(p.id, p.name, p.description, JSON.stringify(p.riskConfig), p.isSystem ? 1 : 0, now);
    }
  }
}

export function categorizeSymbol(rawSymbol: string, brokerPath = ''): SymbolCategory {
  const s = rawSymbol.toUpperCase();
  const p = brokerPath.toUpperCase();
  if (p.includes('CRYPTO') || /(BTC|ETH|LTC|XRP|SOL|ADA|BNB|DOGE|AVAX|DOT)/.test(s)) {
    return 'CRYPTO';
  }
  if (p.includes('METAL') || /(XAU|XAG|XPT|XPD|GOLD|SILVER)/.test(s)) {
    return 'METALS';
  }
  if (p.includes('IND') || /(US30|NAS100|SPX500|GER40|DE40|UK100|HK50|WIN|IND)/.test(s)) {
    return 'INDICES';
  }
  if (
    p.includes('FOREX') ||
    /^(EUR|GBP|USD|JPY|AUD|CAD|CHF|NZD){2}/.test(s.replace(/[^A-Z]/g, '').slice(0, 6))
  ) {
    return 'FOREX';
  }
  return 'OTHER';
}

export function getAppState(): {
  aiStatus: AIStatus;
  aiStatusReason: string | null;
  executionMode: ExecutionMode;
  realModeConfirmed: boolean;
  activeProfileName: string;
  dailyLockDate: string | null;
} {
  const row = db.prepare('SELECT * FROM app_state WHERE id = 1').get() as {
    ai_status: AIStatus;
    ai_status_reason: string | null;
    execution_mode: ExecutionMode;
    real_mode_confirmed: number;
    active_profile_name: string;
    daily_lock_date: string | null;
  };
  return {
    aiStatus: row.ai_status,
    aiStatusReason: row.ai_status_reason,
    executionMode: row.execution_mode,
    realModeConfirmed: Boolean(row.real_mode_confirmed),
    activeProfileName: row.active_profile_name,
    dailyLockDate: row.daily_lock_date,
  };
}

export function updateAppState(patch: Partial<{
  aiStatus: AIStatus;
  aiStatusReason: string | null;
  executionMode: ExecutionMode;
  realModeConfirmed: boolean;
  activeProfileName: string;
  dailyLockDate: string | null;
}>): void {
  const current = getAppState();
  const next = { ...current, ...patch };
  db.prepare(
    `UPDATE app_state
     SET ai_status = ?, ai_status_reason = ?, execution_mode = ?, real_mode_confirmed = ?, active_profile_name = ?, daily_lock_date = ?, updated_at = ?
     WHERE id = 1`
  ).run(
    next.aiStatus,
    next.aiStatusReason,
    next.executionMode,
    next.realModeConfirmed ? 1 : 0,
    next.activeProfileName,
    next.dailyLockDate,
    new Date().toISOString()
  );
}

export function getRiskConfig(): RiskConfig {
  const row = db.prepare('SELECT config_json FROM risk_config WHERE id = 1').get() as { config_json: string };
  return JSON.parse(row.config_json) as RiskConfig;
}

export function saveRiskConfig(config: RiskConfig): void {
  db.prepare('UPDATE risk_config SET config_json = ?, updated_at = ? WHERE id = 1').run(
    JSON.stringify(config),
    new Date().toISOString()
  );
}

export function getStrategies(): StrategyConfig[] {
  const rows = db.prepare('SELECT config_json FROM strategies ORDER BY id').all() as { config_json: string }[];
  return rows.map((r) => JSON.parse(r.config_json) as StrategyConfig);
}

export function saveStrategy(strategy: StrategyConfig): void {
  db.prepare(
    `INSERT INTO strategies (id, config_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at`
  ).run(strategy.id, JSON.stringify(strategy), new Date().toISOString());
}

export function getProfiles(): ConfigProfile[] {
  const rows = db.prepare('SELECT * FROM profiles ORDER BY is_system DESC, name ASC').all() as {
    id: string;
    name: string;
    description: string;
    config_json: string;
    is_system: number;
    updated_at: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    riskConfig: JSON.parse(r.config_json) as RiskConfig,
    isSystem: Boolean(r.is_system),
    updatedAt: r.updated_at,
  }));
}

export function saveProfile(profile: Omit<ConfigProfile, 'updatedAt'>): void {
  db.prepare(
    `INSERT INTO profiles (id, name, description, config_json, is_system, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, config_json = excluded.config_json, updated_at = excluded.updated_at`
  ).run(
    profile.id,
    profile.name,
    profile.description,
    JSON.stringify(profile.riskConfig),
    profile.isSystem ? 1 : 0,
    new Date().toISOString()
  );
}

export function getSymbols(): SymbolInfo[] {
  const rows = db.prepare('SELECT * FROM symbols ORDER BY is_favorite DESC, category ASC, symbol ASC').all() as Record<
    string,
    unknown
  >[];
  return rows.map((r) => ({
    symbol: String(r.symbol),
    baseSymbol: String(r.base_symbol),
    category: String(r.category) as SymbolCategory,
    description: String(r.description),
    bid: Number(r.bid),
    ask: Number(r.ask),
    spread: Number(r.spread),
    digits: Number(r.digits),
    volumeMin: Number(r.volume_min),
    volumeMax: Number(r.volume_max),
    volumeStep: Number(r.volume_step),
    tickSize: Number(r.tick_size),
    tickValue: Number(r.tick_value),
    changePct: Number(r.change_pct),
    trend: String(r.trend) as SymbolInfo['trend'],
    volume: Number(r.volume),
    volumeSource: String(r.volume_source) as SymbolInfo['volumeSource'],
    volatility: Number(r.volatility),
    signal: String(r.signal) as SymbolInfo['signal'],
    aiScore: Number(r.ai_score),
    analysisStatus: String(r.analysis_status),
    isFavorite: Boolean(r.is_favorite),
    aiEnabled: Boolean(r.ai_enabled),
    customLot: r.custom_lot === null || r.custom_lot === undefined ? null : Number(r.custom_lot),
    updatedAt: String(r.updated_at),
  }));
}

export function upsertSymbol(s: SymbolInfo): void {
  db.prepare(
    `INSERT INTO symbols (
      symbol, base_symbol, category, description, bid, ask, spread, digits,
      volume_min, volume_max, volume_step, tick_size, tick_value, change_pct,
      trend, volume, volume_source, volatility, signal, ai_score, analysis_status,
      is_favorite, ai_enabled, custom_lot, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(symbol) DO UPDATE SET
      base_symbol = excluded.base_symbol,
      category = excluded.category,
      description = excluded.description,
      bid = excluded.bid,
      ask = excluded.ask,
      spread = excluded.spread,
      digits = excluded.digits,
      volume_min = excluded.volume_min,
      volume_max = excluded.volume_max,
      volume_step = excluded.volume_step,
      tick_size = excluded.tick_size,
      tick_value = excluded.tick_value,
      change_pct = excluded.change_pct,
      trend = excluded.trend,
      volume = excluded.volume,
      volume_source = excluded.volume_source,
      volatility = excluded.volatility,
      signal = excluded.signal,
      ai_score = excluded.ai_score,
      analysis_status = excluded.analysis_status,
      updated_at = excluded.updated_at`
  ).run(
    s.symbol,
    s.baseSymbol,
    s.category,
    s.description,
    s.bid,
    s.ask,
    s.spread,
    s.digits,
    s.volumeMin,
    s.volumeMax,
    s.volumeStep,
    s.tickSize,
    s.tickValue,
    s.changePct,
    s.trend,
    s.volume,
    s.volumeSource,
    s.volatility,
    s.signal,
    s.aiScore,
    s.analysisStatus,
    s.isFavorite ? 1 : 0,
    s.aiEnabled ? 1 : 0,
    s.customLot,
    s.updatedAt
  );
}

export function updateSymbolPreferences(
  symbol: string,
  patch: Partial<Pick<SymbolInfo, 'isFavorite' | 'aiEnabled' | 'customLot'>>
): void {
  const existing = db.prepare('SELECT is_favorite, ai_enabled, custom_lot FROM symbols WHERE symbol = ?').get(symbol) as
    | { is_favorite: number; ai_enabled: number; custom_lot: number | null }
    | undefined;
  if (!existing) return;
  const isFav = patch.isFavorite !== undefined ? (patch.isFavorite ? 1 : 0) : existing.is_favorite;
  const aiEn = patch.aiEnabled !== undefined ? (patch.aiEnabled ? 1 : 0) : existing.ai_enabled;
  const customLot = patch.customLot !== undefined ? patch.customLot : existing.custom_lot;
  db.prepare('UPDATE symbols SET is_favorite = ?, ai_enabled = ?, custom_lot = ? WHERE symbol = ?').run(
    isFav,
    aiEn,
    customLot,
    symbol
  );
}

export function getOpenPositions(mode?: ExecutionMode): OpenPosition[] {
  const rows = (mode
    ? db.prepare('SELECT * FROM open_positions WHERE mode = ? ORDER BY open_time DESC').all(mode)
    : db.prepare('SELECT * FROM open_positions ORDER BY open_time DESC').all()) as Record<string, unknown>[];
  return rows.map((r) => ({
    ticket: String(r.ticket),
    symbol: String(r.symbol),
    direction: String(r.direction) as OpenPosition['direction'],
    lot: Number(r.lot),
    openPrice: Number(r.open_price),
    currentPrice: Number(r.current_price),
    sl: Number(r.sl),
    tp: Number(r.tp),
    profit: Number(r.profit),
    swap: Number(r.swap),
    commission: Number(r.commission),
    strategy: String(r.strategy),
    aiScore: Number(r.ai_score),
    openTime: String(r.open_time),
    mode: String(r.mode) as ExecutionMode,
    confirmedByMt5: Boolean(r.confirmed_by_mt5),
  }));
}

export function upsertOpenPosition(pos: OpenPosition): void {
  db.prepare(
    `INSERT INTO open_positions (
      ticket, symbol, direction, lot, open_price, current_price, sl, tp, profit, swap, commission, strategy, ai_score, open_time, mode, confirmed_by_mt5
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(ticket) DO UPDATE SET
      current_price = excluded.current_price,
      sl = excluded.sl,
      tp = excluded.tp,
      profit = excluded.profit,
      swap = excluded.swap,
      commission = excluded.commission,
      confirmed_by_mt5 = excluded.confirmed_by_mt5`
  ).run(
    pos.ticket,
    pos.symbol,
    pos.direction,
    pos.lot,
    pos.openPrice,
    pos.currentPrice,
    pos.sl,
    pos.tp,
    pos.profit,
    pos.swap,
    pos.commission,
    pos.strategy,
    pos.aiScore,
    pos.openTime,
    pos.mode,
    pos.confirmedByMt5 ? 1 : 0
  );
}

export function deleteOpenPosition(ticket: string): void {
  db.prepare('DELETE FROM open_positions WHERE ticket = ?').run(ticket);
}

export function getTradeHistory(limit = 200): ClosedTrade[] {
  const rows = db.prepare('SELECT * FROM trade_history ORDER BY close_time DESC LIMIT ?').all(limit) as Record<
    string,
    unknown
  >[];
  return rows.map((r) => ({
    id: String(r.id),
    ticket: String(r.ticket),
    symbol: String(r.symbol),
    direction: String(r.direction) as ClosedTrade['direction'],
    lot: Number(r.lot),
    openPrice: Number(r.open_price),
    closePrice: Number(r.close_price),
    sl: Number(r.sl),
    tp: Number(r.tp),
    strategy: String(r.strategy),
    aiScore: Number(r.ai_score),
    openTime: String(r.open_time),
    closeTime: String(r.close_time),
    profit: Number(r.profit),
    outcome: String(r.outcome) as ClosedTrade['outcome'],
    mode: String(r.mode) as ExecutionMode,
  }));
}

export function insertClosedTrade(trade: ClosedTrade): void {
  db.prepare(
    `INSERT OR IGNORE INTO trade_history (
      id, ticket, symbol, direction, lot, open_price, close_price, sl, tp, strategy, ai_score, open_time, close_time, profit, outcome, mode
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    trade.id,
    trade.ticket,
    trade.symbol,
    trade.direction,
    trade.lot,
    trade.openPrice,
    trade.closePrice,
    trade.sl,
    trade.tp,
    trade.strategy,
    trade.aiScore,
    trade.openTime,
    trade.closeTime,
    trade.profit,
    trade.outcome,
    trade.mode
  );
}

export function getAiLogs(limit = 120): AIDecisionLog[] {
  const rows = db.prepare('SELECT * FROM ai_decision_logs ORDER BY timestamp DESC LIMIT ?').all(limit) as Record<
    string,
    unknown
  >[];
  return rows.map((r) => ({
    id: String(r.id),
    timestamp: String(r.timestamp),
    symbol: String(r.symbol),
    direction: String(r.direction) as AIDecisionLog['direction'],
    score: Number(r.score),
    action: String(r.action) as AIDecisionLog['action'],
    reason: String(r.reason),
    mode: String(r.mode) as ExecutionMode,
    breakdown: JSON.parse(String(r.breakdown_json)),
  }));
}

export function insertAiLog(log: AIDecisionLog): void {
  db.prepare(
    `INSERT INTO ai_decision_logs (id, timestamp, symbol, direction, score, action, reason, mode, breakdown_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    log.id,
    log.timestamp,
    log.symbol,
    log.direction,
    log.score,
    log.action,
    log.reason,
    log.mode,
    JSON.stringify(log.breakdown)
  );
}
