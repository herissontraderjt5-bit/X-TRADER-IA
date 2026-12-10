// server/app.ts
import "dotenv/config";
import crypto3 from "crypto";
import express from "express";
import fs from "fs";
import path from "path";

// server/auth.ts
import crypto2 from "crypto";

// server/db.ts
import { createClient } from "@supabase/supabase-js";
import crypto from "crypto";
var DEFAULT_SUPABASE_URL = "https://xtvlcdwlwsczrbiezuvz.supabase.co";
var supabaseClient = null;
function getSupabase() {
  if (supabaseClient) return supabaseClient;
  const url = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!serviceKey || serviceKey.startsWith("MY_")) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY n\xE3o configurada. Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no arquivo .env."
    );
  }
  supabaseClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });
  return supabaseClient;
}
function parseJsonField(val) {
  if (typeof val === "string") {
    return JSON.parse(val);
  }
  return val;
}
function assertNoError(error, context) {
  if (error) {
    throw new Error(`[Supabase:${context}] ${error.message}`);
  }
}
async function initDatabase() {
  const sb = getSupabase();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const { data: authRow, error: authErr } = await sb.from("auth_config").select("id").eq("id", 1).maybeSingle();
  assertNoError(authErr, "initDatabase.auth_config.select");
  if (!authRow) {
    const initialBridgeToken = `mt5_${crypto.randomBytes(24).toString("hex")}`;
    const { error } = await sb.from("auth_config").insert({
      id: 1,
      admin_hash: null,
      admin_salt: null,
      mt5_bridge_token: initialBridgeToken,
      claimed_at: null
    });
    assertNoError(error, "initDatabase.auth_config.insert");
  }
  const { data: stateRow, error: stateErr } = await sb.from("app_state").select("id").eq("id", 1).maybeSingle();
  assertNoError(stateErr, "initDatabase.app_state.select");
  if (!stateRow) {
    const { error } = await sb.from("app_state").insert({
      id: 1,
      ai_status: "DISABLED",
      ai_status_reason: null,
      execution_mode: "DEMO",
      real_mode_confirmed: false,
      active_profile_name: "Moderado",
      daily_lock_date: null,
      updated_at: now
    });
    assertNoError(error, "initDatabase.app_state.insert");
  }
  const defaultRisk = {
    defaultLot: 0.01,
    dailyStopLossMoney: 25,
    dailyTakeProfitMoney: 50,
    maxDailyTrades: 10,
    maxConsecutiveLosses: 3,
    maxRiskPerTradePct: 2,
    maxSimultaneousPositions: 3,
    tradingStartHour: "08:00",
    tradingEndHour: "18:00",
    timezone: "America/Sao_Paulo",
    autoStopOnLimit: true,
    minAiScore: 80,
    primaryTimeframe: "M15",
    confirmationTimeframe: "H1",
    defaultSlPips: 20,
    defaultTpPips: 40,
    trailingStopPips: 15,
    breakEvenPips: 12
  };
  const { data: riskRow, error: riskErr } = await sb.from("risk_config").select("id").eq("id", 1).maybeSingle();
  assertNoError(riskErr, "initDatabase.risk_config.select");
  if (!riskRow) {
    const { error } = await sb.from("risk_config").insert({
      id: 1,
      config_json: defaultRisk,
      updated_at: now
    });
    assertNoError(error, "initDatabase.risk_config.insert");
  }
  const { count: strategyCount, error: stratCountErr } = await sb.from("strategies").select("id", { count: "exact", head: true });
  assertNoError(stratCountErr, "initDatabase.strategies.count");
  if ((strategyCount ?? 0) === 0) {
    const defaultStrategies = [
      {
        id: "FIMATHE",
        name: "Fimathe",
        description: "Identifica canais de consolida\xE7\xE3o (m\xE1xima/m\xEDnima do range), rompimento estrutural, reteste de zona rompida, continuidade e filtro de falsas rupturas.",
        enabled: true,
        timeframe: "M15",
        confirmationTimeframe: "H1",
        weight: 25,
        slPips: 20,
        tpPips: 40,
        volatilityFilterMin: 4e-4,
        volumeFilterMultiplier: 1.1,
        requireTrendConfirmation: true,
        params: {
          rangeLookbackBars: 24,
          breakoutBufferPips: 2,
          maxFakeoutWickRatio: 0.55,
          requireRetest: true
        }
      },
      {
        id: "VOLUME_ORDER_FLOW",
        name: "Volume e Order Flow",
        description: "Analisa volume relativo, picos anormais institucionais, press\xE3o compradora/vendedora, absor\xE7\xE3o, exaust\xE3o e confirma\xE7\xE3o em suportes e resist\xEAncias.",
        enabled: true,
        timeframe: "M15",
        confirmationTimeframe: "M5",
        weight: 20,
        slPips: 18,
        tpPips: 36,
        volatilityFilterMin: 3e-4,
        volumeFilterMultiplier: 1.4,
        requireTrendConfirmation: false,
        params: {
          volumeMaPeriod: 20,
          abnormalSpikeMultiplier: 1.8,
          absorptionWickRatio: 0.6,
          minDeltaImbalancePct: 58
        }
      },
      {
        id: "PRICE_ACTION",
        name: "Price Action",
        description: "Detecta engolfo de alta/baixa, Pin Bar, Doji em extremos, rompimento com reteste, suportes/resist\xEAncias e estrutura de topos e fundos.",
        enabled: true,
        timeframe: "M15",
        confirmationTimeframe: "H1",
        weight: 20,
        slPips: 20,
        tpPips: 40,
        volatilityFilterMin: 3e-4,
        volumeFilterMultiplier: 1,
        requireTrendConfirmation: true,
        params: {
          swingLookback: 10,
          pinBarWickMultiplier: 2,
          dojiMaxBodyRatio: 0.15,
          srTolerancePips: 5
        }
      },
      {
        id: "SMC",
        name: "Smart Money Concepts (SMC)",
        description: "Mapeia Order Blocks, Fair Value Gaps (FVG), Liquidity Sweep, Break of Structure (BOS), Change of Character (CHOCH) e zonas de oferta e demanda.",
        enabled: true,
        timeframe: "M15",
        confirmationTimeframe: "H1",
        weight: 20,
        slPips: 22,
        tpPips: 45,
        volatilityFilterMin: 4e-4,
        volumeFilterMultiplier: 1.15,
        requireTrendConfirmation: true,
        params: {
          swingWindow: 8,
          fvgMinGapRatio: 0.15,
          orderBlockLookback: 30,
          detectLiquiditySweep: true
        }
      },
      {
        id: "TECHNICAL_INDICATORS",
        name: "Indicadores T\xE9cnicos",
        description: "Combina RSI, MACD, EMA (9/21/50), SMA (20/50), VWAP, ATR, Bandas de Bollinger e ADX para valida\xE7\xE3o quantitativa de tend\xEAncia e momentum.",
        enabled: true,
        timeframe: "M15",
        confirmationTimeframe: "H1",
        weight: 15,
        slPips: 20,
        tpPips: 40,
        volatilityFilterMin: 3e-4,
        volumeFilterMultiplier: 1,
        requireTrendConfirmation: true,
        params: {
          rsiPeriod: 14,
          rsiOversold: 32,
          rsiOverbought: 68,
          emaFast: 9,
          emaSlow: 21,
          adxMinTrend: 20,
          bbPeriod: 20,
          bbStdDev: 2
        }
      }
    ];
    const { error } = await sb.from("strategies").insert(
      defaultStrategies.map((s) => ({
        id: s.id,
        config_json: s,
        updated_at: now
      }))
    );
    assertNoError(error, "initDatabase.strategies.insert");
  }
  const { count: profileCount, error: profCountErr } = await sb.from("profiles").select("id", { count: "exact", head: true });
  assertNoError(profCountErr, "initDatabase.profiles.count");
  if ((profileCount ?? 0) === 0) {
    const profiles = [
      {
        id: "conservador",
        name: "Conservador",
        description: "Exige conflu\xEAncia elevada (85+), risco di\xE1rio reduzido e menor exposi\xE7\xE3o simult\xE2nea.",
        isSystem: true,
        updatedAt: now,
        riskConfig: {
          ...defaultRisk,
          defaultLot: 0.01,
          dailyStopLossMoney: 15,
          dailyTakeProfitMoney: 30,
          maxDailyTrades: 5,
          maxConsecutiveLosses: 2,
          maxRiskPerTradePct: 1,
          maxSimultaneousPositions: 2,
          minAiScore: 85,
          primaryTimeframe: "H1",
          confirmationTimeframe: "H4",
          trailingStopPips: 12,
          breakEvenPips: 10
        }
      },
      {
        id: "moderado",
        name: "Moderado",
        description: "Equil\xEDbrio entre frequ\xEAncia de sinais e prote\xE7\xE3o de capital com pontua\xE7\xE3o m\xEDnima 80/100.",
        isSystem: true,
        updatedAt: now,
        riskConfig: defaultRisk
      },
      {
        id: "agressivo",
        name: "Agressivo",
        description: "Maior exposi\xE7\xE3o e cad\xEAncia operacional em M5/M15 com metas ampliadas e trailing din\xE2mico.",
        isSystem: true,
        updatedAt: now,
        riskConfig: {
          ...defaultRisk,
          defaultLot: 0.03,
          dailyStopLossMoney: 60,
          dailyTakeProfitMoney: 140,
          maxDailyTrades: 18,
          maxConsecutiveLosses: 4,
          maxRiskPerTradePct: 3,
          maxSimultaneousPositions: 5,
          minAiScore: 72,
          primaryTimeframe: "M5",
          confirmationTimeframe: "M15",
          defaultSlPips: 15,
          defaultTpPips: 35,
          trailingStopPips: 10,
          breakEvenPips: 8
        }
      }
    ];
    const { error } = await sb.from("profiles").insert(
      profiles.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        config_json: p.riskConfig,
        is_system: p.isSystem,
        updated_at: now
      }))
    );
    assertNoError(error, "initDatabase.profiles.insert");
  }
}
function categorizeSymbol(rawSymbol, brokerPath = "") {
  const s = rawSymbol.toUpperCase();
  const p = brokerPath.toUpperCase();
  if (p.includes("CRYPTO") || /(BTC|ETH|LTC|XRP|SOL|ADA|BNB|DOGE|AVAX|DOT)/.test(s)) {
    return "CRYPTO";
  }
  if (p.includes("METAL") || /(XAU|XAG|XPT|XPD|GOLD|SILVER)/.test(s)) {
    return "METALS";
  }
  if (p.includes("IND") || /(US30|NAS100|SPX500|GER40|DE40|UK100|HK50|WIN|IND)/.test(s)) {
    return "INDICES";
  }
  if (p.includes("FOREX") || /^(EUR|GBP|USD|JPY|AUD|CAD|CHF|NZD){2}/.test(s.replace(/[^A-Z]/g, "").slice(0, 6))) {
    return "FOREX";
  }
  return "OTHER";
}
async function getAuthConfig() {
  const sb = getSupabase();
  const { data, error } = await sb.from("auth_config").select("admin_hash, admin_salt, mt5_bridge_token, claimed_at").eq("id", 1).single();
  assertNoError(error, "getAuthConfig");
  return data;
}
async function claimAuthPasscode(hash, salt, claimedAt) {
  const sb = getSupabase();
  const { data, error } = await sb.from("auth_config").update({ admin_hash: hash, admin_salt: salt, claimed_at: claimedAt }).eq("id", 1).is("admin_hash", null).select("id");
  assertNoError(error, "claimAuthPasscode");
  return Array.isArray(data) && data.length > 0;
}
async function updateBridgeToken(nextToken) {
  const sb = getSupabase();
  const { error } = await sb.from("auth_config").update({ mt5_bridge_token: nextToken }).eq("id", 1);
  assertNoError(error, "updateBridgeToken");
}
async function getAppState() {
  const sb = getSupabase();
  const { data, error } = await sb.from("app_state").select("*").eq("id", 1).single();
  assertNoError(error, "getAppState");
  const row = data;
  return {
    aiStatus: row.ai_status,
    aiStatusReason: row.ai_status_reason,
    executionMode: row.execution_mode,
    realModeConfirmed: Boolean(row.real_mode_confirmed),
    activeProfileName: row.active_profile_name,
    dailyLockDate: row.daily_lock_date
  };
}
async function updateAppState(patch) {
  const sb = getSupabase();
  const current = await getAppState();
  const next = { ...current, ...patch };
  const { error } = await sb.from("app_state").update({
    ai_status: next.aiStatus,
    ai_status_reason: next.aiStatusReason,
    execution_mode: next.executionMode,
    real_mode_confirmed: next.realModeConfirmed,
    active_profile_name: next.activeProfileName,
    daily_lock_date: next.dailyLockDate,
    updated_at: (/* @__PURE__ */ new Date()).toISOString()
  }).eq("id", 1);
  assertNoError(error, "updateAppState");
}
async function getRiskConfig() {
  const sb = getSupabase();
  const { data, error } = await sb.from("risk_config").select("config_json").eq("id", 1).single();
  assertNoError(error, "getRiskConfig");
  return parseJsonField(data.config_json);
}
async function saveRiskConfig(config) {
  const sb = getSupabase();
  const { error } = await sb.from("risk_config").update({ config_json: config, updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", 1);
  assertNoError(error, "saveRiskConfig");
}
async function getStrategies() {
  const sb = getSupabase();
  const { data, error } = await sb.from("strategies").select("config_json").order("id", { ascending: true });
  assertNoError(error, "getStrategies");
  return (data || []).map((r) => parseJsonField(r.config_json));
}
async function saveStrategy(strategy) {
  const sb = getSupabase();
  const { error } = await sb.from("strategies").upsert(
    {
      id: strategy.id,
      config_json: strategy,
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    },
    { onConflict: "id" }
  );
  assertNoError(error, "saveStrategy");
}
async function getProfiles() {
  const sb = getSupabase();
  const { data, error } = await sb.from("profiles").select("*").order("is_system", { ascending: false }).order("name", { ascending: true });
  assertNoError(error, "getProfiles");
  return (data || []).map((r) => {
    const row = r;
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      riskConfig: parseJsonField(row.config_json),
      isSystem: Boolean(row.is_system),
      updatedAt: row.updated_at
    };
  });
}
async function saveProfile(profile) {
  const sb = getSupabase();
  const { error } = await sb.from("profiles").upsert(
    {
      id: profile.id,
      name: profile.name,
      description: profile.description,
      config_json: profile.riskConfig,
      is_system: profile.isSystem,
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    },
    { onConflict: "id" }
  );
  assertNoError(error, "saveProfile");
}
async function getSymbols() {
  const sb = getSupabase();
  const { data, error } = await sb.from("symbols").select("*").order("is_favorite", { ascending: false }).order("category", { ascending: true }).order("symbol", { ascending: true });
  assertNoError(error, "getSymbols");
  return (data || []).map((r) => {
    const row = r;
    return {
      symbol: String(row.symbol),
      baseSymbol: String(row.base_symbol),
      category: String(row.category),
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
      trend: String(row.trend),
      volume: Number(row.volume),
      volumeSource: String(row.volume_source),
      volatility: Number(row.volatility),
      signal: String(row.signal),
      aiScore: Number(row.ai_score),
      analysisStatus: String(row.analysis_status),
      isFavorite: Boolean(row.is_favorite),
      aiEnabled: Boolean(row.ai_enabled),
      customLot: row.custom_lot === null || row.custom_lot === void 0 ? null : Number(row.custom_lot),
      updatedAt: String(row.updated_at)
    };
  });
}
async function upsertSymbol(s) {
  const sb = getSupabase();
  const { error } = await sb.from("symbols").upsert(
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
      updated_at: s.updatedAt
    },
    { onConflict: "symbol" }
  );
  assertNoError(error, "upsertSymbol");
}
async function updateSymbolPreferences(symbol, patch) {
  const sb = getSupabase();
  const { data: existing, error: selErr } = await sb.from("symbols").select("is_favorite, ai_enabled, custom_lot").eq("symbol", symbol).maybeSingle();
  assertNoError(selErr, "updateSymbolPreferences.select");
  if (!existing) return;
  const row = existing;
  const { error } = await sb.from("symbols").update({
    is_favorite: patch.isFavorite !== void 0 ? patch.isFavorite : row.is_favorite,
    ai_enabled: patch.aiEnabled !== void 0 ? patch.aiEnabled : row.ai_enabled,
    custom_lot: patch.customLot !== void 0 ? patch.customLot : row.custom_lot
  }).eq("symbol", symbol);
  assertNoError(error, "updateSymbolPreferences.update");
}
async function bulkUpdateSymbolsAi(aiEnabled) {
  const sb = getSupabase();
  const { error } = await sb.from("symbols").update({ ai_enabled: aiEnabled }).not("description", "ilike", "%(Simula\xE7\xE3o)%");
  assertNoError(error, "bulkUpdateSymbolsAi");
}
async function getOpenPositions(mode) {
  const sb = getSupabase();
  let query = sb.from("open_positions").select("*").order("open_time", { ascending: false });
  if (mode) {
    query = query.eq("mode", mode);
  }
  const { data, error } = await query;
  assertNoError(error, "getOpenPositions");
  return (data || []).map((r) => {
    const row = r;
    return {
      ticket: String(row.ticket),
      symbol: String(row.symbol),
      direction: String(row.direction),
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
      mode: String(row.mode),
      confirmedByMt5: Boolean(row.confirmed_by_mt5)
    };
  });
}
async function upsertOpenPosition(pos) {
  const sb = getSupabase();
  const { error } = await sb.from("open_positions").upsert(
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
      confirmed_by_mt5: pos.confirmedByMt5
    },
    { onConflict: "ticket" }
  );
  assertNoError(error, "upsertOpenPosition");
}
async function deleteOpenPosition(ticket) {
  const sb = getSupabase();
  const { error } = await sb.from("open_positions").delete().eq("ticket", ticket);
  assertNoError(error, "deleteOpenPosition");
}
async function getTradeHistory(limit = 200) {
  const sb = getSupabase();
  const { data, error } = await sb.from("trade_history").select("*").order("close_time", { ascending: false }).limit(limit);
  assertNoError(error, "getTradeHistory");
  return (data || []).map((r) => {
    const row = r;
    return {
      id: String(row.id),
      ticket: String(row.ticket),
      symbol: String(row.symbol),
      direction: String(row.direction),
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
      outcome: String(row.outcome),
      mode: String(row.mode)
    };
  });
}
async function insertClosedTrade(trade) {
  const sb = getSupabase();
  const { error } = await sb.from("trade_history").upsert(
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
      mode: trade.mode
    },
    { onConflict: "id", ignoreDuplicates: true }
  );
  assertNoError(error, "insertClosedTrade");
}
async function getAiLogs(limit = 120) {
  const sb = getSupabase();
  const { data, error } = await sb.from("ai_decision_logs").select("*").order("timestamp", { ascending: false }).limit(limit);
  assertNoError(error, "getAiLogs");
  return (data || []).map((r) => {
    const row = r;
    return {
      id: String(row.id),
      timestamp: String(row.timestamp),
      symbol: String(row.symbol),
      direction: String(row.direction),
      score: Number(row.score),
      action: String(row.action),
      reason: String(row.reason),
      mode: String(row.mode),
      breakdown: parseJsonField(row.breakdown_json)
    };
  });
}
async function insertAiLog(log) {
  const sb = getSupabase();
  const { error } = await sb.from("ai_decision_logs").insert({
    id: log.id,
    timestamp: log.timestamp,
    symbol: log.symbol,
    direction: log.direction,
    score: log.score,
    action: log.action,
    reason: log.reason,
    mode: log.mode,
    breakdown_json: log.breakdown
  });
  assertNoError(error, "insertAiLog");
}
async function hasPendingMt5OrderForSymbol(symbol) {
  const sb = getSupabase();
  const { data, error } = await sb.from("pending_mt5_orders").select("id").eq("symbol", symbol).eq("status", "PENDING_EA").limit(1).maybeSingle();
  assertNoError(error, "hasPendingMt5OrderForSymbol");
  return Boolean(data);
}
async function insertPendingMt5Order(order) {
  const sb = getSupabase();
  const { error } = await sb.from("pending_mt5_orders").insert({
    ...order,
    status: order.status ?? "PENDING_EA"
  });
  assertNoError(error, "insertPendingMt5Order");
}
async function getPendingMt5Orders(limit = 10) {
  const sb = getSupabase();
  const { data, error } = await sb.from("pending_mt5_orders").select("*").eq("status", "PENDING_EA").order("created_at", { ascending: true }).limit(limit);
  assertNoError(error, "getPendingMt5Orders");
  return data || [];
}
async function getPendingMt5OrderById(id) {
  const sb = getSupabase();
  const { data, error } = await sb.from("pending_mt5_orders").select("*").eq("id", id).maybeSingle();
  assertNoError(error, "getPendingMt5OrderById");
  return data ?? null;
}
async function updatePendingMt5OrderStatus(id, status, retcode, message) {
  const sb = getSupabase();
  const { error } = await sb.from("pending_mt5_orders").update({
    status,
    mt5_retcode: retcode,
    mt5_message: message,
    updated_at: (/* @__PURE__ */ new Date()).toISOString()
  }).eq("id", id);
  assertNoError(error, "updatePendingMt5OrderStatus");
}
async function upsertSymbolsBatch(symbols) {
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
    updated_at: s.updatedAt
  }));
  const { error } = await sb.from("symbols").upsert(rows, { onConflict: "symbol" });
  assertNoError(error, "upsertSymbolsBatch");
}
var DEFAULT_RUNTIME_ACCOUNT = {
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
  brokerName: "Aguardando EA MetaTrader 5",
  accountNumber: "\u2014",
  currency: "USD",
  leverage: 0,
  tradeAllowed: false,
  mt5TradeMode: "UNKNOWN",
  lastHeartbeatAt: null
};
async function getMt5Runtime() {
  const sb = getSupabase();
  const { data, error } = await sb.from("mt5_runtime").select("*").eq("id", 1).maybeSingle();
  assertNoError(error, "getMt5Runtime");
  if (!data) {
    return {
      account: { ...DEFAULT_RUNTIME_ACCOUNT },
      enteredRegions: [],
      bridgeStatus: "NO_REQUEST_YET",
      bridgeNote: "Nenhuma requisi\xE7\xE3o do EA MT5 chegou a este servidor ainda.",
      lastBridgeAttemptAt: null
    };
  }
  const row = data;
  return {
    account: parseJsonField(row.account_json),
    enteredRegions: parseJsonField(row.entered_regions) || [],
    bridgeStatus: String(row.bridge_status || "NO_REQUEST_YET"),
    bridgeNote: String(row.bridge_note || ""),
    lastBridgeAttemptAt: row.last_bridge_attempt_at ? String(row.last_bridge_attempt_at) : null
  };
}
async function saveMt5Runtime(patch) {
  const current = await getMt5Runtime();
  const next = {
    account: patch.account ?? current.account,
    enteredRegions: patch.enteredRegions ?? current.enteredRegions,
    bridgeStatus: patch.bridgeStatus ?? current.bridgeStatus,
    bridgeNote: patch.bridgeNote ?? current.bridgeNote,
    lastBridgeAttemptAt: patch.lastBridgeAttemptAt !== void 0 ? patch.lastBridgeAttemptAt : current.lastBridgeAttemptAt
  };
  const sb = getSupabase();
  const { error } = await sb.from("mt5_runtime").upsert(
    {
      id: 1,
      account_json: next.account,
      entered_regions: next.enteredRegions,
      bridge_status: next.bridgeStatus,
      bridge_note: next.bridgeNote,
      last_bridge_attempt_at: next.lastBridgeAttemptAt,
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    },
    { onConflict: "id" }
  );
  assertNoError(error, "saveMt5Runtime");
}
async function upsertSymbolCandlesBatch(items) {
  if (items.length === 0) return;
  const sb = getSupabase();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const rows = items.map((item) => {
    const row = {
      symbol: item.symbol,
      updated_at: now
    };
    if (item.candles !== void 0) {
      row.candles_json = item.candles;
    }
    if (item.confluence !== void 0) {
      row.confluence_json = item.confluence;
    }
    return row;
  });
  const { error } = await sb.from("symbol_candles").upsert(rows, { onConflict: "symbol" });
  assertNoError(error, "upsertSymbolCandlesBatch");
}
async function getSymbolCandles(symbol) {
  const sb = getSupabase();
  const { data, error } = await sb.from("symbol_candles").select("candles_json, confluence_json").eq("symbol", symbol).maybeSingle();
  assertNoError(error, "getSymbolCandles");
  if (!data) return { candles: [], confluence: null };
  const row = data;
  return {
    candles: parseJsonField(row.candles_json) || [],
    confluence: row.confluence_json ? parseJsonField(row.confluence_json) : null
  };
}
async function getAllSymbolCandles() {
  const sb = getSupabase();
  const { data, error } = await sb.from("symbol_candles").select("symbol, candles_json, confluence_json");
  assertNoError(error, "getAllSymbolCandles");
  const candlesMap = /* @__PURE__ */ new Map();
  const confluencesMap = {};
  for (const r of data || []) {
    const row = r;
    const candles = parseJsonField(row.candles_json) || [];
    if (candles.length > 0) {
      candlesMap.set(row.symbol, candles);
    }
    if (row.confluence_json) {
      confluencesMap[row.symbol] = parseJsonField(row.confluence_json);
    }
  }
  return { candlesMap, confluencesMap };
}

