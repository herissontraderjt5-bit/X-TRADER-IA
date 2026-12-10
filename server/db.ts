import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import type {
  AccountMetrics,
  AIDecisionLog,
  AIStatus,
  Candle,
  ClosedTrade,
  ConfigProfile,
  ConfluenceAnalysis,
  ExecutionMode,
  OpenPosition,
  RiskConfig,
  StrategyConfig,
  SymbolCategory,
  SymbolInfo,
} from '../src/types/trading.ts';

const DEFAULT_SUPABASE_URL = 'https://xtvlcdwlwsczrbiezuvz.supabase.co';

let supabaseClient: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (supabaseClient) return supabaseClient;

  const url = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!serviceKey || serviceKey.startsWith('MY_')) {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY não configurada. Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no arquivo .env.'
    );
  }

  supabaseClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return supabaseClient;
}

function parseJsonField<T>(val: unknown): T {
  if (typeof val === 'string') {
    return JSON.parse(val) as T;
  }
  return val as T;
}

function assertNoError(error: { message: string } | null, context: string): void {
  if (error) {
    throw new Error(`[Supabase:${context}] ${error.message}`);
  }
}

export interface AuthConfigRow {
  admin_hash: string | null;
  admin_salt: string | null;
  mt5_bridge_token: string;
  claimed_at: string | null;
}

export interface PendingMt5OrderRow {
  id: string;
  action_type: string;
  symbol: string;
  direction: string | null;
  lot: number | null;
  sl: number | null;
  tp: number | null;
  ticket: string | null;
  strategy: string | null;
  ai_score: number | null;
  mode: ExecutionMode;
  status: string;
  mt5_retcode: number | null;
  mt5_message: string | null;
  created_at: string;
  updated_at: string;
}

export async function initDatabase(): Promise<void> {
  const sb = getSupabase();
  const now = new Date().toISOString();

  // Initialize auth_config with generated MT5 Bridge Token if empty
  const { data: authRow, error: authErr } = await sb
    .from('auth_config')
    .select('id')
    .eq('id', 1)
    .maybeSingle();
  assertNoError(authErr, 'initDatabase.auth_config.select');

  if (!authRow) {
    const initialBridgeToken = `mt5_${crypto.randomBytes(24).toString('hex')}`;
    const { error } = await sb.from('auth_config').insert({
      id: 1,
      admin_hash: null,
      admin_salt: null,
      mt5_bridge_token: initialBridgeToken,
      claimed_at: null,
    });
    assertNoError(error, 'initDatabase.auth_config.insert');
  }

  // Initialize app_state
  const { data: stateRow, error: stateErr } = await sb
    .from('app_state')
    .select('id')
    .eq('id', 1)
    .maybeSingle();
  assertNoError(stateErr, 'initDatabase.app_state.select');

  if (!stateRow) {
    const { error } = await sb.from('app_state').insert({
      id: 1,
      ai_status: 'DISABLED',
      ai_status_reason: null,
      execution_mode: 'DEMO',
      real_mode_confirmed: false,
      active_profile_name: 'Moderado',
      daily_lock_date: null,
      updated_at: now,
    });
    assertNoError(error, 'initDatabase.app_state.insert');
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

  const { data: riskRow, error: riskErr } = await sb
    .from('risk_config')
    .select('id')
    .eq('id', 1)
    .maybeSingle();
  assertNoError(riskErr, 'initDatabase.risk_config.select');

  if (!riskRow) {
    const { error } = await sb.from('risk_config').insert({
      id: 1,
      config_json: defaultRisk,
      updated_at: now,
    });
    assertNoError(error, 'initDatabase.risk_config.insert');
  }

  // Seed 5 institutional strategies if empty
  const { count: strategyCount, error: stratCountErr } = await sb
    .from('strategies')
    .select('id', { count: 'exact', head: true });
  assertNoError(stratCountErr, 'initDatabase.strategies.count');

  if ((strategyCount ?? 0) === 0) {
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

    const { error } = await sb.from('strategies').insert(
      defaultStrategies.map((s) => ({
        id: s.id,
        config_json: s,
        updated_at: now,
      }))
    );
    assertNoError(error, 'initDatabase.strategies.insert');
  }

  // Seed default profiles (Conservador, Moderado, Agressivo)
  const { count: profileCount, error: profCountErr } = await sb
    .from('profiles')
    .select('id', { count: 'exact', head: true });
  assertNoError(profCountErr, 'initDatabase.profiles.count');

  if ((profileCount ?? 0) === 0) {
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

    const { error } = await sb.from('profiles').insert(
      profiles.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        config_json: p.riskConfig,
        is_system: p.isSystem,
        updated_at: now,
      }))
    );
    assertNoError(error, 'initDatabase.profiles.insert');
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

