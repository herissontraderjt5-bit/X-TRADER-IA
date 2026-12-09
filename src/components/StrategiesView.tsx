import React, { useState } from 'react';
import { Save, Check } from 'lucide-react';
import type { StrategyConfig, Timeframe } from '../types/trading';

interface StrategiesViewProps {
  strategies: StrategyConfig[];
  onSaveStrategy: (strategy: StrategyConfig) => Promise<void>;
}

const TIMEFRAMES: Timeframe[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

const PARAM_LABELS: Record<string, string> = {
  rangeLookbackBars: 'Candles do Range Fimathe',
  breakoutBufferPips: 'Buffer de Rompimento (pips)',
  maxFakeoutWickRatio: 'Máx. Pavio Falsa Ruptura (0–1)',
  requireRetest: 'Exigir Reteste da Zona',
  volumeMaPeriod: 'Período Média de Volume',
  abnormalSpikeMultiplier: 'Multiplicador Volume Anormal (x)',
  absorptionWickRatio: 'Razão Pavio Absorção',
  minDeltaImbalancePct: 'Pressão Mínima (%)',
  swingLookback: 'Janela de Topos/Fundos',
  pinBarWickMultiplier: 'Multiplicador Pavio Pin Bar',
  dojiMaxBodyRatio: 'Corpo Máximo Doji',
  srTolerancePips: 'Tolerância S/R (pips)',
  swingWindow: 'Janela BOS / CHOCH',
  fvgMinGapRatio: 'Mínimo Fair Value Gap (ATR)',
  orderBlockLookback: 'Lookback Order Block',
  detectLiquiditySweep: 'Detectar Liquidity Sweep',
  rsiPeriod: 'Período RSI',
  rsiOversold: 'RSI Sobrevenda',
  rsiOverbought: 'RSI Sobrecompra',
  emaFast: 'EMA Rápida',
  emaSlow: 'EMA Lenta',
  adxMinTrend: 'ADX Mínimo de Tendência',
  bbPeriod: 'Período Bollinger',
  bbStdDev: 'Desvio Padrão Bollinger',
};

export const StrategiesView: React.FC<StrategiesViewProps> = ({ strategies, onSaveStrategy }) => {
  const [drafts, setDrafts] = useState<Record<string, StrategyConfig>>({});
  const [savedId, setSavedId] = useState<string | null>(null);

  const getDraft = (s: StrategyConfig): StrategyConfig => drafts[s.id] || s;

  const updateDraft = (s: StrategyConfig, patch: Partial<StrategyConfig>) => {
    const cur = getDraft(s);
    setDrafts((prev) => ({ ...prev, [s.id]: { ...cur, ...patch } }));
  };

  const updateParam = (s: StrategyConfig, key: string, val: number | boolean | string) => {
    const cur = getDraft(s);
    setDrafts((prev) => ({
      ...prev,
      [s.id]: {
        ...cur,
        params: { ...cur.params, [key]: val },
      },
    }));
  };

  const handleSave = async (s: StrategyConfig) => {
    const target = getDraft(s);
    await onSaveStrategy(target);
    setSavedId(s.id);
    setTimeout(() => setSavedId((cur) => (cur === s.id ? null : cur)), 2000);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">Módulo de Estratégias Configuráveis</h1>
        <p className="text-xs text-slate-400 mt-1">
          Configure critérios individuais de entrada, saída, timeframes, pesos na confluência e filtros de volatilidade e volume para cada metodologia.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {strategies.map((strat) => {
          const d = getDraft(strat);
          return (
            <div key={strat.id} className="bg-[#11151B] border border-[#232A35] rounded-lg p-5 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#1E242E]">
                  <div>
                    <h2 className="text-base font-semibold text-white">{d.name}</h2>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">{d.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const toggled = { ...d, enabled: !d.enabled };
                      updateDraft(strat, { enabled: !d.enabled });
                      onSaveStrategy(toggled);
                    }}
                    className={`px-3.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      d.enabled
                        ? 'bg-emerald-600/20 border border-emerald-500/40 text-emerald-300'
                        : 'bg-[#090B0E] border border-[#232A35] text-slate-400'
                    }`}
                  >
                    {d.enabled ? 'Ativada' : 'Desativada'}
                  </button>
                </div>

                {strat.id === 'VOLUME_ORDER_FLOW' && (
                  <div className="mt-3 text-xs text-slate-300 bg-[#0D1015] border border-[#1E242E] rounded px-3 py-2">
                    Fonte de dados: o motor diferencia automaticamente <strong>Volume Real negociado</strong> (quando fornecido pela corretora/ativo) de <strong>Volume de Ticks</strong>.
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4 text-xs">
                  <div>
                    <label className="block text-slate-400 mb-1">Timeframe Principal</label>
                    <select
                      value={d.timeframe}
                      onChange={(e) => updateDraft(strat, { timeframe: e.target.value as Timeframe })}
                      className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-1.5 text-slate-200 font-mono-tabular"
                    >
                      {TIMEFRAMES.map((tf) => (
                        <option key={tf} value={tf}>
                          {tf}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">Confirmação</label>
                    <select
                      value={d.confirmationTimeframe}
                      onChange={(e) => updateDraft(strat, { confirmationTimeframe: e.target.value as Timeframe })}
                      className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-1.5 text-slate-200 font-mono-tabular"
                    >
                      {TIMEFRAMES.map((tf) => (
                        <option key={tf} value={tf}>
                          {tf}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">Peso Confluência</label>
                    <input
                      type="number"
                      min={5}
                      max={100}
                      value={d.weight}
                      onChange={(e) => updateDraft(strat, { weight: Number(e.target.value) })}
                      className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-1.5 text-slate-200 font-mono-tabular"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">Stop Loss (pips)</label>
                    <input
                      type="number"
                      min={3}
                      value={d.slPips}
                      onChange={(e) => updateDraft(strat, { slPips: Number(e.target.value) })}
                      className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-1.5 text-slate-200 font-mono-tabular"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">Take Profit (pips)</label>
                    <input
                      type="number"
                      min={5}
                      value={d.tpPips}
                      onChange={(e) => updateDraft(strat, { tpPips: Number(e.target.value) })}
                      className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-1.5 text-slate-200 font-mono-tabular"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1">Filtro Volume (x)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={0.5}
                      value={d.volumeFilterMultiplier}
                      onChange={(e) => updateDraft(strat, { volumeFilterMultiplier: Number(e.target.value) })}
                      className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-1.5 text-slate-200 font-mono-tabular"
                    />
                  </div>
                </div>

                {/* Specific strategy parameters */}
                <div className="mt-4 pt-4 border-t border-[#1E242E] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {Object.entries(d.params).map(([key, val]) => (
                    <div key={key} className="flex items-center justify-between gap-2">
                      <label className="text-slate-400 truncate">{PARAM_LABELS[key] || key}</label>
                      {typeof val === 'boolean' ? (
                        <button
                          type="button"
                          onClick={() => updateParam(strat, key, !val)}
                          className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                            val
                              ? 'bg-emerald-600/20 border border-emerald-500/40 text-emerald-300'
                              : 'bg-[#090B0E] border border-[#232A35] text-slate-400'
                          }`}
                        >
                          {val ? 'Sim' : 'Não'}
                        </button>
                      ) : (
                        <input
                          type="number"
                          step="0.05"
                          value={Number(val)}
                          onChange={(e) => updateParam(strat, key, Number(e.target.value))}
                          className="w-24 bg-[#090B0E] border border-[#232A35] rounded px-2 py-1 text-right font-mono-tabular text-slate-200"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-[#1E242E] flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={d.requireTrendConfirmation}
                    onChange={(e) => updateDraft(strat, { requireTrendConfirmation: e.target.checked })}
                    className="accent-emerald-500"
                  />
                  Exigir confirmação de tendência
                </label>

                <button
                  type="button"
                  onClick={() => handleSave(strat)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium rounded-md transition-colors cursor-pointer"
                >
                  {savedId === strat.id ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{savedId === strat.id ? 'Salvo' : 'Salvar Estratégia'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