// server/auth.ts
var SESSION_SECRET = process.env.SESSION_SECRET || crypto2.createHash("sha256").update(`xtrader_session_${process.env.SUPABASE_SERVICE_ROLE_KEY || "local_dev_secret"}`).digest("hex");
var SESSION_TTL_MS = 1e3 * 60 * 60 * 12;
function getEnvPasscode() {
  const raw = (process.env.MT5_OPERATOR_PASSCODE || "").trim();
  const lower = raw.toLowerCase();
  if (!raw || raw === '""' || raw === "''" || raw.startsWith("MY_") || lower === "undefined" || lower === "null" || lower === "none" || lower.includes("placeholder") || lower.includes("changeme")) {
    return "";
  }
  return raw;
}
async function isAuthConfigured() {
  const envPass = getEnvPasscode();
  if (envPass.length > 0) {
    return { configured: true, usesEnvPasscode: true };
  }
  const row = await getAuthConfig();
  return { configured: Boolean(row.admin_hash && row.admin_salt), usesEnvPasscode: false };
}
async function claimFirstRunPasscode(passcode) {
  const envPass = getEnvPasscode();
  if (envPass.length > 0) {
    return { ok: false, error: "A senha de acesso j\xE1 \xE9 gerenciada por vari\xE1vel de ambiente no servidor." };
  }
  if (!passcode || passcode.length < 6) {
    return { ok: false, error: "A senha deve possuir no m\xEDnimo 6 caracteres." };
  }
  const row = await getAuthConfig();
  if (row.admin_hash) {
    return { ok: false, error: "A conta de operador j\xE1 foi configurada anteriormente." };
  }
  const salt = crypto2.randomBytes(16).toString("hex");
  const hash = crypto2.scryptSync(passcode, salt, 64).toString("hex");
  const claimed = await claimAuthPasscode(hash, salt, (/* @__PURE__ */ new Date()).toISOString());
  if (!claimed) {
    return { ok: false, error: "Configura\xE7\xE3o inicial j\xE1 conclu\xEDda." };
  }
  return { ok: true };
}
async function verifyOperatorPasscode(passcode) {
  const envPass = getEnvPasscode();
  if (envPass.length > 0) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPass);
    return a.length === b.length && crypto2.timingSafeEqual(a, b);
  }
  const row = await getAuthConfig();
  if (!row.admin_hash || !row.admin_salt) {
    return false;
  }
  const derived = crypto2.scryptSync(passcode, row.admin_salt, 64);
  const stored = Buffer.from(row.admin_hash, "hex");
  return derived.length === stored.length && crypto2.timingSafeEqual(derived, stored);
}
function issueSessionToken() {
  const payload = JSON.stringify({
    sub: "operator",
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
    jti: crypto2.randomBytes(12).toString("hex")
  });
  const encoded = Buffer.from(payload).toString("base64url");
  const sig = crypto2.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}
function verifySessionToken(token) {
  if (!token || !token.includes(".")) return false;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return false;
  const expectedSig = crypto2.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto2.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return typeof parsed.exp === "number" && parsed.exp > Date.now();
  } catch {
    return false;
  }
}
function requireOperatorAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!verifySessionToken(token)) {
    res.status(401).json({ error: "Sess\xE3o n\xE3o autenticada ou expirada." });
    return;
  }
  next();
}
async function getBridgeToken() {
  const row = await getAuthConfig();
  return row.mt5_bridge_token;
}
async function rotateBridgeToken() {
  const nextToken = `mt5_${crypto2.randomBytes(24).toString("hex")}`;
  await updateBridgeToken(nextToken);
  return nextToken;
}
async function verifyMt5BridgeToken(token) {
  if (!token) return false;
  const stored = await getBridgeToken();
  const a = Buffer.from(token.trim());
  const b = Buffer.from(stored);
  return a.length === b.length && crypto2.timingSafeEqual(a, b);
}
async function requireMt5BridgeAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const headerToken = typeof req.headers["x-mt5-token"] === "string" ? req.headers["x-mt5-token"] : "";
  if (!await verifyMt5BridgeToken(bearer || headerToken)) {
    res.status(401).json({ error: "Token de ponte MT5 inv\xE1lido ou ausente." });
    return;
  }
  next();
}