export async function getAuthConfig(): Promise<AuthConfigRow> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('auth_config')
    .select('admin_hash, admin_salt, mt5_bridge_token, claimed_at')
    .eq('id', 1)
    .single();
  assertNoError(error, 'getAuthConfig');
  return data as AuthConfigRow;
}

export async function claimAuthPasscode(hash: string, salt: string, claimedAt: string): Promise<boolean> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('auth_config')
    .update({ admin_hash: hash, admin_salt: salt, claimed_at: claimedAt })
    .eq('id', 1)
    .is('admin_hash', null)
    .select('id');
  assertNoError(error, 'claimAuthPasscode');
  return Array.isArray(data) && data.length > 0;
}

export async function updateBridgeToken(nextToken: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('auth_config').update({ mt5_bridge_token: nextToken }).eq('id', 1);
  assertNoError(error, 'updateBridgeToken');
}

export async function getAppState(): Promise<{
  aiStatus: AIStatus;
  aiStatusReason: string | null;
  executionMode: ExecutionMode;
  realModeConfirmed: boolean;
  activeProfileName: string;
  dailyLockDate: string | null;
}> {
  const sb = getSupabase();
  const { data, error } = await sb.from('app_state').select('*').eq('id', 1).single();
  assertNoError(error, 'getAppState');
  const row = data as {
    ai_status: AIStatus;
    ai_status_reason: string | null;
    execution_mode: ExecutionMode;
    real_mode_confirmed: boolean;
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

export async function updateAppState(
  patch: Partial<{
    aiStatus: AIStatus;
    aiStatusReason: string | null;
    executionMode: ExecutionMode;
    realModeConfirmed: boolean;
    activeProfileName: string;
    dailyLockDate: string | null;
  }>
): Promise<void> {
  const sb = getSupabase();
  const current = await getAppState();
  const next = { ...current, ...patch };
  const { error } = await sb
    .from('app_state')
    .update({
      ai_status: next.aiStatus,
      ai_status_reason: next.aiStatusReason,
      execution_mode: next.executionMode,
      real_mode_confirmed: next.realModeConfirmed,
      active_profile_name: next.activeProfileName,
      daily_lock_date: next.dailyLockDate,
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1);
  assertNoError(error, 'updateAppState');
}

export async function getRiskConfig(): Promise<RiskConfig> {
  const sb = getSupabase();
  const { data, error } = await sb.from('risk_config').select('config_json').eq('id', 1).single();
  assertNoError(error, 'getRiskConfig');
  return parseJsonField<RiskConfig>((data as { config_json: unknown }).config_json);
}

export async function saveRiskConfig(config: RiskConfig): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from('risk_config')
    .update({ config_json: config, updated_at: new Date().toISOString() })
    .eq('id', 1);
  assertNoError(error, 'saveRiskConfig');
}

export async function getStrategies(): Promise<StrategyConfig[]> {
  const sb = getSupabase();
  const { data, error } = await sb.from('strategies').select('config_json').order('id', { ascending: true });
  assertNoError(error, 'getStrategies');
  return (data || []).map((r) => parseJsonField<StrategyConfig>((r as { config_json: unknown }).config_json));
}

export async function saveStrategy(strategy: StrategyConfig): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('strategies').upsert(
    {
      id: strategy.id,
      config_json: strategy,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
  assertNoError(error, 'saveStrategy');
}

export async function getProfiles(): Promise<ConfigProfile[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('profiles')
    .select('*')
    .order('is_system', { ascending: false })
    .order('name', { ascending: true });
  assertNoError(error, 'getProfiles');
  return (data || []).map((r) => {
    const row = r as {
      id: string;
      name: string;
      description: string;
      config_json: unknown;
      is_system: boolean;
      updated_at: string;
    };
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      riskConfig: parseJsonField<RiskConfig>(row.config_json),
      isSystem: Boolean(row.is_system),
      updatedAt: row.updated_at,
    };
  });
}

export async function saveProfile(profile: Omit<ConfigProfile, 'updatedAt'>): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('profiles').upsert(
    {
      id: profile.id,
      name: profile.name,
      description: profile.description,
      config_json: profile.riskConfig,
      is_system: profile.isSystem,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
  assertNoError(error, 'saveProfile');
}

export async function getSymbols(): Promise<SymbolInfo[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('symbols')
    .select('*')
    .order('is_favorite', { ascending: false })
    .order('category', { ascending: true })
    .order('symbol', { ascending: true });
  assertNoError(error, 'getSymbols');
  return (data || []).map((r) => {
    const row = r as Record<string, unknown>;
    return {
      symbol: String(row.symbol),
      baseSymbol: String(row.base_symbol),
      category: String(row.category) as SymbolCategory,
      description: String(row.description),
      bid: Number(row.bid),
      ask: Number(row.ask),
      spread: Number(row.spread),
      digits: Number(row.digits),
      volumeMin: Number(row.volume_min),
      volumeMax: Number(row.volume_max),
      volumeStep: Number(row.volume_step),
      tickSize: Number(row.tick_size),
      tickValue: Number(row.tick_value),
      changePct: Number(row.change_pct),
      trend: String(row.trend) as SymbolInfo['trend'],
      volume: Number(row.volume),
      volumeSource: String(row.volume_source) as SymbolInfo['volumeSource'],
      volatility: Number(row.volatility),
      signal: String(row.signal) as SymbolInfo['signal'],
      aiScore: Number(row.ai_score),
      analysisStatus: String(row.analysis_status),
      isFavorite: Boolean(row.is_favorite),
      aiEnabled: Boolean(row.ai_enabled),
      customLot: row.custom_lot === null || row.custom_lot === undefined ? null : Number(row.custom_lot),
      updatedAt: String(row.updated_at),
    };
  });
}

export async function upsertSymbol(s: SymbolInfo): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('symbols').upsert(
    {
      symbol: s.symbol,
      base_symbol: s.baseSymbol,
      category: s.category,
      description: s.description,
      bid: s.bid,
      ask: s.ask,
      spread: s.spread,
      digits: s.digits,
      volume_min: s.volumeMin,
      volume_max: s.volumeMax,
      volume_step: s.volumeStep,
      tick_size: s.tickSize,
      tick_value: s.tickValue,
      change_pct: s.changePct,
      trend: s.trend,
      volume: s.volume,
      volume_source: s.volumeSource,
      volatility: s.volatility,
      signal: s.signal,
      ai_score: s.aiScore,
      analysis_status: s.analysisStatus,
      is_favorite: s.isFavorite,
      ai_enabled: s.aiEnabled,
      custom_lot: s.customLot,
      updated_at: s.updatedAt,
    },
    { onConflict: 'symbol' }
  );
  assertNoError(error, 'upsertSymbol');
}

export async function updateSymbolPreferences(
  symbol: string,
  patch: Partial<Pick<SymbolInfo, 'isFavorite' | 'aiEnabled' | 'customLot'>>
): Promise<void> {
  const sb = getSupabase();
  const { data: existing, error: selErr } = await sb
    .from('symbols')
    .select('is_favorite, ai_enabled, custom_lot')
    .eq('symbol', symbol)
    .maybeSingle();
  assertNoError(selErr, 'updateSymbolPreferences.select');
  if (!existing) return;

  const row = existing as { is_favorite: boolean; ai_enabled: boolean; custom_lot: number | null };
  const { error } = await sb
    .from('symbols')
    .update({
      is_favorite: patch.isFavorite !== undefined ? patch.isFavorite : row.is_favorite,
      ai_enabled: patch.aiEnabled !== undefined ? patch.aiEnabled : row.ai_enabled,
      custom_lot: patch.customLot !== undefined ? patch.customLot : row.custom_lot,
    })
    .eq('symbol', symbol);
  assertNoError(error, 'updateSymbolPreferences.update');
}

export async function bulkUpdateSymbolsAi(aiEnabled: boolean): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from('symbols')
    .update({ ai_enabled: aiEnabled })
    .not('description', 'ilike', '%(Simulação)%');
  assertNoError(error, 'bulkUpdateSymbolsAi');
}

export async function getOpenPositions(mode?: ExecutionMode): Promise<OpenPosition[]> {
  const sb = getSupabase();
  let query = sb.from('open_positions').select('*').order('open_time', { ascending: false });
  if (mode) {
    query = query.eq('mode', mode);
  }
  const { data, error } = await query;
  assertNoError(error, 'getOpenPositions');
  return (data || []).map((r) => {
    const row = r as Record<string, unknown>;
    return {
      ticket: String(row.ticket),
      symbol: String(row.symbol),
      direction: String(row.direction) as OpenPosition['direction'],
      lot: Number(row.lot),
      openPrice: Number(row.open_price),
      currentPrice: Number(row.current_price),
      sl: Number(row.sl),
      tp: Number(row.tp),
      profit: Number(row.profit),
      swap: Number(row.swap),
      commission: Number(row.commission),
      strategy: String(row.strategy),
      aiScore: Number(row.ai_score),
      openTime: String(row.open_time),
      mode: String(row.mode) as ExecutionMode,
      confirmedByMt5: Boolean(row.confirmed_by_mt5),
    };
  });
}

export async function upsertOpenPosition(pos: OpenPosition): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('open_positions').upsert(
    {
      ticket: pos.ticket,
      symbol: pos.symbol,
      direction: pos.direction,
      lot: pos.lot,
      open_price: pos.openPrice,
      current_price: pos.currentPrice,
      sl: pos.sl,
      tp: pos.tp,
      profit: pos.profit,
      swap: pos.swap,
      commission: pos.commission,
      strategy: pos.strategy,
      ai_score: pos.aiScore,
      open_time: pos.openTime,
      mode: pos.mode,
      confirmed_by_mt5: pos.confirmedByMt5,
    },
    { onConflict: 'ticket' }
  );
  assertNoError(error, 'upsertOpenPosition');
}

