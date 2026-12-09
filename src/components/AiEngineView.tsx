import React, { useState } from 'react';
import { Play, ShieldAlert } from 'lucide-react';
import type { BacktestResult, TerminalSnapshot, Timeframe } from '../types/trading';
import { EquityCurveChart } from './EquityCharts';

interface AiEngineViewProps {
  snapshot: TerminalSnapshot;
  authToken: string;
}

export const AiEngineView: React.FC<AiEngineViewProps> = ({ snapshot, authToken }) => {
  const confluences = Object.values(snapshot.latestConfluences).sort((a, b) => b.score - a.score);

  const [btSymbol, setBtSymbol] = useState(snapshot.symbols[0]?.symbol || 'EURUSD');
  const [btTimeframe, setBtTimeframe] = useState<Timeframe>(snapshot.riskConfig.primaryTimeframe);
  const [btBalance, setBtBalance] = useState(500);
  const [btLoading, setBtLoading] = useState(false);
  const [btResult, setBtResult] = useState<BacktestResult | null>(null);
  const [btError, setBtError] = useState<string | null>(null);

  const runBacktest = async () => {
    setBtLoading(true);
    setBtError(null);
    try {
      const res = await fetch('/api/backtest/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          symbol: btSymbol,
          timeframe: btTimeframe,
          initialBalance: btBalance,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBtError(data.error || 'Erro ao executar backtest.');
      } else {
        setBtResult(data);
      }
    } catch {
      setBtError('Erro de rede ao executar backtest.');
    } finally {
      setBtLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white">Motor de Inteligência Artificial e Confluência</h1>
          <p className="text-xs text-slate-400 mt-1">
            Pontuação de 0 a 100 baseada na qualidade técnica dos critérios simultâneos (não representa garantia de acerto). Mínimo autorizado: {snapshot.riskConfig.minAiScore}/100.
          </p>
        </div>
      </div>

      {/* Confluence Matrix */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-200">Avaliação Simultânea por Ativo</h2>
        {confluences.length === 0 ? (
          <div className="bg-[#11151B] border border-[#232A35] rounded-lg p-8 text-center text-xs text-slate-400">
            Nenhuma análise calculada ainda. Conecte o MT5 ou selecione o Modo Simulação para visualizar a pontuação em tempo real.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {confluences.slice(0, 9).map((c) => (
              <div key={c.symbol} className="bg-[#11151B] border border-[#232A35] rounded-lg p-4 space-y-3">
                <div className="flex items-start justify-between border-b border-[#1E242E] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-base font-semibold text-white">{c.symbol}</span>
                      <span className="text-xs text-slate-500">· {c.timeframe}</span>
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      Tendência: {c.trend === 'BULLISH' ? 'Alta' : c.trend === 'BEARISH' ? 'Baixa' : 'Neutra'} · Volatilidade: {c.volatilityState}
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`text-lg font-bold font-mono-tabular ${
                        c.meetsMinimumScore ? 'text-emerald-400' : 'text-slate-200'
                      }`}
                    >
                      {c.score}/100
                    </div>
                    <div
                      className={`text-xs font-semibold ${
                        c.direction === 'BUY'
                          ? 'text-emerald-400'
                          : c.direction === 'SELL'
                            ? 'text-red-400'
                            : 'text-slate-500'
                      }`}
                    >
                      {c.direction === 'BUY' ? 'COMPRA' : c.direction === 'SELL' ? 'VENDA' : 'AGUARDANDO'}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5 text-xs">
                  {c.checks.map((ch) => (
                    <div key={ch.strategyId} className="flex items-center justify-between">
                      <span className="text-slate-300">{ch.strategyName}</span>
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
                  ))}
                </div>

                <div className="pt-2 border-t border-[#1E242E] text-[11px] text-slate-400 flex items-center justify-between">
                  <span>{c.volumeSource === 'REAL_VOLUME' ? 'Volume Real' : 'Volume de Ticks'}</span>
                  <span className={c.meetsMinimumScore ? 'text-emerald-400 font-medium' : 'text-slate-500'}>
                    {c.meetsMinimumScore ? 'Acima do mínimo' : `Abaixo de ${snapshot.riskConfig.minAiScore}/100`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Backtest Runner */}
      <section className="bg-[#11151B] border border-[#232A35] rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-[#1E242E]">
          <div>
            <h2 className="text-base font-semibold text-white">Modo Backtest — Validação Histórica das Estratégias</h2>
            <p className="text-xs text-slate-400 mt-1">
              Testa a confluência atual, Stop Loss diário, Meta diária, Trailing Stop e Break-Even sobre série histórica de candles antes de operar em conta real.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Ativo</label>
              <input
                type="text"
                value={btSymbol}
                onChange={(e) => setBtSymbol(e.target.value.toUpperCase())}
                className="w-28 bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-2 text-white font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Timeframe</label>
              <select
                value={btTimeframe}
                onChange={(e) => setBtTimeframe(e.target.value as Timeframe)}
                className="bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-2 text-white font-mono-tabular"
              >
                {(['M5', 'M15', 'M30', 'H1', 'H4'] as Timeframe[]).map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Saldo Inicial ($)</label>
              <input
                type="number"
                min={50}
                value={btBalance}
                onChange={(e) => setBtBalance(Number(e.target.value))}
                className="w-28 bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-2 text-white font-mono-tabular"
              />
            </div>
            <button
              type="button"
              onClick={runBacktest}
              disabled={btLoading}
              className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium px-4 py-2 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{btLoading ? 'Processando...' : 'Executar Backtest'}</span>
            </button>
          </div>
        </div>

        {btError && <div className="text-xs text-red-400">{btError}</div>}

        {btResult && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
              <div className="bg-[#0D1015] border border-[#1E242E] rounded p-3">
                <div className="text-slate-400">Candles analisados</div>
                <div className="text-sm font-semibold font-mono-tabular text-white mt-1">{btResult.totalBars}</div>
              </div>
              <div className="bg-[#0D1015] border border-[#1E242E] rounded p-3">
                <div className="text-slate-400">Operações</div>
                <div className="text-sm font-semibold font-mono-tabular text-white mt-1">
                  {btResult.totalTrades} ({btResult.wins}W / {btResult.losses}L)
                </div>
              </div>
              <div className="bg-[#0D1015] border border-[#1E242E] rounded p-3">
                <div className="text-slate-400">Taxa de acerto</div>
                <div className="text-sm font-semibold font-mono-tabular text-emerald-400 mt-1">{btResult.winRate}%</div>
              </div>
              <div className="bg-[#0D1015] border border-[#1E242E] rounded p-3">
                <div className="text-slate-400">Lucro Líquido</div>
                <div
                  className={`text-sm font-semibold font-mono-tabular mt-1 ${
                    btResult.netProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {btResult.netProfit >= 0 ? '+' : ''}
                  {btResult.netProfit.toFixed(2)} USD
                </div>
              </div>
              <div className="bg-[#0D1015] border border-[#1E242E] rounded p-3">
                <div className="text-slate-400">Profit Factor</div>
                <div className="text-sm font-semibold font-mono-tabular text-white mt-1">{btResult.profitFactor}</div>
              </div>
              <div className="bg-[#0D1015] border border-[#1E242E] rounded p-3">
                <div className="text-slate-400">Drawdown Máximo</div>
                <div className="text-sm font-semibold font-mono-tabular text-amber-400 mt-1">
                  {btResult.maxDrawdown}% · Bloq. risco: {btResult.blockedByRiskCount}
                </div>
              </div>
            </div>

            <EquityCurveChart
              points={btResult.equityCurve.map((p) => ({ label: String(p.index), equity: p.equity }))}
              currency="USD"
              height={180}
            />
          </div>
        )}
      </section>

      {/* AI Audit Decision Logs */}
      <section className="bg-[#11151B] border border-[#232A35] rounded-lg p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">Logs Detalhados de Decisões da IA</h2>
          <span className="text-xs text-slate-400">Últimos {snapshot.aiLogs.length} eventos</span>
        </div>

        {snapshot.aiLogs.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Nenhuma decisão registrada ainda. Inicie a IA para auditar cada leitura de confluência e validação de risco.
          </div>
        ) : (
          <div className="divide-y divide-[#1E242E] max-h-[380px] overflow-y-auto pr-1">
            {snapshot.aiLogs.map((log) => (
              <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-tabular text-slate-500">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                    <span className="font-semibold text-white">{log.symbol}</span>
                    <span
                      className={`font-medium ${
                        log.direction === 'BUY'
                          ? 'text-emerald-400'
                          : log.direction === 'SELL'
                            ? 'text-red-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {log.direction}
                    </span>
                    <span className="font-mono-tabular text-slate-300">Score {log.score}/100</span>
                    <span className="text-slate-500">· {log.mode}</span>
                  </div>
                  <p className="text-slate-300">{log.reason}</p>
                </div>

                <span
                  className={`text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                    log.action === 'EXECUTED' || log.action === 'QUEUED_MT5'
                      ? 'text-emerald-400'
                      : log.action === 'BLOCKED_RISK' || log.action === 'ORDER_FAILED'
                        ? 'text-red-400'
                        : 'text-amber-400'
                  }`}
                >
                  {log.action === 'BLOCKED_RISK' && <ShieldAlert className="w-3.5 h-3.5" />}
                  {log.action}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
