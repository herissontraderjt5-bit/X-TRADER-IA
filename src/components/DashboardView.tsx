import React from 'react';
import { Play, Pause, AlertTriangle, CheckCircle2, Wifi, WifiOff } from 'lucide-react';
import type {
  AIStatus,
  Candle,
  ExecutionMode,
  TerminalSnapshot,
} from '../types/trading';
import { CandlestickChart } from './CandlestickChart';
import { EquityCurveChart } from './EquityCharts';

interface DashboardViewProps {
  snapshot: TerminalSnapshot;
  selectedSymbol: string;
  onSelectSymbol: (sym: string) => void;
  candles: Candle[];
  onControlAi: (action: 'START' | 'PAUSE' | 'STOP') => Promise<void>;
  onSelectMode: (mode: ExecutionMode) => Promise<void>;
  onManualOrder: (symbol: string, direction: 'BUY' | 'SELL', lot: number) => Promise<void>;
  onNavigateTab: (tab: string) => void;
}

const AI_STATUS_META: Record<AIStatus, { label: string; tone: string }> = {
  DISABLED: { label: 'IA DESATIVADA', tone: 'text-slate-400' },
  ANALYZING: { label: 'IA ANALISANDO', tone: 'text-emerald-400' },
  TRADING: { label: 'IA OPERANDO', tone: 'text-emerald-400' },
  PAUSED: { label: 'IA EM PAUSA', tone: 'text-amber-400' },
  DAILY_LIMIT_REACHED: { label: 'LIMITE DIÁRIO ATINGIDO', tone: 'text-red-400' },
  CONNECTION_ERROR: { label: 'ERRO DE CONEXÃO', tone: 'text-red-400' },
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  snapshot,
  selectedSymbol,
  onSelectSymbol,
  candles,
  onControlAi,
  onSelectMode,
  onManualOrder,
  onNavigateTab,
}) => {
  const { account, aiStatus, aiStatusReason, executionMode, connectionStatus, symbols, openPositions, tradeHistory, riskConfig } =
    snapshot;

  const [manualLot, setManualLot] = React.useState<string>('');
  const [manualSubmitting, setManualSubmitting] = React.useState<'BUY' | 'SELL' | null>(null);
  const [manualFeedback, setManualFeedback] = React.useState<string | null>(null);

  const isRunning = aiStatus === 'ANALYZING' || aiStatus === 'TRADING';
  const statusInfo = AI_STATUS_META[aiStatus];
  const activeSymbolInfo = symbols.find((s) => s.symbol === selectedSymbol) || symbols[0];
  const activeConfluence = activeSymbolInfo ? snapshot.latestConfluences[activeSymbolInfo.symbol] ?? null : null;

  const equityPoints = React.useMemo(() => {
    const startEq = Math.max(0, account.balance - account.cumulativePnL);
    let running = startEq;
    const ordered = [...tradeHistory].reverse().slice(-30);
    const pts = [{ label: 'Início', equity: startEq }];
    for (const t of ordered) {
      running += t.profit;
      pts.push({ label: t.closeTime.slice(11, 16), equity: Number(running.toFixed(2)) });
    }
    return pts;
  }, [tradeHistory, account.balance, account.cumulativePnL]);

  const kpis = [
    { label: 'Saldo atual', value: `${account.balance.toFixed(2)} ${account.currency}`, tone: 'text-white' },
    {
      label: 'Equity (Patrimônio)',
      value: `${account.equity.toFixed(2)} ${account.currency}`,
      tone: account.equity >= account.balance ? 'text-emerald-400' : 'text-red-400',
    },
    { label: 'Margem disponível', value: `${account.freeMargin.toFixed(2)} ${account.currency}`, tone: 'text-slate-200' },
    { label: 'Margem utilizada', value: `${account.marginUsed.toFixed(2)} ${account.currency}`, tone: 'text-slate-200' },
    { label: 'Nível de margem', value: account.marginLevel > 0 ? `${account.marginLevel.toFixed(1)}%` : '—', tone: 'text-slate-200' },
    {
      label: 'Resultado do dia',
      value: `${account.dailyPnL >= 0 ? '+' : ''}${account.dailyPnL.toFixed(2)} ${account.currency}`,
      tone: account.dailyPnL >= 0 ? 'text-emerald-400' : 'text-red-400',
    },
    { label: 'Operações realizadas', value: String(account.totalTrades), tone: 'text-white' },
    { label: 'Positivas (WIN)', value: String(account.wins), tone: 'text-emerald-400' },
    { label: 'Negativas (LOSS)', value: String(account.losses), tone: 'text-red-400' },
    { label: 'Taxa de acerto', value: `${account.winRate.toFixed(1)}%`, tone: account.winRate >= 50 ? 'text-emerald-400' : 'text-slate-200' },
    {
      label: 'Resultado acumulado',
      value: `${account.cumulativePnL >= 0 ? '+' : ''}${account.cumulativePnL.toFixed(2)} ${account.currency}`,
      tone: account.cumulativePnL >= 0 ? 'text-emerald-400' : 'text-red-400',
    },
    {
      label: 'Conexão MT5',
      value:
        connectionStatus === 'CONNECTED_EA'
          ? 'EA Conectado'
          : connectionStatus === 'SIMULATION_ACTIVE'
            ? 'Sandbox Simulação'
            : 'Desconectado',
      tone:
        connectionStatus === 'CONNECTED_EA'
          ? 'text-emerald-400'
          : connectionStatus === 'SIMULATION_ACTIVE'
            ? 'text-amber-400'
            : 'text-red-400',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Primary AI Control Center */}
      <section className="bg-[#11151B] border border-[#232A35] rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                {connectionStatus === 'CONNECTED_EA' ? (
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                )}
                {account.brokerName}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">Conta {account.accountNumber}</span>
              <span aria-hidden="true">·</span>
              <span>Perfil {snapshot.activeProfileName}</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <span className={`text-base font-semibold tracking-tight ${statusInfo.tone}`}>
                {statusInfo.label}
              </span>
              {aiStatusReason && (
                <>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-xs text-slate-300">{aiStatusReason}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Segmented Mode Selector */}
            <div className="flex items-center p-1 bg-[#090B0E] border border-[#232A35] rounded-md">
              {(['DEMO', 'SIMULATION', 'BACKTEST', 'REAL'] as ExecutionMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => (m === 'BACKTEST' ? onNavigateTab('ai') : onSelectMode(m))}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    executionMode === m
                      ? m === 'REAL'
                        ? 'bg-red-600 text-white'
                        : 'bg-[#1D2430] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m === 'SIMULATION' ? 'SIMULAÇÃO' : m}
                </button>
              ))}
            </div>

            {!isRunning ? (
              <button
                type="button"
                onClick={() => onControlAi('START')}
                className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs sm:text-sm px-5 py-2.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>INICIAR INTELIGÊNCIA ARTIFICIAL</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onControlAi('PAUSE')}
                className="flex items-center gap-2 bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs sm:text-sm px-5 py-2.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Pause className="w-4 h-4 fill-current" />
                <span>PAUSAR INTELIGÊNCIA ARTIFICIAL</span>
              </button>
            )}
          </div>
        </div>

        {/* Honest MT5 Connection Notice when Disconnected in DEMO/REAL */}
        {(executionMode === 'DEMO' || executionMode === 'REAL') && connectionStatus === 'DISCONNECTED' && (
          <div className="mt-4 pt-4 border-t border-[#1E242E] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-slate-300">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Nenhum dado real fictício é exibido sem conexão ativa. Conecte o Expert Advisor no MetaTrader 5 Desktop (mesma conta de <span className="text-slate-100">web.metatrader.app/terminal</span>) ou altere para <strong>SIMULAÇÃO</strong> para testar o motor de IA agora.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onSelectMode('SIMULATION')}
                className="px-3 py-1.5 text-xs font-medium bg-[#171C24] hover:bg-[#1F2631] border border-[#2A3342] text-slate-200 rounded-md whitespace-nowrap cursor-pointer"
              >
                Testar em Simulação
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('settings')}
                className="px-3 py-1.5 text-xs font-medium bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 text-emerald-300 rounded-md whitespace-nowrap cursor-pointer"
              >
                Conectar MT5 EA
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 12 Account & Performance KPIs */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="bg-[#11151B] border border-[#232A35] rounded-md px-4 py-3.5">
            <div className="text-xs text-slate-400 truncate">{kpi.label}</div>
            <div className={`text-base font-semibold font-mono-tabular mt-1 truncate ${kpi.tone}`}>
              {kpi.value}
            </div>
          </div>
        ))}
      </section>

      {/* Chart + Active Confluence Breakdown */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 bg-[#11151B] border border-[#232A35] rounded-lg p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Gráfico Operacional e Leitura de Confluência</h2>
              <p className="text-xs text-slate-400">
                Timeframe {riskConfig.primaryTimeframe} · Confirmação {riskConfig.confirmationTimeframe} · Pontuação mínima {riskConfig.minAiScore}/100
              </p>
            </div>
            {symbols.length > 0 && (
              <select
                value={activeSymbolInfo?.symbol || ''}
                onChange={(e) => onSelectSymbol(e.target.value)}
                aria-label="Selecionar ativo no gráfico"
                className="bg-[#090B0E] border border-[#232A35] text-xs font-mono-tabular text-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:border-emerald-500"
              >
                {symbols.slice(0, 30).map((s) => (
                  <option key={s.symbol} value={s.symbol}>
                    {s.symbol} ({s.category})
                  </option>
                ))}
              </select>
            )}
          </div>

          <CandlestickChart
            symbol={activeSymbolInfo?.symbol || 'MT5'}
            digits={activeSymbolInfo?.digits ?? 5}
            candles={candles}
            confluence={activeConfluence}
          />

          {/* Manual Order Test Bar (Compra / Venda) */}
          {activeSymbolInfo && (
            <div className="pt-3 border-t border-[#1E242E] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span className="font-semibold text-white">Ordem Manual ({activeSymbolInfo.symbol})</span>
                <span className="text-slate-500">·</span>
                <label htmlFor="manual-lot-input" className="text-slate-400">
                  Lote:
                </label>
                <input
                  id="manual-lot-input"
                  type="number"
                  min={activeSymbolInfo.volumeMin || 0.01}
                  max={activeSymbolInfo.volumeMax || 100}
                  step={activeSymbolInfo.volumeStep || 0.01}
                  value={manualLot !== '' ? manualLot : String(activeSymbolInfo.customLot ?? riskConfig.defaultLot)}
                  onChange={(e) => setManualLot(e.target.value)}
                  className="w-20 bg-[#090B0E] border border-[#232A35] rounded px-2 py-1 text-xs font-mono-tabular text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex items-center gap-2">
                {manualFeedback && (
                  <span className="text-[11px] text-emerald-400 mr-1">{manualFeedback}</span>
                )}
                <button
                  type="button"
                  disabled={manualSubmitting !== null}
                  onClick={async () => {
                    const lotVal = Number(manualLot !== '' ? manualLot : activeSymbolInfo.customLot ?? riskConfig.defaultLot);
                    setManualSubmitting('BUY');
                    setManualFeedback(null);
                    try {
                      await onManualOrder(activeSymbolInfo.symbol, 'BUY', lotVal);
                      setManualFeedback(`Ordem COMPRA (${activeSymbolInfo.symbol}) enviada!`);
                    } finally {
                      setManualSubmitting(null);
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                >
                  {manualSubmitting === 'BUY' ? 'Enviando...' : 'Comprar (BUY)'}
                </button>
                <button
                  type="button"
                  disabled={manualSubmitting !== null}
                  onClick={async () => {
                    const lotVal = Number(manualLot !== '' ? manualLot : activeSymbolInfo.customLot ?? riskConfig.defaultLot);
                    setManualSubmitting('SELL');
                    setManualFeedback(null);
                    try {
                      await onManualOrder(activeSymbolInfo.symbol, 'SELL', lotVal);
                      setManualFeedback(`Ordem VENDA (${activeSymbolInfo.symbol}) enviada!`);
                    } finally {
                      setManualSubmitting(null);
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-md bg-red-600 hover:bg-red-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                >
                  {manualSubmitting === 'SELL' ? 'Enviando...' : 'Vender (SELL)'}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="xl:col-span-4 bg-[#11151B] border border-[#232A35] rounded-lg p-4 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-[#1E242E]">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Confluência {activeSymbolInfo?.symbol || '—'}
                </h2>
                <p className="text-xs text-slate-400">Critérios simultâneos avaliados</p>
              </div>
              {activeConfluence && (
                <div className="text-right">
                  <div className="text-lg font-bold font-mono-tabular text-white">
                    {activeConfluence.score}/100
                  </div>
                  <div
                    className={`text-xs font-medium ${
                      activeConfluence.direction === 'BUY'
                        ? 'text-emerald-400'
                        : activeConfluence.direction === 'SELL'
                          ? 'text-red-400'
                          : 'text-slate-400'
                    }`}
                  >
                    {activeConfluence.direction === 'BUY'
                      ? 'COMPRA'
                      : activeConfluence.direction === 'SELL'
                        ? 'VENDA'
                        : 'NEUTRO'}
                  </div>
                </div>
              )}
            </div>

            <div className="divide-y divide-[#1E242E] mt-2">
              {activeConfluence && activeConfluence.checks.length > 0 ? (
                activeConfluence.checks.map((ch) => (
                  <div key={ch.strategyId} className="py-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-200">{ch.strategyName}</span>
                      <span
                        className={`font-medium ${
                          ch.status === 'CONFIRMED'
                            ? 'text-emerald-400'
                            : ch.status === 'AGAINST'
                              ? 'text-red-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {ch.status === 'CONFIRMED'
                          ? 'Confirmado'
                          : ch.status === 'AGAINST'
                            ? 'Divergente'
                            : ch.status === 'DISABLED'
                              ? 'Desativada'
                              : 'Neutro'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">{ch.details}</p>
                  </div>
                ))
              ) : (
                <div className="py-8 text-center text-xs text-slate-500">
                  Aguardando candles para calcular a confluência das 5 estratégias.
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-[#1E242E] text-xs text-slate-400 flex items-center justify-between">
            <span>Stop diário: -${riskConfig.dailyStopLossMoney} · Meta: +${riskConfig.dailyTakeProfitMoney}</span>
            <button
              type="button"
              onClick={() => onNavigateTab('risk')}
              className="text-emerald-400 hover:underline cursor-pointer"
            >
              Ajustar limites
            </button>
          </div>
        </div>
      </section>

      {/* Equity Curve + Active Positions Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6">
          <EquityCurveChart points={equityPoints} currency={account.currency} height={200} />
        </div>

        <div className="lg:col-span-6 bg-[#11151B] border border-[#232A35] rounded-lg p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-white">
              Operações Abertas ({openPositions.length}/{riskConfig.maxSimultaneousPositions})
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('positions')}
              className="text-xs text-emerald-400 hover:underline cursor-pointer"
            >
              Gerenciar posições
            </button>
          </div>

          {openPositions.length === 0 ? (
            <div className="h-[160px] flex flex-col items-center justify-center text-center text-xs text-slate-500 border border-dashed border-[#232A35] rounded-md px-4">
              <CheckCircle2 className="w-5 h-5 text-slate-600 mb-2" />
              Nenhuma posição aberta no momento. A IA aguarda sinais acima de {riskConfig.minAiScore}/100 dentro dos limites de risco.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-400 border-b border-[#1E242E]">
                    <th className="text-left py-2 font-medium">Ativo</th>
                    <th className="text-left py-2 font-medium">Direção</th>
                    <th className="text-right py-2 font-medium">Lote</th>
                    <th className="text-right py-2 font-medium">Entrada</th>
                    <th className="text-right py-2 font-medium">Lucro</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E242E]">
                  {openPositions.slice(0, 5).map((pos) => (
                    <tr key={pos.ticket} className="hover:bg-[#171C24]">
                      <td className="py-2 font-medium text-white">{pos.symbol}</td>
                      <td className={`py-2 font-medium ${pos.direction === 'BUY' ? 'text-emerald-400' : 'text-red-400'}`}>
                        {pos.direction}
                      </td>
                      <td className="py-2 text-right font-mono-tabular text-slate-300">{pos.lot.toFixed(2)}</td>
                      <td className="py-2 text-right font-mono-tabular text-slate-300">{pos.openPrice}</td>
                      <td className={`py-2 text-right font-mono-tabular font-medium ${pos.profit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {pos.profit >= 0 ? '+' : ''}
                        {pos.profit.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
