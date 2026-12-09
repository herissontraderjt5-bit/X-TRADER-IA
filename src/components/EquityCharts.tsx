import React from 'react';
import type { ClosedTrade } from '../types/trading';

interface EquityCurveProps {
  points: { label: string; equity: number }[];
  currency?: string;
  height?: number;
}

export const EquityCurveChart: React.FC<EquityCurveProps> = ({
  points,
  currency = 'USD',
  height = 200,
}) => {
  if (points.length < 2) {
    return (
      <div
        style={{ height }}
        className="flex items-center justify-center bg-[#0D1015] border border-[#1E242E] rounded-md text-xs text-slate-500 px-4 text-center"
      >
        A curva de patrimônio será exibida após as primeiras operações concluídas.
      </div>
    );
  }

  const width = 640;
  const padX = 16;
  const padY = 18;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const values = points.map((p) => p.equity);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(maxVal - minVal, 1);

  const coords = points.map((p, idx) => {
    const x = padX + (idx / (points.length - 1)) * plotW;
    const y = padY + ((maxVal - p.equity) / span) * plotH;
    return { x, y, ...p };
  });

  const lineD = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L${coords[coords.length - 1].x.toFixed(1)},${height - padY} L${coords[0].x.toFixed(1)},${height - padY} Z`;
  const isPositive = values[values.length - 1] >= values[0];
  const strokeColor = isPositive ? '#22C55E' : '#EF4444';

  return (
    <div className="bg-[#0D1015] border border-[#1E242E] rounded-md p-3">
      <div className="flex items-center justify-between text-xs mb-2">
        <span className="text-slate-400">Evolução do Patrimônio ({currency})</span>
        <span className={`font-mono-tabular font-medium ${isPositive ? 'text-emerald-400' : 'text-red-400'}`}>
          {values[values.length - 1].toFixed(2)} {currency}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" style={{ height }}>
        <defs>
          <linearGradient id="eqGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.25" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path d={areaD} fill="url(#eqGrad)" />
        <path d={lineD} fill="none" stroke={strokeColor} strokeWidth="2" />
      </svg>
    </div>
  );
};

interface DailyPerformanceBarsProps {
  trades: ClosedTrade[];
  currency?: string;
}

export const DailyPerformanceBars: React.FC<DailyPerformanceBarsProps> = ({ trades, currency = 'USD' }) => {
  const byDay = React.useMemo(() => {
    const map = new Map<string, { pnl: number; wins: number; losses: number }>();
    for (const t of trades) {
      const day = t.closeTime.slice(0, 10);
      const cur = map.get(day) || { pnl: 0, wins: 0, losses: 0 };
      cur.pnl += t.profit;
      if (t.outcome === 'WIN') cur.wins += 1;
      else cur.losses += 1;
      map.set(day, cur);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-14);
  }, [trades]);

  if (byDay.length === 0) {
    return (
      <div className="h-[180px] flex items-center justify-center bg-[#0D1015] border border-[#1E242E] rounded-md text-xs text-slate-500">
        Nenhuma operação registrada para compor o placar diário.
      </div>
    );
  }

  const maxAbs = Math.max(...byDay.map(([, d]) => Math.abs(d.pnl)), 1);

  return (
    <div className="bg-[#0D1015] border border-[#1E242E] rounded-md p-3">
      <div className="flex items-center justify-between text-xs mb-3">
        <span className="text-slate-400">Placar Diário (Últimos {byDay.length} dias)</span>
        <span className="text-slate-500">{currency}</span>
      </div>
      <div className="grid grid-cols-7 sm:grid-cols-14 gap-2 items-end h-[135px] pt-2">
        {byDay.map(([day, info]) => {
          const pct = Math.max(10, Math.round((Math.abs(info.pnl) / maxAbs) * 100));
          const pos = info.pnl >= 0;
          return (
            <div key={day} className="flex flex-col items-center justify-end h-full gap-1 group">
              <span className={`text-[10px] font-mono-tabular ${pos ? 'text-emerald-400' : 'text-red-400'}`}>
                {pos ? '+' : ''}
                {info.pnl.toFixed(0)}
              </span>
              <div className="w-full flex items-end justify-center h-[82px]">
                <div
                  style={{ height: `${pct}%` }}
                  className={`w-full max-w-[22px] rounded-t-sm transition-opacity ${
                    pos ? 'bg-emerald-500/80' : 'bg-red-500/80'
                  }`}
                  title={`${day}: ${info.pnl.toFixed(2)} ${currency} (${info.wins}W / ${info.losses}L)`}
                />
              </div>
              <span className="text-[10px] text-slate-500 font-mono-tabular">{day.slice(5)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