export async function deleteOpenPosition(ticket: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('open_positions').delete().eq('ticket', ticket);
  assertNoError(error, 'deleteOpenPosition');
}

export async function getTradeHistory(limit = 200): Promise<ClosedTrade[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('trade_history')
    .select('*')
    .order('close_time', { ascending: false })
    .limit(limit);
  assertNoError(error, 'getTradeHistory');
  return (data || []).map((r) => {
    const row = r as Record<string, unknown>;
    return {
      id: String(row.id),
      ticket: String(row.ticket),
      symbol: String(row.symbol),
      direction: String(row.direction) as ClosedTrade['direction'],
      lot: Number(row.lot),
      openPrice: Number(row.open_price),
      closePrice: Number(row.close_price),
      sl: Number(row.sl),
      tp: Number(row.tp),
      strategy: String(row.strategy),
      aiScore: Number(row.ai_score),
      openTime: String(row.open_time),
      closeTime: String(row.close_time),
      profit: Number(row.profit),
      outcome: String(row.outcome) as ClosedTrade['outcome'],
      mode: String(row.mode) as ExecutionMode,
    };
  });
}

export async function insertClosedTrade(trade: ClosedTrade): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('trade_history').upsert(
    {
      id: trade.id,
      ticket: trade.ticket,
      symbol: trade.symbol,
      direction: trade.direction,
      lot: trade.lot,
      open_price: trade.openPrice,
      close_price: trade.closePrice,
      sl: trade.sl,
      tp: trade.tp,
      strategy: trade.strategy,
      ai_score: trade.aiScore,
      open_time: trade.openTime,
      close_time: trade.closeTime,
      profit: trade.profit,
      outcome: trade.outcome,
      mode: trade.mode,
    },
    { onConflict: 'id', ignoreDuplicates: true }
  );
  assertNoError(error, 'insertClosedTrade');
}