// server/indicators.ts
function getVolumeArray(candles) {
  const hasReal = candles.some((c) => c.realVolume > 0);
  if (hasReal) {
    return {
      volumes: candles.map((c) => c.realVolume),
      source: "REAL_VOLUME"
    };
  }
  return {
    volumes: candles.map((c) => c.tickVolume),
    source: "TICK_VOLUME"
  };
}
function sma(values, period) {
  const out = new Array(values.length).fill(NaN);
  if (period <= 0 || values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}
function ema(values, period) {
  const out = new Array(values.length).fill(NaN);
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
function rsi(closes, period = 14) {
  const out = new Array(closes.length).fill(NaN);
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
function macd(closes, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
  const fast = ema(closes, fastPeriod);
  const slow = ema(closes, slowPeriod);
  const macdLine = closes.map(
    (_, i) => Number.isFinite(fast[i]) && Number.isFinite(slow[i]) ? fast[i] - slow[i] : NaN
  );
  const validStart = macdLine.findIndex((v) => Number.isFinite(v));
  const signalLine = new Array(closes.length).fill(NaN);
  if (validStart !== -1) {
    const sub = macdLine.slice(validStart);
    const sigSub = ema(sub, signalPeriod);
    for (let i = 0; i < sigSub.length; i++) {
      signalLine[validStart + i] = sigSub[i];
    }
  }
  const histogram = macdLine.map(
    (m, i) => Number.isFinite(m) && Number.isFinite(signalLine[i]) ? m - signalLine[i] : NaN
  );
  return { macdLine, signalLine, histogram };
}
function atr(candles, period = 14) {
  const out = new Array(candles.length).fill(NaN);
  if (candles.length <= period) return out;
  const trs = [candles[0].high - candles[0].low];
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
function bollingerBands(closes, period = 20, stdDevMult = 2) {
  const middle = sma(closes, period);
  const upper = new Array(closes.length).fill(NaN);
  const lower = new Array(closes.length).fill(NaN);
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
function vwap(candles) {
  const { volumes } = getVolumeArray(candles);
  const out = new Array(candles.length).fill(NaN);
  let cumPV = 0;
  let cumV = 0;
  let lastDay = "";
  for (let i = 0; i < candles.length; i++) {
    const day = new Date(candles[i].time * 1e3).toISOString().slice(0, 10);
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
function adx(candles, period = 14) {
  const len = candles.length;
  const adxArr = new Array(len).fill(NaN);
  const plusDI = new Array(len).fill(NaN);
  const minusDI = new Array(len).fill(NaN);
  if (len < period * 2 + 2) return { adx: adxArr, plusDI, minusDI };
  const tr = new Array(len).fill(0);
  const pdm = new Array(len).fill(0);
  const mdm = new Array(len).fill(0);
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
  const dxArr = new Array(len).fill(NaN);
  for (let i = period; i < len; i++) {
    if (i > period) {
      smoothTR = smoothTR - smoothTR / period + tr[i];
      smoothPDM = smoothPDM - smoothPDM / period + pdm[i];
      smoothMDM = smoothMDM - smoothMDM / period + mdm[i];
    }
    const pdi = smoothTR > 0 ? smoothPDM / smoothTR * 100 : 0;
    const mdi = smoothTR > 0 ? smoothMDM / smoothTR * 100 : 0;
    plusDI[i] = pdi;
    minusDI[i] = mdi;
    const denom = pdi + mdi;
    dxArr[i] = denom > 0 ? Math.abs(pdi - mdi) / denom * 100 : 0;
  }
  let dxSum = 0;
  for (let i = period; i < period * 2; i++) dxSum += dxArr[i] || 0;
  adxArr[period * 2 - 1] = dxSum / period;
  for (let i = period * 2; i < len; i++) {
    adxArr[i] = (adxArr[i - 1] * (period - 1) + (dxArr[i] || 0)) / period;
  }
  return { adx: adxArr, plusDI, minusDI };
}

// server/aiEngine.ts
function evaluateFimathe(candles, cfg, atrVal) {
  if (!cfg.enabled) {
    return {
      strategyId: "FIMATHE",
      strategyName: cfg.name,
      enabled: false,
      status: "DISABLED",
      direction: "NONE",
      scoreContribution: 0,
      details: "Estrat\xE9gia desativada pelo usu\xE1rio."
    };
  }
  const lookback = Math.max(10, Number(cfg.params.rangeLookbackBars ?? 24));
  if (candles.length < lookback + 6) {
    return {
      strategyId: "FIMATHE",
      strategyName: cfg.name,
      enabled: true,
      status: "NEUTRAL",
      direction: "NONE",
      scoreContribution: 0,
      details: "Hist\xF3rico insuficiente para mapear canal Fimathe."
    };
  }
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
  const recentRetestUp = candles.slice(-4, -1).some((c) => c.high > rangeHigh && c.low <= rangeHigh + rangeHeight * 0.25);
  if (last.close > rangeHigh && last.close > last.open) {
    if (upperWickRatio > maxWickRatio) {
      return {
        strategyId: "FIMATHE",
        strategyName: cfg.name,
        enabled: true,
        status: "NEUTRAL",
        direction: "NONE",
        scoreContribution: Math.round(cfg.weight * 0.2),
        details: `Poss\xEDvel falsa ruptura superior acima de ${rangeHigh.toFixed(5)} (pavio de rejei\xE7\xE3o ${(upperWickRatio * 100).toFixed(0)}%).`
      };
    }
    const bonus = recentRetestUp || prev.low <= rangeHigh + atrVal * 0.35 ? 1 : 0.78;
    return {
      strategyId: "FIMATHE",
      strategyName: cfg.name,
      enabled: true,
      status: "CONFIRMED",
      direction: "BUY",
      scoreContribution: Math.round(cfg.weight * bonus),
      details: recentRetestUp ? `Rompimento e reteste confirmado do canal Fimathe (${rangeLow.toFixed(5)} \u2013 ${rangeHigh.toFixed(5)}).` : `Rompimento de continuidade acima da m\xE1xima do canal (${rangeHigh.toFixed(5)}).`,
      indicators: { rangeHigh: Number(rangeHigh.toFixed(5)), rangeLow: Number(rangeLow.toFixed(5)) }
    };
  }
  const recentRetestDown = candles.slice(-4, -1).some((c) => c.low < rangeLow && c.high >= rangeLow - rangeHeight * 0.25);
  if (last.close < rangeLow && last.close < last.open) {
    if (lowerWickRatio > maxWickRatio) {
      return {
        strategyId: "FIMATHE",
        strategyName: cfg.name,
        enabled: true,
        status: "NEUTRAL",
        direction: "NONE",
        scoreContribution: Math.round(cfg.weight * 0.2),
        details: `Poss\xEDvel falsa ruptura inferior abaixo de ${rangeLow.toFixed(5)} (rejei\xE7\xE3o compradora).`
      };
    }
    const bonus = recentRetestDown || prev.high >= rangeLow - atrVal * 0.35 ? 1 : 0.78;
    return {
      strategyId: "FIMATHE",
      strategyName: cfg.name,
      enabled: true,
      status: "CONFIRMED",
      direction: "SELL",
      scoreContribution: Math.round(cfg.weight * bonus),
      details: recentRetestDown ? `Rompimento e reteste vendedor do canal Fimathe (${rangeLow.toFixed(5)} \u2013 ${rangeHigh.toFixed(5)}).` : `Rompimento de continuidade abaixo da m\xEDnima do canal (${rangeLow.toFixed(5)}).`,
      indicators: { rangeHigh: Number(rangeHigh.toFixed(5)), rangeLow: Number(rangeLow.toFixed(5)) }
    };
  }
  return {
    strategyId: "FIMATHE",
    strategyName: cfg.name,
    enabled: true,
    status: "NEUTRAL",
    direction: "NONE",
    scoreContribution: Math.round(cfg.weight * 0.25),
    details: `Pre\xE7o consolidado dentro do canal Fimathe (${rangeLow.toFixed(5)} \u2013 ${rangeHigh.toFixed(5)}).`,
    indicators: { rangeHigh: Number(rangeHigh.toFixed(5)), rangeLow: Number(rangeLow.toFixed(5)) }
  };
}
function evaluateVolumeOrderFlow(candles, cfg) {
  if (!cfg.enabled) {
    return {
      strategyId: "VOLUME_ORDER_FLOW",
      strategyName: cfg.name,
      enabled: false,
      status: "DISABLED",
      direction: "NONE",
      scoreContribution: 0,
      details: "Estrat\xE9gia desativada pelo usu\xE1rio."
    };
  }
  const { volumes, source } = getVolumeArray(candles);
  const maPeriod = Number(cfg.params.volumeMaPeriod ?? 20);
  const volMa = sma(volumes, maPeriod);
  const idx = candles.length - 1;
  const avgVol = volMa[idx];
  if (!Number.isFinite(avgVol) || avgVol <= 0) {
    return {
      strategyId: "VOLUME_ORDER_FLOW",
      strategyName: cfg.name,
      enabled: true,
      status: "NEUTRAL",
      direction: "NONE",
      scoreContribution: 0,
      details: "Aguardando base hist\xF3rica de volume."
    };
  }
  const curVol = volumes[idx];
  const rvol = curVol / avgVol;
  const c = candles[idx];
  const candleRange = Math.max(c.high - c.low, 1e-9);
  const buyPressurePct = (c.close - c.low) / candleRange * 100;
  const sellPressurePct = 100 - buyPressurePct;
  const bodyRatio = Math.abs(c.close - c.open) / candleRange;
  const spikeThreshold = Number(cfg.params.abnormalSpikeMultiplier ?? 1.8);
  const sourceLabel = source === "REAL_VOLUME" ? "Volume Real" : "Volume de Ticks";
  if (rvol >= spikeThreshold && bodyRatio < 0.25) {
    const dir = buyPressurePct >= 60 ? "BUY" : sellPressurePct >= 60 ? "SELL" : "BUY";
    return {
      strategyId: "VOLUME_ORDER_FLOW",
      strategyName: cfg.name,
      enabled: true,
      status: "CONFIRMED",
      direction: dir,
      scoreContribution: Math.round(cfg.weight * 0.85),
      details: `Absor\xE7\xE3o detectada (${sourceLabel}, RVOL ${rvol.toFixed(2)}x) com defesa institucional ${dir === "BUY" ? "compradora" : "vendedora"}.`,
      indicators: { rvol: Number(rvol.toFixed(2)), source: sourceLabel, buyPressure: Math.round(buyPressurePct) }
    };
  }
  if (rvol >= cfg.volumeFilterMultiplier) {
    if (c.close > c.open && buyPressurePct >= 62) {
      return {
        strategyId: "VOLUME_ORDER_FLOW",
        strategyName: cfg.name,
        enabled: true,
        status: "CONFIRMED",
        direction: "BUY",
        scoreContribution: Math.round(cfg.weight * (rvol >= spikeThreshold ? 1 : 0.85)),
        details: `Press\xE3o compradora dominante (${buyPressurePct.toFixed(0)}%) com RVOL ${rvol.toFixed(2)}x via ${sourceLabel}.`,
        indicators: { rvol: Number(rvol.toFixed(2)), source: sourceLabel, buyPressure: Math.round(buyPressurePct) }
      };
    }
    if (c.close < c.open && sellPressurePct >= 62) {
      return {
        strategyId: "VOLUME_ORDER_FLOW",
        strategyName: cfg.name,
        enabled: true,
        status: "CONFIRMED",
        direction: "SELL",
        scoreContribution: Math.round(cfg.weight * (rvol >= spikeThreshold ? 1 : 0.85)),
        details: `Press\xE3o vendedora dominante (${sellPressurePct.toFixed(0)}%) com RVOL ${rvol.toFixed(2)}x via ${sourceLabel}.`,
        indicators: { rvol: Number(rvol.toFixed(2)), source: sourceLabel, sellPressure: Math.round(sellPressurePct) }
      };
    }
  }
  return {
    strategyId: "VOLUME_ORDER_FLOW",
    strategyName: cfg.name,
    enabled: true,
    status: "NEUTRAL",
    direction: "NONE",
    scoreContribution: Math.round(cfg.weight * 0.3),
    details: `Fluxo equilibrado (${sourceLabel}, RVOL ${rvol.toFixed(2)}x).`,
    indicators: { rvol: Number(rvol.toFixed(2)), source: sourceLabel }
  };
}
function evaluatePriceAction(candles, cfg) {
  if (!cfg.enabled) {
    return {
      strategyId: "PRICE_ACTION",
      strategyName: cfg.name,
      enabled: false,
      status: "DISABLED",
      direction: "NONE",
      scoreContribution: 0,
      details: "Estrat\xE9gia desativada pelo usu\xE1rio."
    };
  }
  if (candles.length < 15) {
    return {
      strategyId: "PRICE_ACTION",
      strategyName: cfg.name,
      enabled: true,
      status: "NEUTRAL",
      direction: "NONE",
      scoreContribution: 0,
      details: "Aguardando candles para leitura de Price Action."
    };
  }
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const lastBody = Math.abs(last.close - last.open);
  const prevBody = Math.abs(prev.close - prev.open);
  const lastRange = Math.max(last.high - last.low, 1e-9);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const upperWick = last.high - Math.max(last.open, last.close);
  const pinMult = Number(cfg.params.pinBarWickMultiplier ?? 2);
  const dojiMax = Number(cfg.params.dojiMaxBodyRatio ?? 0.15);
  const recent = candles.slice(-20, -1);
  const srHigh = Math.max(...recent.map((c) => c.high));
  const srLow = Math.min(...recent.map((c) => c.low));
  if (prev.close < prev.open && last.close > last.open && last.close >= prev.open && last.open <= prev.close && lastBody > prevBody) {
    return {
      strategyId: "PRICE_ACTION",
      strategyName: cfg.name,
      enabled: true,
      status: "CONFIRMED",
      direction: "BUY",
      scoreContribution: cfg.weight,
      details: "Engolfo de Alta confirmado com for\xE7a compradora sobre estrutura anterior.",
      indicators: { pattern: "Engolfo de Alta", support: Number(srLow.toFixed(5)) }
    };
  }
  if (prev.close > prev.open && last.close < last.open && last.open >= prev.close && last.close <= prev.open && lastBody > prevBody) {
    return {
      strategyId: "PRICE_ACTION",
      strategyName: cfg.name,
      enabled: true,
      status: "CONFIRMED",
      direction: "SELL",
      scoreContribution: cfg.weight,
      details: "Engolfo de Baixa confirmado com rejei\xE7\xE3o da m\xE1xima.",
      indicators: { pattern: "Engolfo de Baixa", resistance: Number(srHigh.toFixed(5)) }
    };
  }
  if (lowerWick >= Math.max(lastBody, lastRange * 0.08) * pinMult && upperWick < lowerWick * 0.45) {
    return {
      strategyId: "PRICE_ACTION",
      strategyName: cfg.name,
      enabled: true,
      status: "CONFIRMED",
      direction: "BUY",
      scoreContribution: Math.round(cfg.weight * 0.9),
      details: "Pin Bar compradora rejeitando zona de suporte recente.",
      indicators: { pattern: "Pin Bar Alta" }
    };
  }
  if (upperWick >= Math.max(lastBody, lastRange * 0.08) * pinMult && lowerWick < upperWick * 0.45) {
    return {
      strategyId: "PRICE_ACTION",
      strategyName: cfg.name,
      enabled: true,
      status: "CONFIRMED",
      direction: "SELL",
      scoreContribution: Math.round(cfg.weight * 0.9),
      details: "Pin Bar vendedora rejeitando resist\xEAncia recente.",
      indicators: { pattern: "Pin Bar Baixa" }
    };
  }
  if (lastBody / lastRange <= dojiMax) {
    return {
      strategyId: "PRICE_ACTION",
      strategyName: cfg.name,
      enabled: true,
      status: "NEUTRAL",
      direction: "NONE",
      scoreContribution: Math.round(cfg.weight * 0.15),
      details: "Doji identificado \u2014 indecis\xE3o moment\xE2nea de mercado.",
      indicators: { pattern: "Doji" }
    };
  }
  if (last.close > srHigh) {
    return {
      strategyId: "PRICE_ACTION",
      strategyName: cfg.name,
      enabled: true,
      status: "CONFIRMED",
      direction: "BUY",
      scoreContribution: Math.round(cfg.weight * 0.8),
      details: `Rompimento de resist\xEAncia em ${srHigh.toFixed(5)} com topos ascendentes.`,
      indicators: { pattern: "Rompimento Alta" }
    };
  }
  if (last.close < srLow) {
    return {
      strategyId: "PRICE_ACTION",
      strategyName: cfg.name,
      enabled: true,
      status: "CONFIRMED",
      direction: "SELL",
      scoreContribution: Math.round(cfg.weight * 0.8),
      details: `Rompimento de suporte em ${srLow.toFixed(5)} com fundos descendentes.`,
      indicators: { pattern: "Rompimento Baixa" }
    };
  }
  return {
    strategyId: "PRICE_ACTION",
    strategyName: cfg.name,
    enabled: true,
    status: "NEUTRAL",
    direction: "NONE",
    scoreContribution: Math.round(cfg.weight * 0.3),
    details: "Sem padr\xE3o de gatilho de Price Action no candle atual."
  };
}
function evaluateSmc(candles, cfg, atrVal) {
  if (!cfg.enabled) {
    return {
      strategyId: "SMC",
      strategyName: cfg.name,
      enabled: false,
      status: "DISABLED",
      direction: "NONE",
      scoreContribution: 0,
      details: "Estrat\xE9gia desativada pelo usu\xE1rio."
    };
  }
  const obLookback = Math.max(15, Number(cfg.params.orderBlockLookback ?? 30));
  if (candles.length < obLookback + 5) {
    return {
      strategyId: "SMC",
      strategyName: cfg.name,
      enabled: true,
      status: "NEUTRAL",
      direction: "NONE",
      scoreContribution: 0,
      details: "Hist\xF3rico insuficiente para mapeamento de Order Blocks e FVG."
    };
  }
  const slice = candles.slice(-obLookback);
  const last = slice[slice.length - 1];
  const prior = slice.slice(0, -3);
  const swingHigh = Math.max(...prior.map((c) => c.high));
  const swingLow = Math.min(...prior.map((c) => c.low));
  let bullishFvg = false;
  let bearishFvg = false;
  for (let i = slice.length - 6; i < slice.length; i++) {
    if (i < 2) continue;
    const gapUp = slice[i].low - slice[i - 2].high;
    const gapDown = slice[i - 2].low - slice[i].high;
    if (gapUp > atrVal * 0.12) bullishFvg = true;
    if (gapDown > atrVal * 0.12) bearishFvg = true;
  }
  const prev2 = slice[slice.length - 2];
  const sweepLow = prev2.low < swingLow && prev2.close > swingLow || last.low < swingLow && last.close > swingLow;
  const sweepHigh = prev2.high > swingHigh && prev2.close < swingHigh || last.high > swingHigh && last.close < swingHigh;
  const bosUp = last.close > swingHigh;
  const bosDown = last.close < swingLow;
  if (bosUp || sweepLow && last.close > last.open) {
    const tags = [
      bosUp ? "BOS de Alta" : null,
      sweepLow ? "Liquidity Sweep em Fundo" : null,
      bullishFvg ? "FVG Comprador ativo" : null
    ].filter(Boolean);
    const mult = tags.length >= 2 ? 1 : 0.82;
    return {
      strategyId: "SMC",
      strategyName: cfg.name,
      enabled: true,
      status: "CONFIRMED",
      direction: "BUY",
      scoreContribution: Math.round(cfg.weight * mult),
      details: `${tags.join(" + ")} com mitiga\xE7\xE3o de zona de demanda.`,
      indicators: { structure: tags.join(", ") }
    };
  }
  if (bosDown || sweepHigh && last.close < last.open) {
    const tags = [
      bosDown ? "BOS de Baixa" : null,
      sweepHigh ? "Liquidity Sweep em Topo" : null,
      bearishFvg ? "FVG Vendedor ativo" : null
    ].filter(Boolean);
    const mult = tags.length >= 2 ? 1 : 0.82;
    return {
      strategyId: "SMC",
      strategyName: cfg.name,
      enabled: true,
      status: "CONFIRMED",
      direction: "SELL",
      scoreContribution: Math.round(cfg.weight * mult),
      details: `${tags.join(" + ")} com press\xE3o em zona de oferta.`,
      indicators: { structure: tags.join(", ") }
    };
  }
  return {
    strategyId: "SMC",
    strategyName: cfg.name,
    enabled: true,
    status: "NEUTRAL",
    direction: "NONE",
    scoreContribution: Math.round(cfg.weight * 0.25),
    details: "Estrutura institucional em acumula\xE7\xE3o entre pools de liquidez."
  };
}
function evaluateTechnicalIndicators(candles, cfg) {
  const closes = candles.map((c) => c.close);
  const atrArr = atr(candles, 14);
  const atrValue = Number.isFinite(atrArr[atrArr.length - 1]) ? atrArr[atrArr.length - 1] : Math.abs(candles[candles.length - 1].high - candles[candles.length - 1].low);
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
  const trend = Number.isFinite(eFast) && Number.isFinite(eSlow) ? eFast > eSlow && (!Number.isFinite(s50) || price >= s50) ? "BULLISH" : eFast < eSlow && (!Number.isFinite(s50) || price <= s50) ? "BEARISH" : "NEUTRAL" : "NEUTRAL";
  if (!cfg.enabled) {
    return {
      result: {
        strategyId: "TECHNICAL_INDICATORS",
        strategyName: cfg.name,
        enabled: false,
        status: "DISABLED",
        direction: "NONE",
        scoreContribution: 0,
        details: "Estrat\xE9gia desativada pelo usu\xE1rio."
      },
      trend,
      atrValue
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
        strategyId: "TECHNICAL_INDICATORS",
        strategyName: cfg.name,
        enabled: true,
        status: "CONFIRMED",
        direction: "BUY",
        scoreContribution: Math.round(cfg.weight * (strongTrend ? 1 : 0.85)),
        details: `RSI ${Number.isFinite(rsiVal) ? rsiVal.toFixed(1) : "-"}, EMA${emaFastPeriod}>EMA${emaSlowPeriod}, MACD positivo${strongTrend ? `, ADX ${adxVal.toFixed(1)}` : ""}.`,
        indicators: {
          rsi: Number.isFinite(rsiVal) ? Number(rsiVal.toFixed(1)) : "-",
          adx: Number.isFinite(adxVal) ? Number(adxVal.toFixed(1)) : "-",
          vwap: Number.isFinite(vwapVal) ? Number(vwapVal.toFixed(5)) : "-"
        }
      },
      trend,
      atrValue
    };
  }
  if (bearPoints >= 4 && bearPoints > bullPoints + 1.5) {
    return {
      result: {
        strategyId: "TECHNICAL_INDICATORS",
        strategyName: cfg.name,
        enabled: true,
        status: "CONFIRMED",
        direction: "SELL",
        scoreContribution: Math.round(cfg.weight * (strongTrend ? 1 : 0.85)),
        details: `RSI ${Number.isFinite(rsiVal) ? rsiVal.toFixed(1) : "-"}, EMA${emaFastPeriod}<EMA${emaSlowPeriod}, MACD negativo${strongTrend ? `, ADX ${adxVal.toFixed(1)}` : ""}.`,
        indicators: {
          rsi: Number.isFinite(rsiVal) ? Number(rsiVal.toFixed(1)) : "-",
          adx: Number.isFinite(adxVal) ? Number(adxVal.toFixed(1)) : "-",
          vwap: Number.isFinite(vwapVal) ? Number(vwapVal.toFixed(5)) : "-"
        }
      },
      trend,
      atrValue
    };
  }
  return {
    result: {
      strategyId: "TECHNICAL_INDICATORS",
      strategyName: cfg.name,
      enabled: true,
      status: "NEUTRAL",
      direction: "NONE",
      scoreContribution: Math.round(cfg.weight * 0.25),
      details: `Indicadores mistos (RSI ${Number.isFinite(rsiVal) ? rsiVal.toFixed(1) : "-"}, ADX ${Number.isFinite(adxVal) ? adxVal.toFixed(1) : "-"}).`,
      indicators: {
        rsi: Number.isFinite(rsiVal) ? Number(rsiVal.toFixed(1)) : "-",
        adx: Number.isFinite(adxVal) ? Number(adxVal.toFixed(1)) : "-"
      }
    },
    trend,
    atrValue
  };
}
function evaluateConfluence(symbol, timeframe, candles, strategies, riskConfig) {
  const { source } = getVolumeArray(candles);
  if (candles.length < 30) {
    return {
      symbol,
      timeframe,
      direction: "NONE",
      score: 0,
      trend: "NEUTRAL",
      volatilityState: "Sem dados suficientes",
      volumeSource: source,
      liquidityNote: "Aguardando s\xE9rie m\xEDnima de 30 candles.",
      checks: [],
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      regionKey: `${symbol}:NONE:0`,
      meetsMinimumScore: false
    };
  }
  const byId = new Map(strategies.map((s) => [s.id, s]));
  const techStrat = byId.get("TECHNICAL_INDICATORS");
  const fimatheStrat = byId.get("FIMATHE");
  const volStrat = byId.get("VOLUME_ORDER_FLOW");
  const paStrat = byId.get("PRICE_ACTION");
  const smcStrat = byId.get("SMC");
  const { result: techRes, trend, atrValue } = evaluateTechnicalIndicators(candles, techStrat);
  const fimatheRes = evaluateFimathe(candles, fimatheStrat, atrValue);
  const volRes = evaluateVolumeOrderFlow(candles, volStrat);
  const paRes = evaluatePriceAction(candles, paStrat);
  const smcRes = evaluateSmc(candles, smcStrat, atrValue);
  const checks = [fimatheRes, volRes, paRes, smcRes, techRes];
  let buyWeight = 0;
  let sellWeight = 0;
  let enabledMaxWeight = 0;
  for (const s of strategies) {
    if (s.enabled) enabledMaxWeight += s.weight;
  }
  for (const ch of checks) {
    if (!ch.enabled) continue;
    if (ch.direction === "BUY") buyWeight += ch.scoreContribution;
    else if (ch.direction === "SELL") sellWeight += ch.scoreContribution;
  }
  let dominant = "NONE";
  let rawScore = 0;
  if (buyWeight > sellWeight && buyWeight > 0) {
    dominant = "BUY";
    rawScore = buyWeight;
    for (const ch of checks) {
      if (ch.enabled && ch.direction === "SELL") {
        ch.status = "AGAINST";
        rawScore -= Math.round(ch.scoreContribution * 0.45);
      }
    }
  } else if (sellWeight > buyWeight && sellWeight > 0) {
    dominant = "SELL";
    rawScore = sellWeight;
    for (const ch of checks) {
      if (ch.enabled && ch.direction === "BUY") {
        ch.status = "AGAINST";
        rawScore -= Math.round(ch.scoreContribution * 0.45);
      }
    }
  }
  const normalizedScore = enabledMaxWeight > 0 ? Math.max(0, Math.min(100, Math.round(rawScore / enabledMaxWeight * 100))) : 0;
  const lastPrice = candles[candles.length - 1].close;
  const relAtr = lastPrice > 0 ? atrValue / lastPrice * 100 : 0;
  const volatilityState = relAtr > 0.25 ? `Alta (${relAtr.toFixed(3)}%)` : relAtr > 0.08 ? `Moderada (${relAtr.toFixed(3)}%)` : `Baixa (${relAtr.toFixed(3)}%)`;
  const bucketSize = Math.max(atrValue * 1.5, lastPrice * 5e-4);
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
    liquidityNote: smcRes.status === "CONFIRMED" ? smcRes.details : "Liquidez concentrada nos extremos do range recente.",
    checks,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    regionKey,
    meetsMinimumScore: dominant !== "NONE" && normalizedScore >= riskConfig.minAiScore
  };
}

// server/riskManager.ts
function isWithinTradingHours(risk, now = /* @__PURE__ */ new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: risk.timezone || "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
    const hhmm = formatter.format(now);
    const start = risk.tradingStartHour || "00:00";
    const end = risk.tradingEndHour || "23:59";
    if (start <= end) {
      return hhmm >= start && hhmm <= end;
    }
    return hhmm >= start || hhmm <= end;
  } catch {
    return true;
  }
}
function normalizeBrokerLot(rawLot, sym) {
  const min = sym.volumeMin > 0 ? sym.volumeMin : 0.01;
  const max = sym.volumeMax > 0 ? sym.volumeMax : 100;
  const step = sym.volumeStep > 0 ? sym.volumeStep : 0.01;
  const clamped = Math.max(min, Math.min(max, rawLot));
  const steps = Math.round((clamped - min) / step);
  const rounded = min + steps * step;
  return Number(Math.max(min, Math.min(max, rounded)).toFixed(4));
}
function getPipSize(sym) {
  if (sym.category === "CRYPTO") {
    return sym.digits <= 2 ? 1 : Math.pow(10, -(sym.digits - 1));
  }
  if (sym.category === "METALS") {
    return 0.1;
  }
  if (sym.digits === 3 || sym.digits === 5) {
    return Math.pow(10, -(sym.digits - 1));
  }
  return sym.tickSize > 0 ? sym.tickSize * 10 : 1e-4;
}
function evaluateRiskGate(params) {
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
    alreadyEnteredRegions
  } = params;
  const baseLot = symbol.customLot ?? risk.defaultLot;
  const normalizedLot = normalizeBrokerLot(baseLot, symbol);
  const pipSize = getPipSize(symbol);
  const entryPrice = confluence.direction === "BUY" ? symbol.ask : symbol.bid;
  const slDist = risk.defaultSlPips * pipSize;
  const tpDist = risk.defaultTpPips * pipSize;
  const slPrice = confluence.direction === "BUY" ? Number((entryPrice - slDist).toFixed(symbol.digits)) : Number((entryPrice + slDist).toFixed(symbol.digits));
  const tpPrice = confluence.direction === "BUY" ? Number((entryPrice + tpDist).toFixed(symbol.digits)) : Number((entryPrice - tpDist).toFixed(symbol.digits));
  if (aiStatus === "PAUSED" || aiStatus === "DISABLED") {
    return {
      allowed: false,
      reason: aiStatus === "PAUSED" ? "IA em pausa pelo operador." : "IA desativada.",
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false
    };
  }
  if ((mode === "DEMO" || mode === "REAL") && !connectionOk) {
    return {
      allowed: false,
      reason: "Desconectado do MetaTrader 5. Entradas bloqueadas por seguran\xE7a.",
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false,
      nextAiStatus: "CONNECTION_ERROR"
    };
  }
  if (mode === "REAL" && !realModeConfirmed) {
    return {
      allowed: false,
      reason: "Modo REAL exige confirma\xE7\xE3o expl\xEDcita do operador antes de enviar ordens.",
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false
    };
  }
  if ((mode === "DEMO" || mode === "REAL") && !account.tradeAllowed) {
    return {
      allowed: false,
      reason: "AlgoTrading / Execu\xE7\xE3o autom\xE1tica desabilitada no terminal MT5.",
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false
    };
  }
  if (risk.dailyStopLossMoney > 0 && account.dailyPnL <= -Math.abs(risk.dailyStopLossMoney)) {
    return {
      allowed: false,
      reason: `Stop Loss di\xE1rio atingido (${account.dailyPnL.toFixed(2)} / -${risk.dailyStopLossMoney.toFixed(2)} ${account.currency}).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: true,
      nextAiStatus: risk.autoStopOnLimit ? "DAILY_LIMIT_REACHED" : void 0
    };
  }
  if (risk.dailyTakeProfitMoney > 0 && account.dailyPnL >= risk.dailyTakeProfitMoney) {
    return {
      allowed: false,
      reason: `Meta di\xE1ria de lucro atingida (+${account.dailyPnL.toFixed(2)} / +${risk.dailyTakeProfitMoney.toFixed(2)} ${account.currency}).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: true,
      nextAiStatus: risk.autoStopOnLimit ? "DAILY_LIMIT_REACHED" : void 0
    };
  }
  if (risk.maxDailyTrades > 0 && account.dailyTradeCount >= risk.maxDailyTrades) {
    return {
      allowed: false,
      reason: `Limite m\xE1ximo de ${risk.maxDailyTrades} opera\xE7\xF5es di\xE1rias atingido.`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: true,
      nextAiStatus: risk.autoStopOnLimit ? "DAILY_LIMIT_REACHED" : void 0
    };
  }
  if (risk.maxConsecutiveLosses > 0 && account.consecutiveLosses >= risk.maxConsecutiveLosses) {
    return {
      allowed: false,
      reason: `Limite de ${risk.maxConsecutiveLosses} perdas consecutivas atingido.`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: true,
      nextAiStatus: risk.autoStopOnLimit ? "DAILY_LIMIT_REACHED" : void 0
    };
  }
  if (openPositions.length >= risk.maxSimultaneousPositions) {
    return {
      allowed: false,
      reason: `Limite de ${risk.maxSimultaneousPositions} posi\xE7\xF5es simult\xE2neas atingido.`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false
    };
  }
  if (openPositions.some((p) => p.symbol === symbol.symbol)) {
    return {
      allowed: false,
      reason: `J\xE1 existe posi\xE7\xE3o aberta em ${symbol.symbol}. Entrada duplicada evitada.`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false
    };
  }
  if (alreadyEnteredRegions.has(confluence.regionKey)) {
    return {
      allowed: false,
      reason: `Regi\xE3o de pre\xE7o ${confluence.regionKey} j\xE1 operada recentemente (anti-duplicidade).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false
    };
  }
  if (!isWithinTradingHours(risk)) {
    return {
      allowed: false,
      reason: `Fora do hor\xE1rio autorizado (${risk.tradingStartHour} \u2013 ${risk.tradingEndHour} ${risk.timezone}).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false
    };
  }
  if (confluence.direction === "NONE" || confluence.score < risk.minAiScore) {
    return {
      allowed: false,
      reason: `Pontua\xE7\xE3o insuficiente (${confluence.score}/100 < m\xEDnimo ${risk.minAiScore}/100).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false
    };
  }
  const estimatedMarginRequired = normalizedLot * 1e5 * entryPrice / Math.max(account.leverage || 100, 1);
  if (symbol.category === "FOREX" && account.freeMargin < estimatedMarginRequired * 0.1) {
    return {
      allowed: false,
      reason: `Margem livre insuficiente (${account.freeMargin.toFixed(2)} ${account.currency}).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false
    };
  }
  const estimatedRiskMoney = risk.defaultSlPips * (symbol.tickValue > 0 ? symbol.tickValue * 10 : 10) * normalizedLot;
  const maxAllowedRiskMoney = account.balance * (risk.maxRiskPerTradePct / 100);
  if (account.balance > 0 && estimatedRiskMoney > maxAllowedRiskMoney * 1.5) {
    return {
      allowed: false,
      reason: `Risco estimado ($${estimatedRiskMoney.toFixed(2)}) excede o m\xE1ximo permitido por opera\xE7\xE3o (${risk.maxRiskPerTradePct}% = $${maxAllowedRiskMoney.toFixed(2)}).`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false
    };
  }
  if (symbol.bid <= 0 || symbol.ask <= 0) {
    return {
      allowed: false,
      reason: `Cota\xE7\xE3o inv\xE1lida recebida para ${symbol.symbol}.`,
      normalizedLot,
      slPrice,
      tpPrice,
      triggeredDailyLimit: false
    };
  }
  return {
    allowed: true,
    reason: `Aprovado: Conflu\xEAncia ${confluence.score}/100 e todos os crit\xE9rios de risco validados.`,
    normalizedLot,
    slPrice,
    tpPrice,
    triggeredDailyLimit: false
  };
}

// server/backtester.ts
var SANDBOX_SIM_SEEDS = [
  {
    symbol: "EURUSD",
    category: "FOREX",
    description: "Euro vs US Dollar (Simula\xE7\xE3o)",
    basePrice: 1.0845,
    digits: 5,
    volumeMin: 0.01,
    volumeMax: 50,
    volumeStep: 0.01,
    tickSize: 1e-5,
    tickValue: 1
  },
  {
    symbol: "GBPUSD",
    category: "FOREX",
    description: "British Pound vs US Dollar (Simula\xE7\xE3o)",
    basePrice: 1.268,
    digits: 5,
    volumeMin: 0.01,
    volumeMax: 50,
    volumeStep: 0.01,
    tickSize: 1e-5,
    tickValue: 1
  },
  {
    symbol: "USDJPY",
    category: "FOREX",
    description: "US Dollar vs Japanese Yen (Simula\xE7\xE3o)",
    basePrice: 151.42,
    digits: 3,
    volumeMin: 0.01,
    volumeMax: 50,
    volumeStep: 0.01,
    tickSize: 1e-3,
    tickValue: 0.66
  },
  {
    symbol: "AUDUSD",
    category: "FOREX",
    description: "Australian Dollar vs US Dollar (Simula\xE7\xE3o)",
    basePrice: 0.6542,
    digits: 5,
    volumeMin: 0.01,
    volumeMax: 50,
    volumeStep: 0.01,
    tickSize: 1e-5,
    tickValue: 1
  },
  {
    symbol: "USDCAD",
    category: "FOREX",
    description: "US Dollar vs Canadian Dollar (Simula\xE7\xE3o)",
    basePrice: 1.3895,
    digits: 5,
    volumeMin: 0.01,
    volumeMax: 50,
    volumeStep: 0.01,
    tickSize: 1e-5,
    tickValue: 0.72
  },
  {
    symbol: "XAUUSD",
    category: "METALS",
    description: "Gold vs US Dollar (Simula\xE7\xE3o)",
    basePrice: 2648.5,
    digits: 2,
    volumeMin: 0.01,
    volumeMax: 20,
    volumeStep: 0.01,
    tickSize: 0.01,
    tickValue: 1
  },
  {
    symbol: "XAGUSD",
    category: "METALS",
    description: "Silver vs US Dollar (Simula\xE7\xE3o)",
    basePrice: 31.42,
    digits: 3,
    volumeMin: 0.01,
    volumeMax: 20,
    volumeStep: 0.01,
    tickSize: 1e-3,
    tickValue: 5
  },
  {
    symbol: "BTCUSD",
    category: "CRYPTO",
    description: "Bitcoin vs US Dollar (Simula\xE7\xE3o)",
    basePrice: 96450,
    digits: 2,
    volumeMin: 0.01,
    volumeMax: 10,
    volumeStep: 0.01,
    tickSize: 0.01,
    tickValue: 0.01
  },
  {
    symbol: "ETHUSD",
    category: "CRYPTO",
    description: "Ethereum vs US Dollar (Simula\xE7\xE3o)",
    basePrice: 3480,
    digits: 2,
    volumeMin: 0.01,
    volumeMax: 20,
    volumeStep: 0.01,
    tickSize: 0.01,
    tickValue: 0.01
  }
];
function generateHistoricalCandles(basePrice, digits, count = 240, stepSeconds = 900) {
  const nowSec = Math.floor(Date.now() / 1e3);
  const startSec = nowSec - count * stepSeconds;
  const candles = [];
  let price = basePrice;
  const volScale = basePrice * 14e-4;
  for (let i = 0; i < count; i++) {
    const cycle = i % 36;
    let drift = 0;
    let amplitude = volScale;
    let volBoost = 1;
    if (cycle < 18) {
      drift = Math.sin(i * 0.7) * volScale * 0.25;
      amplitude = volScale * 0.55;
      volBoost = 0.75;
    } else if (cycle < 22) {
      const dir = Math.floor(i / 36) % 2 === 0 ? 1 : -1;
      drift = dir * volScale * 1.15;
      amplitude = volScale * 1.45;
      volBoost = 2.2;
    } else if (cycle < 26) {
      const dir = Math.floor(i / 36) % 2 === 0 ? -1 : 1;
      drift = dir * volScale * 0.45;
      amplitude = volScale * 0.8;
      volBoost = 1.15;
    } else {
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
      realVolume: 0
    });
    price = close;
  }
  return candles;
}
function runBacktestSimulation(params) {
  const { symbolInfo, timeframe, candles, strategies, riskConfig, initialBalance } = params;
  const pipSize = getPipSize(symbolInfo);
  const lot = normalizeBrokerLot(symbolInfo.customLot ?? riskConfig.defaultLot, symbolInfo);
  const pipValuePerLot = symbolInfo.category === "CRYPTO" ? 1 : 10;
  let balance = initialBalance;
  let peakEquity = initialBalance;
  let maxDrawdown = 0;
  let blockedByRiskCount = 0;
  let currentDay = "";
  let dailyPnL = 0;
  let dailyTrades = 0;
  let consecutiveLosses = 0;
  const trades = [];
  const equityCurve = [
    { index: 0, time: new Date(candles[0].time * 1e3).toISOString(), equity: balance }
  ];
  let activeTrade = null;
  for (let i = 40; i < candles.length; i++) {
    const bar = candles[i];
    const barDate = new Date(bar.time * 1e3).toISOString();
    const dayKey = barDate.slice(0, 10);
    if (dayKey !== currentDay) {
      currentDay = dayKey;
      dailyPnL = 0;
      dailyTrades = 0;
      consecutiveLosses = 0;
    }
    if (activeTrade) {
      if (riskConfig.breakEvenPips > 0) {
        const profitPips = activeTrade.direction === "BUY" ? (bar.high - activeTrade.openPrice) / pipSize : (activeTrade.openPrice - bar.low) / pipSize;
        if (profitPips >= riskConfig.breakEvenPips) {
          if (activeTrade.direction === "BUY" && activeTrade.sl < activeTrade.openPrice) {
            activeTrade.sl = activeTrade.openPrice;
          } else if (activeTrade.direction === "SELL" && activeTrade.sl > activeTrade.openPrice) {
            activeTrade.sl = activeTrade.openPrice;
          }
        }
      }
      if (riskConfig.trailingStopPips > 0) {
        const trailDist = riskConfig.trailingStopPips * pipSize;
        if (activeTrade.direction === "BUY") {
          const candidateSl = bar.high - trailDist;
          if (candidateSl > activeTrade.sl) activeTrade.sl = candidateSl;
        } else {
          const candidateSl = bar.low + trailDist;
          if (candidateSl < activeTrade.sl) activeTrade.sl = candidateSl;
        }
      }
      let exitPrice = null;
      if (activeTrade.direction === "BUY") {
        if (bar.low <= activeTrade.sl) exitPrice = activeTrade.sl;
        else if (bar.high >= activeTrade.tp) exitPrice = activeTrade.tp;
      } else {
        if (bar.high >= activeTrade.sl) exitPrice = activeTrade.sl;
        else if (bar.low <= activeTrade.tp) exitPrice = activeTrade.tp;
      }
      if (exitPrice !== null) {
        const pips = activeTrade.direction === "BUY" ? (exitPrice - activeTrade.openPrice) / pipSize : (activeTrade.openPrice - exitPrice) / pipSize;
        const profit = Number((pips * pipValuePerLot * lot).toFixed(2));
        balance = Number((balance + profit).toFixed(2));
        dailyPnL += profit;
        if (profit >= 0) consecutiveLosses = 0;
        else consecutiveLosses += 1;
        trades.push({
          id: `bt_${i}_${bar.time}`,
          ticket: `BT-${1e3 + trades.length}`,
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
          outcome: profit >= 0 ? "WIN" : "LOSS",
          mode: "BACKTEST"
        });
        peakEquity = Math.max(peakEquity, balance);
        const dd = peakEquity > 0 ? (peakEquity - balance) / peakEquity * 100 : 0;
        maxDrawdown = Math.max(maxDrawdown, dd);
        equityCurve.push({ index: trades.length, time: barDate, equity: balance });
        activeTrade = null;
      }
      continue;
    }
    const dailyStopHit = riskConfig.dailyStopLossMoney > 0 && dailyPnL <= -riskConfig.dailyStopLossMoney;
    const dailyTpHit = riskConfig.dailyTakeProfitMoney > 0 && dailyPnL >= riskConfig.dailyTakeProfitMoney;
    const maxTradesHit = riskConfig.maxDailyTrades > 0 && dailyTrades >= riskConfig.maxDailyTrades;
    const maxLossStreakHit = riskConfig.maxConsecutiveLosses > 0 && consecutiveLosses >= riskConfig.maxConsecutiveLosses;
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
      const topStrat = confluence.checks.filter((c) => c.status === "CONFIRMED" && c.direction === confluence.direction).sort((a, b) => b.scoreContribution - a.scoreContribution)[0]?.strategyName || "Conflu\xEAncia IA";
      activeTrade = {
        direction: confluence.direction,
        openPrice: entry,
        sl: confluence.direction === "BUY" ? entry - slDist : entry + slDist,
        tp: confluence.direction === "BUY" ? entry + tpDist : entry - tpDist,
        strategy: topStrat,
        aiScore: confluence.score,
        openTime: barDate
      };
      dailyTrades += 1;
    }
  }
  const wins = trades.filter((t) => t.outcome === "WIN").length;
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
    winRate: trades.length > 0 ? Number((wins / trades.length * 100).toFixed(1)) : 0,
    netProfit: Number((balance - initialBalance).toFixed(2)),
    maxDrawdown: Number(maxDrawdown.toFixed(2)),
    profitFactor,
    equityCurve,
    trades: trades.reverse(),
    blockedByRiskCount
  };
}

