import React, { useMemo, useState } from 'react';
import { XCircle } from 'lucide-react';
import type { ClosedTrade, OpenPosition } from '../types/trading';
import { DailyPerformanceBars } from './EquityCharts';

interface OpenPositionsViewProps {
  positions: OpenPosition[];
  currency: string;
  onClosePosition: (ticket: string) => Promise<void>;
}

export const OpenPositionsView: React.FC<OpenPositionsViewProps> = ({
  positions,
  currency,
  onClosePosition,
}) => {
  const [closingTicket, setClosingTicket] = useState<string | null>(null);
  const totalFloating = positions.reduce((s, p) => s + p.profit, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Operações Abertas em Tempo Real</h1>
          <p className="text-xs text-slate-400 mt-1">
            Monitoramento contínuo de posições protegidas por Stop Loss, Take Profit, Break-Even e Trailing Stop.
          </p>
        </div>
        <div className="bg-[#11151B] border border-[#232A35] rounded-md px-4 py-2 text-xs">
          <span className="text-slate-400">Resultado Flutuante: </span>
          <span className={`font-mono-tabular font-semibold ${totalFloating >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
            {totalFloating >= 0 ? '+' : ''}
            {totalFloating.toFixed(2)} {currency}
          </span>
        </div>
      </div>

      {positions.length === 0 ? (
        <div className="bg-[#11151B] border border-[#232A35] rounded-lg p-10 text-center text-xs text-slate-400">
          Nenhuma posição aberta no momento.
        </div>
      ) : (
        <div className="bg-[#11151B] border border-[#232A35] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#232A35] bg-[#0E1217] text-slate-400">
                  <th className="text-left px-3 py-3 font-medium">Ticket</th>
                  <th className="text-left px-3 py-3 font-medium">Ativo</th>
                  <th className="text-left px-3 py-3 font-medium">Direção</th>
                  <th className="text-right px-3 py-3 font-medium">Lote</th>
                  <th className="text-right px-3 py-3 font-medium">Entrada</th>
                  <th className="text-right px-3 py-3 font-medium">Atual</th>
                  <th className="text-right px-3 py-3 font-medium">Stop Loss</th>
                  <th className="text-right px-3 py-3 font-medium">Take Profit</th>
                  <th className="text-left px-3 py-3 font-medium">Estratégia</th>
                  <th className="text-right px-3 py-3 font-medium">Resultado</th>
                  <th className="text-center px-3 py-3 font-medium">Status</th>
                  <th className="text-right px-3 py-3 font-medium">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E242E]">
                {positions.map((pos) => (
                  <tr key={pos.ticket} className="hover:bg-[#161B23]">
                    <td className="px-3 py-3 font-mono-tabular text-slate-300">#{pos.ticket}</td>
                    <td className="px-3 py-3 font-semibold text-white">{pos.symbol}</td>
                    <td className={`px-3 py-3 font-semibold ${pos.direction === 'BUY' ? 'text-emerald-400' : 'text-red-400'}`}>
                      {pos.direction}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-tabular text-slate-300">{pos.lot.toFixed(2)}</td>
                    <td className="px-3 py-3 text-right font-mono-tabular text-slate-300">{pos.openPrice}</td>
                    <td className="px-3 py-3 text-right font-mono-tabular text-white">{pos.currentPrice}</td>
                    <td className="px-3 py-3 text-right font-mono-tabular text-red-400">{pos.sl}</td>
                    <td className="px-3 py-3 text-right font-mono-tabular text-emerald-400">{pos.tp}</td>
                    <td className="px-3 py-3 text-slate-300">{pos.strategy}</td>
                    <td className={`px-3 py-3 text-right font-mono-tabular font-semibold ${pos.profit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {pos.profit >= 0 ? '+' : ''}
                      {pos.profit.toFixed(2)}
                    </td>
                    <td className="px-3 py-3 text-center text-slate-400">
                      {pos.confirmedByMt5 ? 'Confirmada' : 'Aguardando'}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        disabled={closingTicket === pos.ticket}
                        onClick={async () => {
                          setClosingTicket(pos.ticket);
                          await onClosePosition(pos.ticket);
                          setClosingTicket(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-600/15 hover:bg-red-600/30 border border-red-500/30 text-red-300 rounded text-xs cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{closingTicket === pos.ticket ? 'Fechando...' : 'Fechar'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

interface HistoryViewProps {
  trades: ClosedTrade[];
  currency: string;
}

export const HistoryView: React.FC<HistoryViewProps> = ({ trades, currency }) => {
  const [dateFilter, setDateFilter] = useState('');
  const [symbolFilter, setSymbolFilter] = useState('');
  const [strategyFilter, setStrategyFilter] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | 'WIN' | 'LOSS'>('ALL');

  const uniqueStrategies = useMemo(
    () => Array.from(new Set(trades.map((t) => t.strategy))).sort(),
    [trades]
  );

  const filtered = useMemo(() => {
    return trades.filter((t) => {
      if (dateFilter && !t.closeTime.startsWith(dateFilter)) return false;
      if (symbolFilter && !t.symbol.toLowerCase().includes(symbolFilter.toLowerCase())) return false;
      if (strategyFilter && t.strategy !== strategyFilter) return false;
      if (outcomeFilter !== 'ALL' && t.outcome !== outcomeFilter) return false;
      return true;
    });
  }, [trades, dateFilter, symbolFilter, strategyFilter, outcomeFilter]);

  const weeklyStats = useMemo(() => {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recent = filtered.filter((t) => new Date(t.closeTime).getTime() >= sevenDaysAgo);
    const net = recent.reduce((s, t) => s + t.profit, 0);
    const wins = recent.filter((t) => t.outcome === 'WIN').length;
    const losses = recent.length - wins;
    return { count: recent.length, net, wins, losses };
  }, [filtered]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">Histórico de Operações e Placar de Desempenho</h1>
        <p className="text-xs text-slate-400 mt-1">
          Registro auditável de entradas, saídas, estratégias responsáveis e resultados financeiros WIN / LOSS.
        </p>
      </div>

      {/* Scoreboard & Daily Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bg-[#11151B] border border-[#232A35] rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-semibold text-white">Placar Semanal (7 dias)</h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-[#0D1015] border border-[#1E242E] rounded p-3">
              <div className="text-slate-400">Resultado Semanal</div>
              <div
                className={`text-base font-semibold font-mono-tabular mt-1 ${
                  weeklyStats.net >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {weeklyStats.net >= 0 ? '+' : ''}
                {weeklyStats.net.toFixed(2)} {currency}
              </div>
            </div>
            <div className="bg-[#0D1015] border border-[#1E242E] rounded p-3">
              <div className="text-slate-400">Placar WIN / LOSS</div>
              <div className="text-base font-semibold font-mono-tabular text-white mt-1">
                <span className="text-emerald-400">{weeklyStats.wins}</span> /{' '}
                <span className="text-red-400">{weeklyStats.losses}</span>
              </div>
            </div>
          </div>
          <div className="text-xs text-slate-400 pt-1">
            Total filtrado: <span className="font-mono-tabular text-slate-200">{filtered.length}</span> operações
          </div>
        </div>

        <div className="lg:col-span-8">
          <DailyPerformanceBars trades={filtered} currency={currency} />
        </div>
      </div>

      {/* Filters */}
      <div className="bg-[#11151B] border border-[#232A35] rounded-lg p-4 flex flex-wrap items-center gap-3 text-xs">
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          aria-label="Filtrar por data"
          className="bg-[#090B0E] border border-[#232A35] rounded px-3 py-1.5 text-slate-200 font-mono-tabular"
        />
        <input
          type="text"
          value={symbolFilter}
          onChange={(e) => setSymbolFilter(e.target.value)}
          placeholder="Filtrar ativo..."
          className="bg-[#090B0E] border border-[#232A35] rounded px-3 py-1.5 text-slate-200"
        />
        <select
          value={strategyFilter}
          onChange={(e) => setStrategyFilter(e.target.value)}
          aria-label="Filtrar por estratégia"
          className="bg-[#090B0E] border border-[#232A35] rounded px-3 py-1.5 text-slate-200"
        >
          <option value="">Todas estratégias</option>
          {uniqueStrategies.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1 p-1 bg-[#090B0E] border border-[#232A35] rounded">
          {(['ALL', 'WIN', 'LOSS'] as const).map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => setOutcomeFilter(o)}
              className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                outcomeFilter === o ? 'bg-[#1D2430] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {o === 'ALL' ? 'Todas' : o === 'WIN' ? 'Positivas (WIN)' : 'Negativas (LOSS)'}
            </button>
          ))}
        </div>
      </div>

      {/* Trades Table */}
      {filtered.length === 0 ? (
        <div className="bg-[#11151B] border border-[#232A35] rounded-lg p-10 text-center text-xs text-slate-400">
          Nenhuma operação encerrada encontrada com os filtros selecionados.
        </div>
      ) : (
        <div className="bg-[#11151B] border border-[#232A35] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#232A35] bg-[#0E1217] text-slate-400">
                  <th className="text-left px-3 py-3 font-medium">Data / Horário</th>
                  <th className="text-left px-3 py-3 font-medium">Ativo</th>
                  <th className="text-left px-3 py-3 font-medium">Direção</th>
                  <th className="text-right px-3 py-3 font-medium">Lote</th>
                  <th className="text-right px-3 py-3 font-medium">Entrada</th>
                  <th className="text-right px-3 py-3 font-medium">Saída</th>
                  <th className="text-right px-3 py-3 font-medium">SL</th>
                  <th className="text-right px-3 py-3 font-medium">TP</th>
                  <th className="text-left px-3 py-3 font-medium">Estratégia</th>
                  <th className="text-right px-3 py-3 font-medium">Resultado</th>
                  <th className="text-center px-3 py-3 font-medium">WIN / LOSS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E242E]">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-[#161B23]">
                    <td className="px-3 py-2.5 font-mono-tabular text-slate-400 whitespace-nowrap">
                      {new Date(t.closeTime).toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-white">{t.symbol}</td>
                    <td className={`px-3 py-2.5 font-semibold ${t.direction === 'BUY' ? 'text-emerald-400' : 'text-red-400'}`}>
                      {t.direction}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-300">{t.lot.toFixed(2)}</td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-300">{t.openPrice}</td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-200">{t.closePrice}</td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-400">{t.sl}</td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-400">{t.tp}</td>
                    <td className="px-3 py-2.5 text-slate-300">{t.strategy}</td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono-tabular font-semibold ${
                        t.profit >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {t.profit >= 0 ? '+' : ''}
                      {t.profit.toFixed(2)} {currency}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-center font-semibold ${
                        t.outcome === 'WIN' ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {t.outcome}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
