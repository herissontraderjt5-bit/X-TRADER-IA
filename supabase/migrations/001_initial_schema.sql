-- X-TRADER-IA: Initial PostgreSQL Schema for Supabase
-- Project: https://xtvlcdwlwsczrbiezuvz.supabase.co

CREATE TABLE IF NOT EXISTS public.auth_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  admin_hash TEXT,
  admin_salt TEXT,
  mt5_bridge_token TEXT NOT NULL,
  claimed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.app_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ai_status TEXT NOT NULL DEFAULT 'DISABLED',
  ai_status_reason TEXT,
  execution_mode TEXT NOT NULL DEFAULT 'DEMO',
  real_mode_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  active_profile_name TEXT NOT NULL DEFAULT 'Moderado',
  daily_lock_date TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.risk_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.strategies (
  id TEXT PRIMARY KEY,
  config_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  config_json JSONB NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.symbols (
  symbol TEXT PRIMARY KEY,
  base_symbol TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  bid DOUBLE PRECISION NOT NULL DEFAULT 0,
  ask DOUBLE PRECISION NOT NULL DEFAULT 0,
  spread DOUBLE PRECISION NOT NULL DEFAULT 0,
  digits INTEGER NOT NULL DEFAULT 5,
  volume_min DOUBLE PRECISION NOT NULL DEFAULT 0.01,
  volume_max DOUBLE PRECISION NOT NULL DEFAULT 100.0,
  volume_step DOUBLE PRECISION NOT NULL DEFAULT 0.01,
  tick_size DOUBLE PRECISION NOT NULL DEFAULT 0.00001,
  tick_value DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  change_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
  trend TEXT NOT NULL DEFAULT 'NEUTRAL',
  volume DOUBLE PRECISION NOT NULL DEFAULT 0,
  volume_source TEXT NOT NULL DEFAULT 'TICK_VOLUME',
  volatility DOUBLE PRECISION NOT NULL DEFAULT 0,
  signal TEXT NOT NULL DEFAULT 'NONE',
  ai_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  analysis_status TEXT NOT NULL DEFAULT 'Aguardando dados',
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  ai_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  custom_lot DOUBLE PRECISION,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.open_positions (
  ticket TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL,
  lot DOUBLE PRECISION NOT NULL,
  open_price DOUBLE PRECISION NOT NULL,
  current_price DOUBLE PRECISION NOT NULL,
  sl DOUBLE PRECISION NOT NULL,
  tp DOUBLE PRECISION NOT NULL,
  profit DOUBLE PRECISION NOT NULL,
  swap DOUBLE PRECISION NOT NULL DEFAULT 0,
  commission DOUBLE PRECISION NOT NULL DEFAULT 0,
  strategy TEXT NOT NULL,
  ai_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  open_time TIMESTAMPTZ NOT NULL,
  mode TEXT NOT NULL,
  confirmed_by_mt5 BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS public.trade_history (
  id TEXT PRIMARY KEY,
  ticket TEXT NOT NULL,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL,
  lot DOUBLE PRECISION NOT NULL,
  open_price DOUBLE PRECISION NOT NULL,
  close_price DOUBLE PRECISION NOT NULL,
  sl DOUBLE PRECISION NOT NULL,
  tp DOUBLE PRECISION NOT NULL,
  strategy TEXT NOT NULL,
  ai_score DOUBLE PRECISION NOT NULL,
  open_time TIMESTAMPTZ NOT NULL,
  close_time TIMESTAMPTZ NOT NULL,
  profit DOUBLE PRECISION NOT NULL,
  outcome TEXT NOT NULL,
  mode TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.ai_decision_logs (
  id TEXT PRIMARY KEY,
  timestamp TIMESTAMPTZ NOT NULL,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL,
  score DOUBLE PRECISION NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  mode TEXT NOT NULL,
  breakdown_json JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS public.pending_mt5_orders (
  id TEXT PRIMARY KEY,
  action_type TEXT NOT NULL,
  symbol TEXT NOT NULL,
  direction TEXT,
  lot DOUBLE PRECISION,
  sl DOUBLE PRECISION,
  tp DOUBLE PRECISION,
  ticket TEXT,
  strategy TEXT,
  ai_score DOUBLE PRECISION,
  mode TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING_EA',
  mt5_retcode INTEGER,
  mt5_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_open_positions_mode_open_time ON public.open_positions (mode, open_time DESC);
CREATE INDEX IF NOT EXISTS idx_trade_history_close_time ON public.trade_history (close_time DESC);
CREATE INDEX IF NOT EXISTS idx_ai_decision_logs_timestamp ON public.ai_decision_logs (timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_pending_mt5_orders_status_symbol ON public.pending_mt5_orders (status, symbol);

-- Enable Row Level Security (backend uses SUPABASE_SERVICE_ROLE_KEY which bypasses RLS)
ALTER TABLE public.auth_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.risk_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.strategies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.symbols ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.open_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trade_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_decision_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pending_mt5_orders ENABLE ROW LEVEL SECURITY;