// server/app.ts
var app = express();
app.use(express.json({ limit: "6mb" }));
var dbInitPromise = null;
function ensureDbInitialized() {
  if (!dbInitPromise) {
    dbInitPromise = initDatabase().catch((err) => {
      dbInitPromise = null;
      throw err;
    });
  }
  return dbInitPromise;
}
app.use("/api", async (_req, _res, next) => {
  try {
    await ensureDbInitialized();
    next();
  } catch (err) {
    next(err);
  }
});
var onBroadcastSnapshot = null;
var candleStore = /* @__PURE__ */ new Map();
var latestConfluences = {};
var enteredRegions = /* @__PURE__ */ new Set();
var simBalance = 500;
var simTickCounter = 0;
var liveMt5Account = {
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
  brokerName: "Aguardando EA MetaTrader 5",
  accountNumber: "\u2014",
  currency: "USD",
  leverage: 0,
  tradeAllowed: false,
  mt5TradeMode: "UNKNOWN",
  lastHeartbeatAt: null
};
function isMt5Connected(lastHeartbeatAt = liveMt5Account.lastHeartbeatAt) {
  if (!lastHeartbeatAt) return false;
  const ageMs = Date.now() - new Date(lastHeartbeatAt).getTime();
  return ageMs < 3e4;
}
function getConnectionStatus(mode, lastHeartbeatAt = liveMt5Account.lastHeartbeatAt) {
  if (mode === "SIMULATION") return "SIMULATION_ACTIVE";
  return isMt5Connected(lastHeartbeatAt) ? "CONNECTED_EA" : "DISCONNECTED";
}
async function computeStatsFromHistory(mode) {
  const history = (await getTradeHistory(500)).filter(
    (t) => mode === "SIMULATION" ? t.mode === "SIMULATION" : t.mode !== "SIMULATION" && t.mode !== "BACKTEST"
  );
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const todayTrades = history.filter((t) => t.closeTime.slice(0, 10) === today);
  const dailyPnL = Number(todayTrades.reduce((sum, t) => sum + t.profit, 0).toFixed(2));
  const cumulativePnL = Number(history.reduce((sum, t) => sum + t.profit, 0).toFixed(2));
  const wins = history.filter((t) => t.outcome === "WIN").length;
  const losses = history.length - wins;
  const winRate = history.length > 0 ? Number((wins / history.length * 100).toFixed(1)) : 0;
  let consecutiveLosses = 0;
  for (const t of todayTrades) {
    if (t.outcome === "LOSS") consecutiveLosses += 1;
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
    consecutiveLosses
  };
}
async function getEffectiveAccount(mode, runtimeAccount) {
  const [stats, positions] = await Promise.all([
    computeStatsFromHistory(mode),
    getOpenPositions(mode)
  ]);
  const floating = Number(positions.reduce((s, p) => s + p.profit, 0).toFixed(2));
  if (mode === "SIMULATION") {
    const usedMargin = Number(
      positions.reduce((s, p) => s + p.lot * 1e3 * 0.25, 0).toFixed(2)
    );
    const equity = Number((simBalance + floating).toFixed(2));
    const freeMargin = Number(Math.max(0, equity - usedMargin).toFixed(2));
    const marginLevel = usedMargin > 0 ? Number((equity / usedMargin * 100).toFixed(1)) : 0;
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
      brokerName: "Simulador Sandbox Local (Dados Sint\xE9ticos)",
      accountNumber: "SIM-500",
      currency: "USD",
      leverage: 100,
      tradeAllowed: true,
      mt5TradeMode: "DEMO",
      lastHeartbeatAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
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
    tradeAllowed: connected ? baseAccount.tradeAllowed : false
  };
}
async function buildSnapshot() {
  const [appState, runtime, candleData] = await Promise.all([
    getAppState(),
    getMt5Runtime(),
    getAllSymbolCandles()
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
    aiLogs
  ] = await Promise.all([
    getEffectiveAccount(appState.executionMode, runtime.account),
    getSymbols(),
    getRiskConfig(),
    getStrategies(),
    getProfiles(),
    getOpenPositions(appState.executionMode),
    getTradeHistory(200),
    getAiLogs(100)
  ]);
  const visibleSymbols = appState.executionMode === "SIMULATION" ? allSymbols : allSymbols.filter((s) => !s.description.includes("(Simula\xE7\xE3o)"));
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
    serverTime: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function broadcastSnapshot() {
  if (onBroadcastSnapshot) {
    await onBroadcastSnapshot();
  }
}
async function ensureSimulationMarketSeeded() {
  const existing = await getSymbols();
  if (existing.some((s) => SANDBOX_SIM_SEEDS.some((seed) => seed.symbol === s.symbol))) {
    for (const seed of SANDBOX_SIM_SEEDS) {
      if (!candleStore.has(seed.symbol)) {
        candleStore.set(seed.symbol, generateHistoricalCandles(seed.basePrice, seed.digits, 140, 900));
      }
    }
    return;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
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
      trend: "NEUTRAL",
      volume: last.tickVolume,
      volumeSource: "TICK_VOLUME",
      volatility: 0.1,
      signal: "NONE",
      aiScore: 0,
      analysisStatus: "Aguardando an\xE1lise",
      isFavorite: ["EURUSD", "GBPUSD", "XAUUSD", "BTCUSD"].includes(seed.symbol),
      aiEnabled: ["EURUSD", "XAUUSD", "BTCUSD"].includes(seed.symbol),
      customLot: null,
      updatedAt: now
    });
  }
}
async function advanceSimulationTick() {
  await ensureSimulationMarketSeeded();
  simTickCounter += 1;
  const nowSec = Math.floor(Date.now() / 1e3);
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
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
    const stepSize = seed.basePrice * 65e-5;
    const wave = Math.sin((simTickCounter + sym.symbol.charCodeAt(0)) * 0.45) * stepSize + Math.cos(simTickCounter * 0.19) * stepSize * 0.6;
    const nextPrice = Number(Math.max(seed.basePrice * 0.6, lastCandle.close + wave).toFixed(sym.digits));
    if (simTickCounter % 6 === 0) {
      candles.push({
        time: nowSec,
        open: lastCandle.close,
        high: Number((Math.max(lastCandle.close, nextPrice) + stepSize * 0.3).toFixed(sym.digits)),
        low: Number((Math.min(lastCandle.close, nextPrice) - stepSize * 0.3).toFixed(sym.digits)),
        close: nextPrice,
        tickVolume: Math.round(500 + Math.abs(Math.sin(simTickCounter * 0.9)) * 1200),
        realVolume: 0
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
    const changePct = prevClose > 0 ? Number(((nextPrice - prevClose) / prevClose * 100).toFixed(3)) : 0;
    await upsertSymbol({
      ...sym,
      bid: nextPrice,
      ask: Number((nextPrice + spreadVal).toFixed(sym.digits)),
      changePct,
      volume: candles[candles.length - 1].tickVolume,
      volumeSource: "TICK_VOLUME",
      updatedAt: nowIso
    });
  }
  const [risk, simPositions, updatedSymbols] = await Promise.all([
    getRiskConfig(),
    getOpenPositions("SIMULATION"),
    getSymbols()
  ]);
  const updatedSymbolsMap = new Map(updatedSymbols.map((s) => [s.symbol, s]));
  for (const pos of simPositions) {
    const sym = updatedSymbolsMap.get(pos.symbol);
    if (!sym) continue;
    const pipSize = getPipSize(sym);
    const curPrice = pos.direction === "BUY" ? sym.bid : sym.ask;
    const pips = pos.direction === "BUY" ? (curPrice - pos.openPrice) / pipSize : (pos.openPrice - curPrice) / pipSize;
    const pipValue = sym.category === "CRYPTO" ? 1 : 10;
    const profit = Number((pips * pipValue * pos.lot).toFixed(2));
    let nextSl = pos.sl;
    if (risk.breakEvenPips > 0 && pips >= risk.breakEvenPips) {
      if (pos.direction === "BUY" && nextSl < pos.openPrice) nextSl = pos.openPrice;
      if (pos.direction === "SELL" && nextSl > pos.openPrice) nextSl = pos.openPrice;
    }
    if (risk.trailingStopPips > 0 && pips > risk.trailingStopPips) {
      const trailDist = risk.trailingStopPips * pipSize;
      if (pos.direction === "BUY") {
        const cand = Number((curPrice - trailDist).toFixed(sym.digits));
        if (cand > nextSl) nextSl = cand;
      } else {
        const cand = Number((curPrice + trailDist).toFixed(sym.digits));
        if (cand < nextSl) nextSl = cand;
      }
    }
    const hitSl = pos.direction === "BUY" ? curPrice <= nextSl : curPrice >= nextSl;
    const hitTp = pos.direction === "BUY" ? curPrice >= pos.tp : curPrice <= pos.tp;
    if (hitSl || hitTp) {
      const closePrice = hitTp ? pos.tp : nextSl;
      const finalPips = pos.direction === "BUY" ? (closePrice - pos.openPrice) / pipSize : (pos.openPrice - closePrice) / pipSize;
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
        outcome: finalProfit >= 0 ? "WIN" : "LOSS",
        mode: "SIMULATION"
      });
    } else {
      await upsertOpenPosition({
        ...pos,
        currentPrice: curPrice,
        sl: nextSl,
        profit
      });
    }
  }
}
async function runAiCycle() {
  const [appState, runtime, candleData] = await Promise.all([
    getAppState(),
    getMt5Runtime(),
    getAllSymbolCandles()
  ]);
  const mode = appState.executionMode;
  for (const [sym, candles] of candleData.candlesMap.entries()) {
    if (!candleStore.has(sym)) {
      candleStore.set(sym, candles);
    }
  }
  for (const r of runtime.enteredRegions) {
    enteredRegions.add(r);
  }
  if (mode === "SIMULATION") {
    await advanceSimulationTick();
  }
  if ((mode === "DEMO" || mode === "REAL") && !isMt5Connected(runtime.account.lastHeartbeatAt)) {
    if (appState.aiStatus === "ANALYZING" || appState.aiStatus === "TRADING") {
      await updateAppState({
        aiStatus: "CONNECTION_ERROR",
        aiStatusReason: "Conex\xE3o com o MetaTrader 5 perdida. Novas entradas bloqueadas."
      });
    }
    await broadcastSnapshot();
    return;
  }
  if ((mode === "DEMO" || mode === "REAL") && isMt5Connected(runtime.account.lastHeartbeatAt) && appState.aiStatus === "CONNECTION_ERROR") {
    await updateAppState({
      aiStatus: "PAUSED",
      aiStatusReason: "Conex\xE3o MT5 restabelecida. Retome a IA quando estiver pronto."
    });
  }
  const [risk, strategies, symbols, account, openPositions, pendingOrders] = await Promise.all([
    getRiskConfig(),
    getStrategies(),
    getSymbols(),
    getEffectiveAccount(mode, runtime.account),
    getOpenPositions(mode),
    getPendingMt5Orders(100)
  ]);
  const effectiveOpenPositions = [
    ...openPositions,
    ...pendingOrders.filter((o) => o.mode === mode && (o.action_type === "OPEN_BUY" || o.action_type === "OPEN_SELL")).map((o) => ({
      ticket: o.id,
      symbol: o.symbol,
      direction: o.direction === "SELL" ? "SELL" : "BUY",
      lot: Number(o.lot ?? 0.01),
      openPrice: 0,
      currentPrice: 0,
      sl: Number(o.sl ?? 0),
      tp: Number(o.tp ?? 0),
      profit: 0,
      swap: 0,
      commission: 0,
      strategy: String(o.strategy || "IA"),
      aiScore: Number(o.ai_score ?? 0),
      openTime: o.created_at,
      mode,
      confirmedByMt5: false
    }))
  ];
  const isAiActive = appState.aiStatus === "ANALYZING" || appState.aiStatus === "TRADING";
  const symbolUpdates = [];
  const confluenceUpdates = [];
  const initialRegionsCount = enteredRegions.size;
  const candidates = [];
  for (const sym of symbols) {
    if (mode !== "SIMULATION" && sym.description.includes("(Simula\xE7\xE3o)")) continue;
    const candles = candleStore.get(sym.symbol);
    if (!candles || candles.length < 30) continue;
    const confluence = evaluateConfluence(sym.symbol, risk.primaryTimeframe, candles, strategies, risk);
    latestConfluences[sym.symbol] = confluence;
    confluenceUpdates.push({ symbol: sym.symbol, confluence });
    const atrArr = atr(candles, 14);
    const curAtr = Number.isFinite(atrArr[atrArr.length - 1]) ? atrArr[atrArr.length - 1] : 0;
    const relVol = sym.bid > 0 ? Number((curAtr / sym.bid * 100).toFixed(3)) : 0;
    const { volumes, source } = getVolumeArray(candles);
    let analysisStatus = "Monitorando";
    if (!sym.aiEnabled) {
      analysisStatus = "N\xE3o autorizado";
    } else if (confluence.meetsMinimumScore) {
      analysisStatus = `Sinal ${confluence.direction} (${confluence.score}/100)`;
    } else if (confluence.score > 0) {
      analysisStatus = `Aguardando conflu\xEAncia (${confluence.score}/${risk.minAiScore})`;
    }
    symbolUpdates.push({
      ...sym,
      trend: confluence.trend,
      volatility: relVol,
      volume: volumes[volumes.length - 1] ?? sym.volume,
      volumeSource: source,
      signal: confluence.meetsMinimumScore ? confluence.direction : "NONE",
      aiScore: confluence.score,
      analysisStatus,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    if (!isAiActive || !sym.aiEnabled) continue;
    const dailyLimitCrossed = risk.dailyStopLossMoney > 0 && account.dailyPnL <= -Math.abs(risk.dailyStopLossMoney) || risk.dailyTakeProfitMoney > 0 && account.dailyPnL >= risk.dailyTakeProfitMoney || risk.maxDailyTrades > 0 && account.dailyTradeCount >= risk.maxDailyTrades || risk.maxConsecutiveLosses > 0 && account.consecutiveLosses >= risk.maxConsecutiveLosses;
    if (!confluence.meetsMinimumScore && !dailyLimitCrossed) continue;
    candidates.push({ sym, confluence });
  }
  candidates.sort((a, b) => b.confluence.score - a.confluence.score);
  for (const { sym, confluence } of candidates) {
    const riskGate = evaluateRiskGate({
      mode,
      realModeConfirmed: appState.realModeConfirmed,
      connectionOk: getConnectionStatus(mode, runtime.account.lastHeartbeatAt) !== "DISCONNECTED",
      aiStatus: appState.aiStatus,
      account,
      risk,
      symbol: sym,
      confluence,
      openPositions: effectiveOpenPositions,
      alreadyEnteredRegions: enteredRegions
    });
    if (!riskGate.allowed) {
      if (riskGate.triggeredDailyLimit && riskGate.nextAiStatus) {
        await updateAppState({
          aiStatus: riskGate.nextAiStatus,
          aiStatusReason: riskGate.reason,
          dailyLockDate: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
        });
        await insertAiLog({
          id: `log_${crypto3.randomUUID()}`,
          timestamp: (/* @__PURE__ */ new Date()).toISOString(),
          symbol: sym.symbol,
          direction: confluence.direction,
          score: confluence.score,
          action: "BLOCKED_RISK",
          reason: riskGate.reason,
          mode,
          breakdown: confluence.checks
        });
        break;
      }
      if (confluence.meetsMinimumScore) {
        const logAction = riskGate.reason.includes("duplicada") || riskGate.reason.includes("regi\xE3o") ? "BLOCKED_DUPLICATE" : "BLOCKED_RISK";
        await insertAiLog({
          id: `log_${crypto3.randomUUID()}`,
          timestamp: (/* @__PURE__ */ new Date()).toISOString(),
          symbol: sym.symbol,
          direction: confluence.direction,
          score: confluence.score,
          action: logAction,
          reason: riskGate.reason,
          mode,
          breakdown: confluence.checks
        });
      }
      continue;
    }
    const topStrat = confluence.checks.filter((c) => c.status === "CONFIRMED" && c.direction === confluence.direction).sort((a, b) => b.scoreContribution - a.scoreContribution)[0]?.strategyName || "Conflu\xEAncia IA";
    enteredRegions.add(confluence.regionKey);
    if (mode === "SIMULATION") {
      const ticket = `SIM-${Math.floor(1e5 + Math.random() * 899999)}`;
      const entryPrice = confluence.direction === "BUY" ? sym.ask : sym.bid;
      const newPos = {
        ticket,
        symbol: sym.symbol,
        direction: confluence.direction,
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
        openTime: (/* @__PURE__ */ new Date()).toISOString(),
        mode: "SIMULATION",
        confirmedByMt5: true
      };
      await upsertOpenPosition(newPos);
      effectiveOpenPositions.push(newPos);
      await updateAppState({ aiStatus: "TRADING", aiStatusReason: `Operando em ${sym.symbol} (${confluence.direction})` });
      await insertAiLog({
        id: `log_${crypto3.randomUUID()}`,
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        symbol: sym.symbol,
        direction: confluence.direction,
        score: confluence.score,
        action: "EXECUTED",
        reason: `Ordem simulada executada: ${confluence.direction} ${riskGate.normalizedLot} lote em ${entryPrice}.`,
        mode: "SIMULATION",
        breakdown: confluence.checks
      });
    } else if (mode === "DEMO" || mode === "REAL") {
      const existingPending = await hasPendingMt5OrderForSymbol(sym.symbol);
      if (!existingPending) {
        const orderId = `ord_${crypto3.randomUUID()}`;
        const nowIso = (/* @__PURE__ */ new Date()).toISOString();
        await insertPendingMt5Order({
          id: orderId,
          action_type: confluence.direction === "BUY" ? "OPEN_BUY" : "OPEN_SELL",
          symbol: sym.symbol,
          direction: confluence.direction,
          lot: riskGate.normalizedLot,
          sl: riskGate.slPrice,
          tp: riskGate.tpPrice,
          ticket: null,
          strategy: topStrat,
          ai_score: confluence.score,
          mode,
          status: "PENDING_EA",
          created_at: nowIso,
          updated_at: nowIso
        });
        effectiveOpenPositions.push({
          ticket: orderId,
          symbol: sym.symbol,
          direction: confluence.direction,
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
          confirmedByMt5: false
        });
        await updateAppState({
          aiStatus: "TRADING",
          aiStatusReason: `Ordem enviada ao MT5 (${sym.symbol} ${confluence.direction}) aguardando confirma\xE7\xE3o.`
        });
        await insertAiLog({
          id: `log_${crypto3.randomUUID()}`,
          timestamp: nowIso,
          symbol: sym.symbol,
          direction: confluence.direction,
          score: confluence.score,
          action: "QUEUED_MT5",
          reason: `Ordem enfileirada para o EA MT5 (${confluence.direction} ${riskGate.normalizedLot} lotes, SL ${riskGate.slPrice}, TP ${riskGate.tpPrice}).`,
          mode,
          breakdown: confluence.checks
        });
      }
    }
  }
  await Promise.all([
    upsertSymbolsBatch(symbolUpdates),
    upsertSymbolCandlesBatch(confluenceUpdates),
    enteredRegions.size !== initialRegionsCount ? saveMt5Runtime({ enteredRegions: Array.from(enteredRegions) }) : Promise.resolve()
  ]);
  await broadcastSnapshot();
}
app.get("/api/auth/status", async (_req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.json(await isAuthConfigured());
  } catch (err) {
    next(err);
  }
});
app.post("/api/auth/claim", async (req, res, next) => {
  try {
    const passcode = typeof req.body?.passcode === "string" ? req.body.passcode : "";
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
app.post("/api/auth/login", async (req, res, next) => {
  try {
    const passcode = typeof req.body?.passcode === "string" ? req.body.passcode : "";
    if (!await verifyOperatorPasscode(passcode)) {
      res.status(401).json({ error: "Senha inv\xE1lida." });
      return;
    }
    const token = issueSessionToken();
    res.json({ token });
  } catch (err) {
    next(err);
  }
});
app.get("/api/terminal/snapshot", requireOperatorAuth, async (_req, res, next) => {
  try {
    const appState = await getAppState();
    if (appState.executionMode === "SIMULATION") {
      await ensureSimulationMarketSeeded();
      await runAiCycle();
    }
    res.json(await buildSnapshot());
  } catch (err) {
    next(err);
  }
});
app.get("/api/terminal/candles/:symbol", requireOperatorAuth, async (req, res, next) => {
  try {
    const symbol = String(req.params.symbol || "").trim();
    const appState = await getAppState();
    if (appState.executionMode === "SIMULATION" && !candleStore.has(symbol)) {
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
      confluence
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/ai/control", requireOperatorAuth, async (req, res, next) => {
  try {
    const action = String(req.body?.action || "").toUpperCase();
    const state = await getAppState();
    const mode = state.executionMode;
    if (action === "PAUSE") {
      await updateAppState({
        aiStatus: "PAUSED",
        aiStatusReason: "IA pausada manualmente. Posi\xE7\xF5es abertas permanecem protegidas pelos stops."
      });
    } else if (action === "STOP") {
      await updateAppState({
        aiStatus: "DISABLED",
        aiStatusReason: null
      });
    } else if (action === "START") {
      const runtime = await getMt5Runtime();
      if ((mode === "DEMO" || mode === "REAL") && !isMt5Connected(runtime.account.lastHeartbeatAt)) {
        await updateAppState({
          aiStatus: "CONNECTION_ERROR",
          aiStatusReason: "Conecte o Expert Advisor no MetaTrader 5 ou selecione o Modo Simula\xE7\xE3o para testar."
        });
        res.status(409).json({
          error: "MetaTrader 5 n\xE3o conectado. Conecte o EA ou altere para Modo Simula\xE7\xE3o.",
          snapshot: await buildSnapshot()
        });
        return;
      }
      if (mode === "REAL" && !state.realModeConfirmed) {
        res.status(403).json({ error: "Confirme explicitamente o Modo REAL antes de iniciar a IA em conta real." });
        return;
      }
      enteredRegions.clear();
      await updateAppState({
        aiStatus: "ANALYZING",
        aiStatusReason: "Monitorando ativos autorizados e avaliando conflu\xEAncia."
      });
    } else {
      res.status(400).json({ error: "A\xE7\xE3o inv\xE1lida." });
      return;
    }
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});
app.post("/api/mode", requireOperatorAuth, async (req, res, next) => {
  try {
    const nextMode = String(req.body?.mode || "").toUpperCase();
    const confirmReal = Boolean(req.body?.confirmReal);
    if (!["DEMO", "BACKTEST", "SIMULATION", "REAL"].includes(nextMode)) {
      res.status(400).json({ error: "Modo de execu\xE7\xE3o inv\xE1lido." });
      return;
    }
    if (nextMode === "REAL" && !confirmReal) {
      res.status(400).json({ error: "Ativa\xE7\xE3o do modo REAL requer confirma\xE7\xE3o expl\xEDcita de risco financeiro." });
      return;
    }
    if (nextMode === "SIMULATION") {
      await ensureSimulationMarketSeeded();
    }
    await updateAppState({
      executionMode: nextMode,
      realModeConfirmed: nextMode === "REAL" ? confirmReal : false,
      aiStatus: "PAUSED",
      aiStatusReason: `Modo alterado para ${nextMode}. Revise o gerenciamento antes de iniciar a IA.`
    });
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});
app.put("/api/risk-config", requireOperatorAuth, async (req, res, next) => {
  try {
    const incoming = req.body;
    const current = await getRiskConfig();
    const next2 = {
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
      minAiScore: Math.max(0, Math.min(100, Math.round(Number(incoming.minAiScore ?? current.minAiScore))))
    };
    await saveRiskConfig(next2);
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});
app.put("/api/strategies/:id", requireOperatorAuth, async (req, res, next) => {
  try {
    const id = String(req.params.id || "");
    const strategies = await getStrategies();
    const found = strategies.find((s) => s.id === id);
    if (!found) {
      res.status(404).json({ error: "Estrat\xE9gia n\xE3o encontrada." });
      return;
    }
    const updated = {
      ...found,
      ...req.body,
      id: found.id
    };
    await saveStrategy(updated);
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});
app.post("/api/profiles", requireOperatorAuth, async (req, res, next) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const description = typeof req.body?.description === "string" ? req.body.description.trim() : "";
    if (!name || name.length > 40) {
      res.status(400).json({ error: "Nome de perfil inv\xE1lido." });
      return;
    }
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    await saveProfile({
      id,
      name,
      description: description || "Perfil personalizado de gerenciamento e IA.",
      riskConfig: await getRiskConfig(),
      isSystem: false
    });
    await updateAppState({ activeProfileName: name });
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});
app.post("/api/profiles/:id/apply", requireOperatorAuth, async (req, res, next) => {
  try {
    const id = String(req.params.id || "");
    const profile = (await getProfiles()).find((p) => p.id === id);
    if (!profile) {
      res.status(404).json({ error: "Perfil n\xE3o encontrado." });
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
app.post("/api/symbols/bulk-ai", requireOperatorAuth, async (req, res, next) => {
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
app.patch("/api/symbols/:symbol", requireOperatorAuth, async (req, res, next) => {
  try {
    const symbol = decodeURIComponent(String(req.params.symbol || ""));
    const patch = {};
    if (typeof req.body?.isFavorite === "boolean") patch.isFavorite = req.body.isFavorite;
    if (typeof req.body?.aiEnabled === "boolean") patch.aiEnabled = req.body.aiEnabled;
    if (req.body?.customLot === null || typeof req.body?.customLot === "number") {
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
app.post("/api/positions/:ticket/close", requireOperatorAuth, async (req, res, next) => {
  try {
    const ticket = String(req.params.ticket || "");
    const state = await getAppState();
    const pos = (await getOpenPositions(state.executionMode)).find((p) => p.ticket === ticket);
    if (!pos) {
      res.status(404).json({ error: "Posi\xE7\xE3o n\xE3o encontrada." });
      return;
    }
    if (state.executionMode === "SIMULATION") {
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
        closeTime: (/* @__PURE__ */ new Date()).toISOString(),
        profit: pos.profit,
        outcome: pos.profit >= 0 ? "WIN" : "LOSS",
        mode: "SIMULATION"
      });
    } else {
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      await insertPendingMt5Order({
        id: `close_${crypto3.randomUUID()}`,
        action_type: "CLOSE_POSITION",
        symbol: pos.symbol,
        direction: pos.direction,
        lot: pos.lot,
        sl: pos.sl,
        tp: pos.tp,
        ticket: pos.ticket,
        strategy: pos.strategy,
        ai_score: pos.aiScore,
        mode: state.executionMode,
        status: "PENDING_EA",
        created_at: nowIso,
        updated_at: nowIso
      });
    }
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});
app.post("/api/orders/manual", requireOperatorAuth, async (req, res, next) => {
  try {
    const symbolName = String(req.body?.symbol || "").trim();
    const direction = String(req.body?.direction || "").toUpperCase();
    const requestedLot = Number(req.body?.lot ?? 0);
    if (!symbolName || direction !== "BUY" && direction !== "SELL") {
      res.status(400).json({ error: "Ativo ou dire\xE7\xE3o inv\xE1lida (use BUY ou SELL)." });
      return;
    }
    const [state, risk, allSymbols] = await Promise.all([
      getAppState(),
      getRiskConfig(),
      getSymbols()
    ]);
    const sym = allSymbols.find((s) => s.symbol === symbolName);
    if (!sym) {
      res.status(404).json({ error: `Ativo ${symbolName} n\xE3o encontrado.` });
      return;
    }
    if (state.executionMode === "REAL" && !state.realModeConfirmed) {
      res.status(403).json({ error: "Confirme explicitamente o Modo REAL antes de enviar ordens reais." });
      return;
    }
    const rawLot = requestedLot > 0 ? requestedLot : sym.customLot ?? risk.defaultLot;
    const step = sym.volumeStep > 0 ? sym.volumeStep : 0.01;
    const clamped = Math.min(sym.volumeMax || 100, Math.max(sym.volumeMin || 0.01, rawLot));
    const normalizedLot = Number((Math.round(clamped / step) * step).toFixed(2));
    const pipSize = getPipSize(sym);
    const entryPrice = direction === "BUY" ? sym.ask || sym.bid : sym.bid || sym.ask;
    const slDist = Math.max(1, risk.defaultSlPips) * pipSize;
    const tpDist = Math.max(1, risk.defaultTpPips) * pipSize;
    const slPrice = Number((direction === "BUY" ? entryPrice - slDist : entryPrice + slDist).toFixed(sym.digits));
    const tpPrice = Number((direction === "BUY" ? entryPrice + tpDist : entryPrice - tpDist).toFixed(sym.digits));
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    if (state.executionMode === "SIMULATION") {
      const ticket = `SIM-MAN-${Math.floor(1e5 + Math.random() * 899999)}`;
      await upsertOpenPosition({
        ticket,
        symbol: sym.symbol,
        direction,
        lot: normalizedLot,
        openPrice: entryPrice,
        currentPrice: entryPrice,
        sl: slPrice,
        tp: tpPrice,
        profit: 0,
        swap: 0,
        commission: 0,
        strategy: "Ordem Manual",
        aiScore: sym.aiScore,
        openTime: nowIso,
        mode: "SIMULATION",
        confirmedByMt5: true
      });
      await insertAiLog({
        id: `log_${crypto3.randomUUID()}`,
        timestamp: nowIso,
        symbol: sym.symbol,
        direction,
        score: sym.aiScore,
        action: "EXECUTED",
        reason: `Ordem manual simulada: ${direction} ${normalizedLot} lote em ${entryPrice}.`,
        mode: "SIMULATION",
        breakdown: []
      });
    } else {
      const orderId = `man_${crypto3.randomUUID()}`;
      await insertPendingMt5Order({
        id: orderId,
        action_type: direction === "BUY" ? "OPEN_BUY" : "OPEN_SELL",
        symbol: sym.symbol,
        direction,
        lot: normalizedLot,
        sl: slPrice,
        tp: tpPrice,
        ticket: null,
        strategy: "Ordem Manual",
        ai_score: sym.aiScore,
        mode: state.executionMode,
        status: "PENDING_EA",
        created_at: nowIso,
        updated_at: nowIso
      });
      await insertAiLog({
        id: `log_${crypto3.randomUUID()}`,
        timestamp: nowIso,
        symbol: sym.symbol,
        direction,
        score: sym.aiScore,
        action: "QUEUED_MT5",
        reason: `Ordem manual enfileirada para o EA MT5 (${direction} ${normalizedLot} lotes, SL ${slPrice}, TP ${tpPrice}).`,
        mode: state.executionMode,
        breakdown: []
      });
    }
    const snap = await buildSnapshot();
    await broadcastSnapshot();
    res.json(snap);
  } catch (err) {
    next(err);
  }
});
app.post("/api/backtest/run", requireOperatorAuth, async (req, res, next) => {
  try {
    const symbolName = typeof req.body?.symbol === "string" ? req.body.symbol : "EURUSD";
    const timeframe = typeof req.body?.timeframe === "string" ? req.body.timeframe : "M15";
    const initialBalance = Math.max(50, Number(req.body?.initialBalance ?? 500));
    await ensureSimulationMarketSeeded();
    const allSymbols = await getSymbols();
    const sym = allSymbols.find((s) => s.symbol === symbolName) || allSymbols[0];
    const seed = SANDBOX_SIM_SEEDS.find((s) => s.symbol === sym.symbol) || SANDBOX_SIM_SEEDS[0];
    const candles = candleStore.get(sym.symbol) && candleStore.get(sym.symbol).length >= 160 ? candleStore.get(sym.symbol) : generateHistoricalCandles(seed.basePrice, seed.digits, 260, 900);
    const [strategies, riskConfig] = await Promise.all([getStrategies(), getRiskConfig()]);
    const result = runBacktestSimulation({
      symbolInfo: sym,
      timeframe,
      candles,
      strategies,
      riskConfig,
      initialBalance
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});
var lastBridgeAttemptAt = null;
var lastBridgeStatus = "NO_REQUEST_YET";
var lastBridgeNote = "Nenhuma requisi\xE7\xE3o do EA MT5 chegou a este servidor ainda.";
app.get("/api/mt5/bridge-config", requireOperatorAuth, async (req, res, next) => {
  try {
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000");
    const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https");
    const isAiStudioPreviewProxy = host.startsWith("ais-dev-") || host.startsWith("ais-pre-");
    const [bridgeToken, appState, runtime] = await Promise.all([
      getBridgeToken(),
      getAppState(),
      getMt5Runtime()
    ]);
    res.json({
      bridgeToken,
      serverUrl: `${proto}://${host}`,
      eaDownloadUrl: "/mql5/AI_Trading_MT5_Bridge.mq5",
      connectionStatus: getConnectionStatus(appState.executionMode, runtime.account.lastHeartbeatAt),
      lastHeartbeatAt: runtime.account.lastHeartbeatAt,
      isAiStudioPreviewProxy,
      lastBridgeAttemptAt: runtime.lastBridgeAttemptAt ?? lastBridgeAttemptAt,
      lastBridgeStatus: runtime.bridgeStatus !== "NO_REQUEST_YET" ? runtime.bridgeStatus : lastBridgeStatus,
      lastBridgeNote: runtime.bridgeStatus !== "NO_REQUEST_YET" ? runtime.bridgeNote : lastBridgeNote
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/mt5/rotate-token", requireOperatorAuth, async (_req, res, next) => {
  try {
    const token = await rotateBridgeToken();
    res.json({ bridgeToken: token });
  } catch (err) {
    next(err);
  }
});
app.get("/api/mt5/ea-source", requireOperatorAuth, async (req, res, next) => {
  try {
    const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000";
    const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
    const serverUrl = `${proto}://${host}`;
    const bridgeToken = await getBridgeToken();
    const filePath = path.resolve(process.cwd(), "public/mql5/AI_Trading_MT5_Bridge.mq5");
    const raw = fs.readFileSync(filePath, "utf8");
    const configuredSource = raw.replace("https://YOUR_APP_URL", serverUrl).replace("COLE_SEU_TOKEN_AQUI", bridgeToken);
    res.json({
      filename: "AI_Trading_MT5_Bridge.mq5",
      content: configuredSource
    });
  } catch (err) {
    next(err);
  }
});
app.use("/api/mt5", async (req, res, next) => {
  try {
    if (req.path === "/bridge-config" || req.path === "/rotate-token" || req.path === "/ea-source") {
      next();
      return;
    }
    lastBridgeAttemptAt = (/* @__PURE__ */ new Date()).toISOString();
    const authHeader = req.headers.authorization || "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const headerToken = typeof req.headers["x-mt5-token"] === "string" ? req.headers["x-mt5-token"] : "";
    if (!await verifyMt5BridgeToken(bearer || headerToken)) {
      lastBridgeStatus = "AUTH_ERROR";
      lastBridgeNote = `Requisi\xE7\xE3o ${req.method} ${req.path} bloqueada: token de ponte MT5 inv\xE1lido ou desatualizado.`;
      await saveMt5Runtime({
        bridgeStatus: lastBridgeStatus,
        bridgeNote: lastBridgeNote,
        lastBridgeAttemptAt
      });
    } else {
      lastBridgeStatus = "CONNECTED";
      lastBridgeNote = `Pacote autenticado recebido via ${req.method} ${req.path}.`;
    }
    next();
  } catch (err) {
    next(err);
  }
});
app.post("/api/mt5/heartbeat", requireMt5BridgeAuth, async (req, res, next) => {
  try {
    const b = req.body || {};
    const tradeMode = b.tradeMode === "REAL" ? "REAL" : "DEMO";
    liveMt5Account = {
      ...liveMt5Account,
      balance: Number(b.balance ?? 0),
      equity: Number(b.equity ?? 0),
      marginUsed: Number(b.marginUsed ?? 0),
      freeMargin: Number(b.freeMargin ?? 0),
      marginLevel: Number(b.marginLevel ?? 0),
      brokerName: String(b.brokerName || "Corretora MT5"),
      accountNumber: String(b.accountNumber || "\u2014"),
      currency: String(b.currency || "USD"),
      leverage: Number(b.leverage ?? 100),
      tradeAllowed: Boolean(b.tradeAllowed),
      mt5TradeMode: tradeMode,
      lastHeartbeatAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    await saveMt5Runtime({
      account: liveMt5Account,
      bridgeStatus: "CONNECTED",
      bridgeNote: "Pacote autenticado recebido via POST /heartbeat.",
      lastBridgeAttemptAt: liveMt5Account.lastHeartbeatAt
    });
    if (Array.isArray(b.positions)) {
      const appMode = tradeMode === "REAL" ? "REAL" : "DEMO";
      const existingPositions = await getOpenPositions(appMode);
      const existingMap = new Map(existingPositions.map((p) => [p.ticket, p]));
      const currentDbTickets = new Set(existingPositions.map((p) => p.ticket));
      const liveTickets = /* @__PURE__ */ new Set();
      for (const p of b.positions) {
        const ticket = String(p.ticket || "");
        if (!ticket) continue;
        liveTickets.add(ticket);
        const existing = existingMap.get(ticket);
        await upsertOpenPosition({
          ticket,
          symbol: String(p.symbol || ""),
          direction: p.direction === "SELL" ? "SELL" : "BUY",
          lot: Number(p.lot ?? 0.01),
          openPrice: Number(p.openPrice ?? 0),
          currentPrice: Number(p.currentPrice ?? 0),
          sl: Number(p.sl ?? 0),
          tp: Number(p.tp ?? 0),
          profit: Number(p.profit ?? 0),
          swap: Number(p.swap ?? 0),
          commission: Number(p.commission ?? 0),
          strategy: existing?.strategy || "MetaTrader 5",
          aiScore: existing?.aiScore || 0,
          openTime: String(p.openTime || (/* @__PURE__ */ new Date()).toISOString()),
          mode: appMode,
          confirmedByMt5: true
        });
      }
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
              closeTime: (/* @__PURE__ */ new Date()).toISOString(),
              profit: closedPos.profit,
              outcome: closedPos.profit >= 0 ? "WIN" : "LOSS",
              mode: appMode
            });
          }
        }
      }
    }
    await broadcastSnapshot();
    res.json({ ok: true, serverTime: (/* @__PURE__ */ new Date()).toISOString() });
  } catch (err) {
    next(err);
  }
});
app.post("/api/mt5/symbols", requireMt5BridgeAuth, async (req, res, next) => {
  try {
    const list = Array.isArray(req.body?.symbols) ? req.body.symbols : [];
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const existingMap = new Map((await getSymbols()).map((s) => [s.symbol, s]));
    const syncedSymbols = [];
    const candleUpdates = [];
    for (const item of list) {
      const symName = String(item.symbol || "").trim();
      if (!symName) continue;
      const prev = existingMap.get(symName);
      const candles = Array.isArray(item.candles) ? item.candles.map((c) => ({
        time: Number(c.time ?? 0),
        open: Number(c.open ?? 0),
        high: Number(c.high ?? 0),
        low: Number(c.low ?? 0),
        close: Number(c.close ?? 0),
        tickVolume: Number(c.tickVolume ?? 0),
        realVolume: Number(c.realVolume ?? 0)
      })) : [];
      if (candles.length > 0) {
        candleStore.set(symName, candles);
        candleUpdates.push({ symbol: symName, candles });
      }
      const { volumes, source } = candles.length > 0 ? getVolumeArray(candles) : { volumes: [0], source: "TICK_VOLUME" };
      const bid = Number(item.bid ?? 0);
      const ask = Number(item.ask ?? 0);
      const digits = Number(item.digits ?? 5);
      const point = Math.pow(10, -digits);
      const spread = point > 0 ? Math.round((ask - bid) / point) : 0;
      let changePct = prev?.changePct ?? 0;
      if (candles.length >= 2) {
        const ref = candles[0].open;
        const last = candles[candles.length - 1].close;
        changePct = ref > 0 ? Number(((last - ref) / ref * 100).toFixed(3)) : 0;
      }
      syncedSymbols.push({
        symbol: symName,
        baseSymbol: symName.replace(/[^A-Za-z0-9]/g, "").slice(0, 6),
        category: categorizeSymbol(symName, String(item.path || "")),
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
        trend: prev?.trend ?? "NEUTRAL",
        volume: volumes[volumes.length - 1] ?? 0,
        volumeSource: source,
        volatility: prev?.volatility ?? 0,
        signal: prev?.signal ?? "NONE",
        aiScore: prev?.aiScore ?? 0,
        analysisStatus: prev?.analysisStatus ?? "Sincronizado via MT5",
        isFavorite: prev?.isFavorite ?? false,
        aiEnabled: prev?.aiEnabled ?? false,
        customLot: prev?.customLot ?? null,
        updatedAt: nowIso
      });
    }
    await Promise.all([
      upsertSymbolsBatch(syncedSymbols),
      upsertSymbolCandlesBatch(candleUpdates)
    ]);
    await runAiCycle();
    res.json({ ok: true, syncedCount: list.length });
  } catch (err) {
    next(err);
  }
});
app.get("/api/mt5/orders", requireMt5BridgeAuth, async (_req, res, next) => {
  try {
    const [state, rows] = await Promise.all([getAppState(), getPendingMt5Orders(10)]);
    const safeRows = rows.filter((r) => {
      if (r.mode === "REAL" && !state.realModeConfirmed) return false;
      return true;
    });
    res.json({ orders: safeRows });
  } catch (err) {
    next(err);
  }
});
app.post("/api/mt5/confirmations", requireMt5BridgeAuth, async (req, res, next) => {
  try {
    const { orderId, success, ticket, executionPrice, retcode, message } = req.body || {};
    const row = await getPendingMt5OrderById(String(orderId || ""));
    if (!row) {
      res.status(404).json({ error: "Ordem n\xE3o encontrada." });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const nextStatus = success ? "CONFIRMED" : "REJECTED";
    await updatePendingMt5OrderStatus(row.id, nextStatus, Number(retcode ?? 0), String(message || ""));
    if (success && (row.action_type === "OPEN_BUY" || row.action_type === "OPEN_SELL")) {
      const newTicket = String(ticket || `MT5-${Date.now()}`);
      await upsertOpenPosition({
        ticket: newTicket,
        symbol: String(row.symbol),
        direction: row.action_type === "OPEN_BUY" ? "BUY" : "SELL",
        lot: Number(row.lot ?? 0.01),
        openPrice: Number(executionPrice ?? 0),
        currentPrice: Number(executionPrice ?? 0),
        sl: Number(row.sl ?? 0),
        tp: Number(row.tp ?? 0),
        profit: 0,
        swap: 0,
        commission: 0,
        strategy: String(row.strategy || "Conflu\xEAncia IA"),
        aiScore: Number(row.ai_score ?? 0),
        openTime: nowIso,
        mode: String(row.mode),
        confirmedByMt5: true
      });
      await insertAiLog({
        id: `log_${crypto3.randomUUID()}`,
        timestamp: nowIso,
        symbol: String(row.symbol),
        direction: row.action_type === "OPEN_BUY" ? "BUY" : "SELL",
        score: Number(row.ai_score ?? 0),
        action: "EXECUTED",
        reason: `Ordem confirmada pelo MT5 (Ticket #${newTicket}, Pre\xE7o ${executionPrice}, Retcode ${retcode}).`,
        mode: String(row.mode),
        breakdown: []
      });
    } else if (!success) {
      await insertAiLog({
        id: `log_${crypto3.randomUUID()}`,
        timestamp: nowIso,
        symbol: String(row.symbol),
        direction: row.direction || "NONE",
        score: Number(row.ai_score ?? 0),
        action: "ORDER_FAILED",
        reason: `MT5 rejeitou ordem (${retcode}): ${message || "Erro desconhecido"}.`,
        mode: String(row.mode),
        breakdown: []
      });
    }
    await broadcastSnapshot();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
app.use((err, _req, res, _next) => {
  console.error("Erro na requisi\xE7\xE3o API:", err);
  res.status(500).json({ error: err instanceof Error ? err.message : "Erro interno do servidor." });
});

// server/vercel.ts
function handler(req, res) {
  return app(req, res);
}
export {
  handler as default
};