export async function getAiLogs(limit = 120): Promise<AIDecisionLog[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('ai_decision_logs')
    .select('*')
    .order('timestamp', { ascending: false })
    .limit(limit);
  assertNoError(error, 'getAiLogs');
  return (data || []).map((r) => {
    const row = r as Record<string, unknown>;
    return {
      id: String(row.id),
      timestamp: String(row.timestamp),
      symbol: String(row.symbol),
      direction: String(row.direction) as AIDecisionLog['direction'],
      score: Number(row.score),
      action: String(row.action) as AIDecisionLog['action'],
      reason: String(row.reason),
      mode: String(row.mode) as ExecutionMode,
      breakdown: parseJsonField<AIDecisionLog['breakdown']>(row.breakdown_json),
    };
  });
}

export async function insertAiLog(log: AIDecisionLog): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('ai_decision_logs').insert({
    id: log.id,
    timestamp: log.timestamp,
    symbol: log.symbol,
    direction: log.direction,
    score: log.score,
    action: log.action,
    reason: log.reason,
    mode: log.mode,
    breakdown_json: log.breakdown,
  });
  assertNoError(error, 'insertAiLog');
}

export async function hasPendingMt5OrderForSymbol(symbol: string): Promise<boolean> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('pending_mt5_orders')
    .select('id')
    .eq('symbol', symbol)
    .eq('status', 'PENDING_EA')
    .limit(1)
    .maybeSingle();
  assertNoError(error, 'hasPendingMt5OrderForSymbol');
  return Boolean(data);
}

