import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Brain,
  Briefcase,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Shield,
  Sliders,
  X,
} from 'lucide-react';
import { AiEngineView } from './components/AiEngineView';
import { AssetsView } from './components/AssetsView';
import { AuthGate } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { HistoryView, OpenPositionsView } from './components/OperationsAndHistoryViews';
import { RiskManagementView, SettingsView } from './components/RiskAndSettingsViews';
import { StrategiesView } from './components/StrategiesView';
import type {
  Candle,
  ExecutionMode,
  RiskConfig,
  StrategyConfig,
  TerminalSnapshot,
} from './types/trading';

type NavTab =
  | 'dashboard'
  | 'assets'
  | 'strategies'
  | 'ai'
  | 'positions'
  | 'history'
  | 'risk'
  | 'settings';

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'assets', label: 'Ativos', icon: BarChart3 },
  { id: 'strategies', label: 'Estratégias', icon: Sliders },
  { id: 'ai', label: 'Inteligência Artificial', icon: Brain },
  { id: 'positions', label: 'Operações abertas', icon: Activity },
  { id: 'history', label: 'Histórico', icon: History },
  { id: 'risk', label: 'Gerenciamento', icon: Shield },
  { id: 'settings', label: 'Configurações', icon: Settings },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<{
    checked: boolean;
    configured: boolean;
    usesEnvPasscode: boolean;
  }>({ checked: false, configured: false, usesEnvPasscode: false });

  // Session token kept exclusively in memory
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<TerminalSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState<string>('EURUSD');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((d) =>
        setAuthStatus({
          checked: true,
          configured: Boolean(d.configured),
          usesEnvPasscode: Boolean(d.usesEnvPasscode),
        })
      )
      .catch(() =>
        setAuthStatus({ checked: true, configured: false, usesEnvPasscode: false })
      );
  }, []);

  const fetchCandles = useCallback(
    async (sym: string, token: string) => {
      if (!sym) return;
      try {
        const res = await fetch(`/api/terminal/candles/${encodeURIComponent(sym)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          setCandles(Array.isArray(data.candles) ? data.candles : []);
        }
      } catch {
        // Ignore transient candle fetch error
      }
    },
    []
  );

  useEffect(() => {
    if (!authToken) return;
    let unmounted = false;

    let wsFailures = 0;

    const fetchSnapshotRest = () => {
      fetch('/api/terminal/snapshot', {
        headers: { Authorization: `Bearer ${authToken}` },
      })
        .then((r) => {
          if (r.status === 401) {
            setAuthToken(null);
            return null;
          }
          return r.ok ? r.json() : null;
        })
        .then((data) => {
          if (data) setSnapshot(data);
        })
        .catch(() => {});
    };

    const connectWs = () => {
      if (wsFailures >= 3) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/client?token=${encodeURIComponent(authToken)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        wsFailures = 0;
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'snapshot' && msg.data) {
            setSnapshot(msg.data);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        wsFailures += 1;
        if (wsFailures < 3) {
          reconnectTimerRef.current = window.setTimeout(connectWs, 2500);
        }
      };
    };

    // Initial REST snapshot fetch + WebSocket subscription + HTTP polling fallback
    fetchSnapshotRest();
    connectWs();
    const pollTimer = window.setInterval(() => {
      if (wsRef.current?.readyState !== WebSocket.OPEN) {
        fetchSnapshotRest();
      }
    }, 4000);

    return () => {
      unmounted = true;
      window.clearInterval(pollTimer);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [authToken]);

  // Keep selectedSymbol synced with available symbols and refresh candles
  useEffect(() => {
    if (!authToken || !snapshot) return;
    const available = snapshot.symbols;
    const valid = available.find((s) => s.symbol === selectedSymbol) ? selectedSymbol : available[0]?.symbol || '';
    if (valid && valid !== selectedSymbol) {
      setSelectedSymbol(valid);
    }
    if (valid) {
      fetchCandles(valid, authToken);
    } else {
      setCandles([]);
    }
  }, [authToken, snapshot?.symbols.length, snapshot?.serverTime, selectedSymbol, fetchCandles]);

  const authedRequest = async (url: string, method: string, body?: unknown) => {
    if (!authToken) return;
    setBannerError(null);
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) {
      setBannerError(data.error || 'Erro ao executar operação.');
      if (data.snapshot) setSnapshot(data.snapshot);
      return;
    }
    if (data && data.aiStatus) {
      setSnapshot(data);
    }
  };

  const handleSelectMode = async (mode: ExecutionMode, confirmReal = false) => {
    if (mode === 'REAL' && !confirmReal) {
      setActiveTab('settings');
      setBannerError(
        'Para segurança financeira, habilite o Modo REAL na seção Configurações após digitar a confirmação explícita.'
      );
      return;
    }
    await authedRequest('/api/mode', 'POST', { mode, confirmReal });
  };

  if (!authStatus.checked) {
    return (
      <div className="min-h-screen bg-[#090B0E] flex items-center justify-center text-xs text-slate-400">
        Inicializando terminal seguro...
      </div>
    );
  }

  if (!authToken) {
    return (
      <AuthGate
        configured={authStatus.configured}
        usesEnvPasscode={authStatus.usesEnvPasscode}
        onAuthenticated={(token) => setAuthToken(token)}
      />
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-[#090B0E] flex items-center justify-center text-xs text-slate-400">
        Sincronizando estado do servidor e banco de dados...
      </div>
    );
  }

  const currentTabTitle = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-[#090B0E] text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 bg-[#0D1015] border-r border-[#1E242E] min-h-screen sticky top-0 h-screen">
        <div className="px-5 py-4 border-b border-[#1E242E]">
          <div className="text-base font-bold tracking-tight text-white whitespace-nowrap">
            AI Trading MT5
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Terminal Automatizado</div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#171C24] text-emerald-400 border border-[#232A35]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#13171E] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'positions' && snapshot.openPositions.length > 0 && (
                  <span className="font-mono-tabular text-[11px] text-emerald-400">
                    {snapshot.openPositions.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#1E242E] space-y-3 text-xs">
          <div className="flex items-center justify-between text-slate-400">
            <span>Modo</span>
            <span
              className={`font-semibold ${
                snapshot.executionMode === 'REAL'
                  ? 'text-red-400'
                  : snapshot.executionMode === 'SIMULATION'
                    ? 'text-amber-400'
                    : 'text-emerald-400'
              }`}
            >
              {snapshot.executionMode === 'SIMULATION' ? 'SIMULAÇÃO' : snapshot.executionMode}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAuthToken(null)}
            className="w-full flex items-center justify-center gap-2 py-2 bg-[#11151B] hover:bg-[#171C24] border border-[#232A35] text-slate-300 rounded-md cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Encerrar Sessão</span>
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Compact Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-[#0D1015] border-b border-[#1E242E] px-4 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Abrir navegação"
            className="p-1.5 rounded-md bg-[#11151B] border border-[#232A35] text-slate-200"
          >
            <Menu className="w-4 h-4" />
          </button>
          <span className="text-sm font-bold text-white whitespace-nowrap truncate">AI Trading MT5</span>
        </div>

        <div className="text-xs font-mono-tabular text-emerald-400 whitespace-nowrap shrink-0">
          {snapshot.account.equity.toFixed(2)} {snapshot.account.currency}
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-[80vw] bg-[#0D1015] border-r border-[#1E242E] h-full flex flex-col p-4 z-10">
            <div className="flex items-center justify-between pb-4 border-b border-[#1E242E]">
              <span className="text-sm font-bold text-white">AI Trading MT5</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 py-4 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-xs font-medium ${
                      active ? 'bg-[#171C24] text-emerald-400' : 'text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={() => setAuthToken(null)}
              className="w-full flex items-center justify-center gap-2 py-2 bg-[#11151B] border border-[#232A35] text-slate-300 rounded-md text-xs"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Encerrar Sessão</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 flex flex-col">
        {/* Desktop Context Top Bar */}
        <div className="hidden lg:flex items-center justify-between gap-8 px-6 py-3.5 bg-[#0D1015] border-b border-[#1E242E]">
          <div className="flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap">
            <span>Terminal</span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-100 font-medium">{currentTabTitle}</span>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono-tabular text-slate-300 whitespace-nowrap shrink-0">
            <span className="inline-flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-slate-500" />
              Saldo {snapshot.account.balance.toFixed(2)} {snapshot.account.currency}
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className={snapshot.account.dailyPnL >= 0 ? 'text-emerald-400' : 'text-red-400'}>
              Dia {snapshot.account.dailyPnL >= 0 ? '+' : ''}
              {snapshot.account.dailyPnL.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-5">
          {bannerError && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-md px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-red-300">
              <span>{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                className="text-red-200 hover:text-white cursor-pointer"
              >
                Fechar
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              snapshot={snapshot}
              selectedSymbol={selectedSymbol}
              onSelectSymbol={setSelectedSymbol}
              candles={candles}
              onControlAi={(action) => authedRequest('/api/ai/control', 'POST', { action })}
              onSelectMode={(m) => handleSelectMode(m)}
              onManualOrder={(symbol, direction, lot) =>
                authedRequest('/api/orders/manual', 'POST', { symbol, direction, lot })
              }
              onNavigateTab={(tab) => setActiveTab(tab as NavTab)}
            />
          )}

          {activeTab === 'assets' && (
            <AssetsView
              symbols={snapshot.symbols}
              onToggleFavorite={(sym, isFavorite) =>
                authedRequest(`/api/symbols/${encodeURIComponent(sym)}`, 'PATCH', { isFavorite })
              }
              onToggleAiEnabled={(sym, aiEnabled) =>
                authedRequest(`/api/symbols/${encodeURIComponent(sym)}`, 'PATCH', { aiEnabled })
              }
              onBulkToggleAi={(aiEnabled) =>
                authedRequest('/api/symbols/bulk-ai', 'POST', { aiEnabled })
              }
              onUpdateCustomLot={(sym, customLot) =>
                authedRequest(`/api/symbols/${encodeURIComponent(sym)}`, 'PATCH', { customLot })
              }
              onInspectSymbol={(sym) => {
                setSelectedSymbol(sym);
                setActiveTab('dashboard');
              }}
            />
          )}

          {activeTab === 'strategies' && (
            <StrategiesView
              strategies={snapshot.strategies}
              onSaveStrategy={(strat: StrategyConfig) =>
                authedRequest(`/api/strategies/${encodeURIComponent(strat.id)}`, 'PUT', strat)
              }
            />
          )}

          {activeTab === 'ai' && (
            <AiEngineView snapshot={snapshot} authToken={authToken} />
          )}

          {activeTab === 'positions' && (
            <OpenPositionsView
              positions={snapshot.openPositions}
              currency={snapshot.account.currency}
              onClosePosition={(ticket) =>
                authedRequest(`/api/positions/${encodeURIComponent(ticket)}/close`, 'POST')
              }
            />
          )}

          {activeTab === 'history' && (
            <HistoryView
              trades={snapshot.tradeHistory}
              currency={snapshot.account.currency}
            />
          )}

          {activeTab === 'risk' && (
            <RiskManagementView
              riskConfig={snapshot.riskConfig}
              currency={snapshot.account.currency}
              onSaveRisk={(cfg: RiskConfig) => authedRequest('/api/risk-config', 'PUT', cfg)}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              snapshot={snapshot}
              authToken={authToken}
              onSaveRisk={(cfg: RiskConfig) => authedRequest('/api/risk-config', 'PUT', cfg)}
              onApplyProfile={(id) =>
                authedRequest(`/api/profiles/${encodeURIComponent(id)}/apply`, 'POST')
              }
              onCreateProfile={(name, description) =>
                authedRequest('/api/profiles', 'POST', { name, description })
              }
              onToggleStrategy={(strat) =>
                authedRequest(`/api/strategies/${encodeURIComponent(strat.id)}`, 'PUT', strat)
              }
              onSelectMode={(m, confirmReal) => handleSelectMode(m, confirmReal)}
            />
          )}
        </div>
      </main>
    </div>
  );
}
