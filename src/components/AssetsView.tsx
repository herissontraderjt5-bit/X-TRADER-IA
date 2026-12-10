import React, { useMemo, useState } from 'react';
import { Star, Search } from 'lucide-react';
import type { SymbolCategory, SymbolInfo } from '../types/trading';

interface AssetsViewProps {
  symbols: SymbolInfo[];
  onToggleFavorite: (symbol: string, nextVal: boolean) => Promise<void>;
  onToggleAiEnabled: (symbol: string, nextVal: boolean) => Promise<void>;
  onBulkToggleAi: (aiEnabled: boolean) => Promise<void>;
  onUpdateCustomLot: (symbol: string, lot: number | null) => Promise<void>;
  onInspectSymbol: (symbol: string) => void;
}

const CATEGORY_LABELS: Record<'ALL' | 'FAVORITES' | SymbolCategory, string> = {
  ALL: 'Todos',
  FAVORITES: 'Favoritos',
  FOREX: 'Forex',
  CRYPTO: 'Criptomoedas',
  METALS: 'Metais',
  INDICES: 'Índices',
  OTHER: 'Outros',
};

export const AssetsView: React.FC<AssetsViewProps> = ({
  symbols,
  onToggleFavorite,
  onToggleAiEnabled,
  onBulkToggleAi,
  onUpdateCustomLot,
  onInspectSymbol,
}) => {
  const [filterCat, setFilterCat] = useState<'ALL' | 'FAVORITES' | SymbolCategory>('ALL');
  const [search, setSearch] = useState('');
  const [editingLot, setEditingLot] = useState<Record<string, string>>({});
  const [bulkBusy, setBulkBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return symbols.filter((s) => {
      if (filterCat === 'FAVORITES' && !s.isFavorite) return false;
      if (filterCat !== 'ALL' && filterCat !== 'FAVORITES' && s.category !== filterCat) return false;
      if (q && !s.symbol.toLowerCase().includes(q) && !s.description.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [symbols, filterCat, search]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white">Ativos Disponíveis e Monitoramento em Tempo Real</h1>
          <p className="text-xs text-slate-400 mt-1">
            Identificação dinâmica de símbolos da corretora respeitando sufixos, lote mínimo/máximo e seleção de favoritos para a IA.
          </p>
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar ativo (ex: EURUSD, XAUUSD)..."
            className="w-full bg-[#11151B] border border-[#232A35] focus:border-emerald-500 focus:outline-none rounded-md pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500"
          />
        </div>
      </div>

      {/* Category Filter Segmented Controls + Bulk AI Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#11151B] border border-[#232A35] rounded-md w-fit">
          {(['ALL', 'FAVORITES', 'FOREX', 'CRYPTO', 'METALS', 'INDICES', 'OTHER'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCat(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterCat === cat ? 'bg-[#1D2430] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        {symbols.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={async () => {
                setBulkBusy(true);
                try {
                  await onBulkToggleAi(true);
                } finally {
                  setBulkBusy(false);
                }
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white cursor-pointer"
            >
              Autorizar Todos ({symbols.length})
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={async () => {
                setBulkBusy(true);
                try {
                  await onBulkToggleAi(false);
                } finally {
                  setBulkBusy(false);
                }
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-md bg-[#11151B] hover:bg-[#1A2029] border border-[#232A35] disabled:opacity-50 text-slate-300 cursor-pointer"
            >
              Desautorizar Todos
            </button>
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-[#11151B] border border-[#232A35] rounded-lg p-10 text-center">
          <p className="text-sm font-medium text-slate-200">Nenhum ativo sincronizado nesta visualização</p>
          <p className="text-xs text-slate-400 mt-1.5 max-w-lg mx-auto">
            Quando conectado ao MetaTrader 5, todos os pares Forex, Criptomoedas, Metais e Índices disponíveis na corretora serão listados automaticamente com seus sufixos reais. Para testar agora, ative o Modo Simulação.
          </p>
        </div>
      ) : (
        <div className="bg-[#11151B] border border-[#232A35] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#232A35] text-slate-400 bg-[#0E1217]">
                  <th className="text-left px-3 py-3 font-medium">Fav</th>
                  <th className="text-left px-3 py-3 font-medium">Ativo</th>
                  <th className="text-right px-3 py-3 font-medium">Preço Atual</th>
                  <th className="text-right px-3 py-3 font-medium">Variação</th>
                  <th className="text-left px-3 py-3 font-medium">Tendência</th>
                  <th className="text-right px-3 py-3 font-medium">Volume</th>
                  <th className="text-right px-3 py-3 font-medium">Volatilidade</th>
                  <th className="text-left px-3 py-3 font-medium">Sinal</th>
                  <th className="text-right px-3 py-3 font-medium">Score IA</th>
                  <th className="text-left px-3 py-3 font-medium">Status da Análise</th>
                  <th className="text-right px-3 py-3 font-medium">Lote Ativo</th>
                  <th className="text-center px-3 py-3 font-medium">Autorizar IA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E242E]">
                {filtered.map((s) => {
                  const lotDisplay =
                    editingLot[s.symbol] !== undefined
                      ? editingLot[s.symbol]
                      : s.customLot !== null
                        ? String(s.customLot)
                        : '';
                  return (
                    <tr key={s.symbol} className="hover:bg-[#161B23] transition-colors">
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(s.symbol, !s.isFavorite)}
                          aria-label={`Favoritar ${s.symbol}`}
                          className={`p-1 rounded cursor-pointer ${s.isFavorite ? 'text-amber-400' : 'text-slate-600 hover:text-slate-300'}`}
                        >
                          <Star className={`w-4 h-4 ${s.isFavorite ? 'fill-current' : ''}`} />
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onInspectSymbol(s.symbol)}
                          className="text-left hover:text-emerald-400 transition-colors cursor-pointer"
                        >
                          <div className="font-semibold text-white">{s.symbol}</div>
                          <div className="text-[11px] text-slate-500">
                            {s.category} · Min {s.volumeMin} / Step {s.volumeStep}
                          </div>
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-200">
                        {s.bid.toFixed(s.digits)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono-tabular ${
                          s.changePct >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {s.changePct >= 0 ? '+' : ''}
                        {s.changePct.toFixed(2)}%
                      </td>
                      <td
                        className={`px-3 py-2.5 font-medium ${
                          s.trend === 'BULLISH'
                            ? 'text-emerald-400'
                            : s.trend === 'BEARISH'
                              ? 'text-red-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {s.trend === 'BULLISH' ? 'Alta' : s.trend === 'BEARISH' ? 'Baixa' : 'Neutra'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-300">
                        <div>{s.volume.toLocaleString()}</div>
                        <div className="text-[10px] text-slate-500">
                          {s.volumeSource === 'REAL_VOLUME' ? 'Vol. Real' : 'Ticks'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-300">
                        {s.volatility.toFixed(3)}%
                      </td>
                      <td
                        className={`px-3 py-2.5 font-semibold ${
                          s.signal === 'BUY'
                            ? 'text-emerald-400'
                            : s.signal === 'SELL'
                              ? 'text-red-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {s.signal === 'BUY' ? 'COMPRA' : s.signal === 'SELL' ? 'VENDA' : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold text-white">
                        {s.aiScore}/100
                      </td>
                      <td className="px-3 py-2.5 text-slate-300 max-w-[180px] truncate">{s.analysisStatus}</td>
                      <td className="px-3 py-2.5 text-right">
                        <input
                          type="number"
                          step={s.volumeStep}
                          min={s.volumeMin}
                          max={s.volumeMax}
                          placeholder="Padrão"
                          value={lotDisplay}
                          onChange={(e) => setEditingLot((p) => ({ ...p, [s.symbol]: e.target.value }))}
                          onBlur={() => {
                            const raw = editingLot[s.symbol];
                            if (raw === undefined) return;
                            const num = raw.trim() === '' ? null : Number(raw);
                            onUpdateCustomLot(s.symbol, num !== null && Number.isFinite(num) ? num : null);
                          }}
                          className="w-20 bg-[#090B0E] border border-[#232A35] rounded px-2 py-1 text-right font-mono-tabular text-slate-200 focus:outline-none focus:border-emerald-500"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => onToggleAiEnabled(s.symbol, !s.aiEnabled)}
                          className={`px-3 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                            s.aiEnabled
                              ? 'bg-emerald-600/20 border border-emerald-500/40 text-emerald-300'
                              : 'bg-[#090B0E] border border-[#232A35] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {s.aiEnabled ? 'Ativo' : 'Inativo'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