export async function insertPendingMt5Order(order: {
  id: string;
  action_type: string;
  symbol: string;
  direction: string | null;
  lot: number | null;
  sl: number | null;
  tp: number | null;
  ticket: string | null;
  strategy: string | null;
  ai_score: number | null;
  mode: ExecutionMode;
  status?: string;
  created_at: string;
  updated_at: string;
}): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('pending_mt5_orders').insert({
    ...order,
    status: order.status ?? 'PENDING_EA',
  });
  assertNoError(error, 'insertPendingMt5Order');
}

export async function getPendingMt5Orders(limit = 10): Promise<PendingMt5OrderRow[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('pending_mt5_orders')
    .select('*')
    .eq('status', 'PENDING_EA')
    .order('created_at', { ascending: true })
    .limit(limit);
  assertNoError(error, 'getPendingMt5Orders');
  return (data || []) as PendingMt5OrderRow[];
}

export async function getPendingMt5OrderById(id: string): Promise<PendingMt5OrderRow | null> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('pending_mt5_orders')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  assertNoError(error, 'getPendingMt5OrderById');
  return (data as PendingMt5OrderRow | null) ?? null;
}

export async function updatePendingMt5OrderStatus(
  id: string,
  status: string,
  retcode: number,
  message: string
): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from('pending_mt5_orders')
    .update({
      status,
      mt5_retcode: retcode,
      mt5_message: message,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  assertNoError(error, 'updatePendingMt5OrderStatus');
}

export async function upsertSymbolsBatch(symbols: SymbolInfo[]): Promise<void> {
  if (symbols.length === 0) return;
  const sb = getSupabase();
  const rows = symbols.map((s) => ({
    symbol: s.symbol,
    base_symbol: s.baseSymbol,
    category: s.category,
    description: s.description,
    bid: s.bid,
    ask: s.ask,
    spread: s.spread,
    digits: s.digits,
    volume_min: s.volumeMin,
    volume_max: s.volumeMax,
    volume_step: s.volumeStep,
    tick_size: s.tickSize,
    tick_value: s.tickValue,
    change_pct: s.changePct,
    trend: s.trend,
    volume: s.volume,
    volume_source: s.volumeSource,
    volatility: s.volatility,
    signal: s.signal,
    ai_score: s.aiScore,
    analysis_status: s.analysisStatus,
    is_favorite: s.isFavorite,
    ai_enabled: s.aiEnabled,
    custom_lot: s.customLot,
    updated_at: s.updatedAt,
  }));
  const { error } = await sb.from('symbols').upsert(rows, { onConflict: 'symbol' });
  assertNoError(error, 'upsertSymbolsBatch');
}

export interface Mt5RuntimeRow {
  account: AccountMetrics;
  enteredRegions: string[];
  bridgeStatus: 'NO_REQUEST_YET' | 'CONNECTED' | 'AUTH_ERROR';
  bridgeNote: string;
  lastBridgeAttemptAt: string | null;
}

const DEFAULT_RUNTIME_ACCOUNT: AccountMetrics = {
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

export async function getMt5Runtime(): Promise<Mt5RuntimeRow> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('mt5_runtime')
    .select('*')
    .eq('id', 1)
    .maybeSingle();
  assertNoError(error, 'getMt5Runtime');
  if (!data) {
    return {
      account: { ...DEFAULT_RUNTIME_ACCOUNT },
      enteredRegions: [],
      bridgeStatus: 'NO_REQUEST_YET',
      bridgeNote: 'Nenhuma requisição do EA MT5 chegou a este servidor ainda.',
      lastBridgeAttemptAt: null,
    };
  }
  const row = data as Record<string, unknown>;
  return {
    account: parseJsonField<AccountMetrics>(row.account_json),
    enteredRegions: parseJsonField<string[]>(row.entered_regions) || [],
    bridgeStatus: String(row.bridge_status || 'NO_REQUEST_YET') as Mt5RuntimeRow['bridgeStatus'],
    bridgeNote: String(row.bridge_note || ''),
    lastBridgeAttemptAt: row.last_bridge_attempt_at ? String(row.last_bridge_attempt_at) : null,
  };
}

export async function saveMt5Runtime(patch: Partial<Mt5RuntimeRow>): Promise<void> {
  const current = await getMt5Runtime();
  const next: Mt5RuntimeRow = {
    account: patch.account ?? current.account,
    enteredRegions: patch.enteredRegions ?? current.enteredRegions,
    bridgeStatus: patch.bridgeStatus ?? current.bridgeStatus,
    bridgeNote: patch.bridgeNote ?? current.bridgeNote,
    lastBridgeAttemptAt:
      patch.lastBridgeAttemptAt !== undefined ? patch.lastBridgeAttemptAt : current.lastBridgeAttemptAt,
  };
  const sb = getSupabase();
  const { error } = await sb.from('mt5_runtime').upsert(
    {
      id: 1,
      account_json: next.account,
      entered_regions: next.enteredRegions,
      bridge_status: next.bridgeStatus,
      bridge_note: next.bridgeNote,
      last_bridge_attempt_at: next.lastBridgeAttemptAt,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
  assertNoError(error, 'saveMt5Runtime');
}

export async function upsertSymbolCandlesBatch(
  items: { symbol: string; candles?: Candle[]; confluence?: ConfluenceAnalysis | null }[]
): Promise<void> {
  if (items.length === 0) return;
  const sb = getSupabase();
  const now = new Date().toISOString();
  const rows = items.map((item) => {
    const row: Record<string, unknown> = {
      symbol: item.symbol,
      updated_at: now,
    };
    if (item.candles !== undefined) {
      row.candles_json = item.candles;
    }
    if (item.confluence !== undefined) {
      row.confluence_json = item.confluence;
    }
    return row;
  });
  const { error } = await sb.from('symbol_candles').upsert(rows, { onConflict: 'symbol' });
  assertNoError(error, 'upsertSymbolCandlesBatch');
}

export async function getSymbolCandles(
  symbol: string
): Promise<{ candles: Candle[]; confluence: ConfluenceAnalysis | null }> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('symbol_candles')
    .select('candles_json, confluence_json')
    .eq('symbol', symbol)
    .maybeSingle();
  assertNoError(error, 'getSymbolCandles');
  if (!data) return { candles: [], confluence: null };
  const row = data as { candles_json: unknown; confluence_json: unknown };
  return {
    candles: parseJsonField<Candle[]>(row.candles_json) || [],
    confluence: row.confluence_json ? parseJsonField<ConfluenceAnalysis>(row.confluence_json) : null,
  };
}

export async function getAllSymbolCandles(): Promise<{
  candlesMap: Map<string, Candle[]>;
  confluencesMap: Record<string, ConfluenceAnalysis>;
}> {
  const sb = getSupabase();
  const { data, error } = await sb.from('symbol_candles').select('symbol, candles_json, confluence_json');
  assertNoError(error, 'getAllSymbolCandles');
  const candlesMap = new Map<string, Candle[]>();
  const confluencesMap: Record<string, ConfluenceAnalysis> = {};
  for (const r of data || []) {
    const row = r as { symbol: string; candles_json: unknown; confluence_json: unknown };
    const candles = parseJsonField<Candle[]>(row.candles_json) || [];
    if (candles.length > 0) {
      candlesMap.set(row.symbol, candles);
    }
    if (row.confluence_json) {
      confluencesMap[row.symbol] = parseJsonField<ConfluenceAnalysis>(row.confluence_json);
    }
  }
  return { candlesMap, confluencesMap };
}
