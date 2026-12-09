import React, { useMemo, useState } from 'react';
import type { Candle, ConfluenceAnalysis } from '../types/trading';

interface CandlestickChartProps {
  symbol: string;
  digits: number;
  candles: Candle[];
  confluence: ConfluenceAnalysis | null;
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  symbol,
  digits,
  candles,
  confluence,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const visible = useMemo(() => candles.slice(-70), [candles]);

  const metrics = useMemo(() => {
    if (visible.length === 0) return null;
    const highs = visible.map((c) => c.high);
    const lows = visible.map((c) => c.low);
    const maxP = Math.max(...highs);
    const minP = Math.min(...lows);
    const pad = (maxP - minP) * 0.1 || maxP * 0.001;
    const topP = maxP + pad;
    const botP = minP - pad;
    const maxVol = Math.max(...visible.map((c) => (c.realVolume > 0 ? c.realVolume : c.tickVolume)), 1);

    // Simple EMA9 & EMA21 overlay
    const closes = visible.map((c) => c.close);
    const calcEma = (p: number) => {
      const k = 2 / (p + 1);
      const res: number[] = [closes[0]];
      for (let i = 1; i < closes.length; i++) {
        res.push(closes[i] * k + res[i - 1] * (1 - k));
      }
      return res;
    };
    const ema9 = calcEma(9);
    const ema21 = calcEma(21);

    // Fimathe reference box from confluence if available
    const fimatheCheck = confluence?.checks.find((c) => c.strategyId === 'FIMATHE');
    const rangeHigh = typeof fimatheCheck?.indicators?.rangeHigh === 'number' ? fimatheCheck.indicators.rangeHigh : null;
    const rangeLow = typeof fimatheCheck?.indicators?.rangeLow === 'number' ? fimatheCheck.indicators.rangeLow : null;

    return { topP, botP, maxVol, ema9, ema21, rangeHigh, rangeLow };
  }, [visible, confluence]);

  if (!metrics || visible.length === 0) {
    return (
      <div className="h-[340px] flex flex-col items-center justify-center text-center px-6 bg-[#0D1015] border border-[#1E242E] rounded-md">
        <p className="text-sm font-medium text-slate-300">Sem série de candles para {symbol || 'o ativo'}</p>
        <p className="text-xs text-slate-500 mt-1 max-w-md">
          Conecte o Expert Advisor no MetaTrader 5 ou ative o Modo Simulação na barra superior para visualizar o gráfico e a leitura em tempo real.
        </p>
      </div>
    );
  }

  const width = 920;
  const height = 340;
  const padLeft = 14;
  const padRight = 74;
  const padTop = 18;
  const chartH = 236;
  const volTop = 266;
  const volH = 56;
  const plotW = width - padLeft - padRight;
  const stepX = plotW / visible.length;
  const candleW = Math.max(3, Math.min(9, stepX * 0.62));

  const yOf = (price: number) => {
    const ratio = (metrics.topP - price) / Math.max(metrics.topP - metrics.botP, 1e-9);
    return padTop + ratio * chartH;
  };

  const emaPath = (arr: number[]) =>
    arr
      .map((val, idx) => {
        const x = padLeft + idx * stepX + stepX / 2;
        const y = yOf(val);
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const hovered = hoverIdx !== null && visible[hoverIdx] ? visible[hoverIdx] : visible[visible.length - 1];
  const hasRealVol = visible.some((c) => c.realVolume > 0);
  const gridPrices = [0, 0.25, 0.5, 0.75, 1].map((r) => metrics.topP - r * (metrics.topP - metrics.botP));

  return (
    <div className="bg-[#0D1015] border border-[#1E242E] rounded-md p-3">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 mb-2 border-b border-[#1E242E] text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-white">{symbol}</span>
          <span className="text-slate-500">·</span>
          <span className="font-mono-tabular text-slate-300">
            O {hovered.open.toFixed(digits)} · H {hovered.high.toFixed(digits)} · L {hovered.low.toFixed(digits)} · C{' '}
            <span className={hovered.close >= hovered.open ? 'text-emerald-400' : 'text-red-400'}>
              {hovered.close.toFixed(digits)}
            </span>
          </span>
        </div>
        <div className="flex items-center gap-3 text-slate-400">
          <span>EMA 9 (Verde) / EMA 21 (Âmbar)</span>
          <span className="text-slate-600">·</span>
          <span>Fonte: {hasRealVol ? 'Volume Real' : 'Volume de Ticks'}</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[300px] sm:h-[330px] select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal Price Grid */}
        {gridPrices.map((p, idx) => {
          const y = yOf(p);
          return (
            <g key={idx}>
              <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#181D26" strokeWidth="1" />
              <text
                x={width - padRight + 6}
                y={y + 3}
                fill="#64748B"
                fontSize="10"
                className="font-mono-tabular"
              >
                {p.toFixed(digits)}
              </text>
            </g>
          );
        })}

        {/* Fimathe Range Levels */}
        {metrics.rangeHigh !== null && metrics.rangeHigh <= metrics.topP && metrics.rangeHigh >= metrics.botP && (
          <line
            x1={padLeft}
            y1={yOf(metrics.rangeHigh)}
            x2={width - padRight}
            y2={yOf(metrics.rangeHigh)}
            stroke="#22C55E"
            strokeOpacity="0.45"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
        )}
        {metrics.rangeLow !== null && metrics.rangeLow <= metrics.topP && metrics.rangeLow >= metrics.botP && (
          <line
            x1={padLeft}
            y1={yOf(metrics.rangeLow)}
            x2={width - padRight}
            y2={yOf(metrics.rangeLow)}
            stroke="#EF4444"
            strokeOpacity="0.45"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
        )}

        {/* EMA overlays */}
        <path d={emaPath(metrics.ema21)} fill="none" stroke="#D97706" strokeWidth="1.25" strokeOpacity="0.85" />
        <path d={emaPath(metrics.ema9)} fill="none" stroke="#22C55E" strokeWidth="1.25" strokeOpacity="0.9" />

        {/* Candlesticks + Volume Bars */}
        {visible.map((c, idx) => {
          const xCenter = padLeft + idx * stepX + stepX / 2;
          const isUp = c.close >= c.open;
          const color = isUp ? '#22C55E' : '#EF4444';
          const yHigh = yOf(c.high);
          const yLow = yOf(c.low);
          const yOpen = yOf(c.open);
          const yClose = yOf(c.close);
          const bodyTop = Math.min(yOpen, yClose);
          const bodyH = Math.max(1.5, Math.abs(yOpen - yClose));

          const vol = c.realVolume > 0 ? c.realVolume : c.tickVolume;
          const barH = Math.max(2, (vol / metrics.maxVol) * volH);

          return (
            <g
              key={c.time + '_' + idx}
              onMouseEnter={() => setHoverIdx(idx)}
              className="cursor-crosshair"
            >
              {hoverIdx === idx && (
                <line
                  x1={xCenter}
                  y1={padTop}
                  x2={xCenter}
                  y2={volTop + volH}
                  stroke="#334155"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              )}
              <line x1={xCenter} y1={yHigh} x2={xCenter} y2={yLow} stroke={color} strokeWidth="1.2" />
              <rect
                x={xCenter - candleW / 2}
                y={bodyTop}
                width={candleW}
                height={bodyH}
                fill={color}
                rx="0.5"
              />
              <rect
                x={xCenter - candleW / 2}
                y={volTop + volH - barH}
                width={candleW}
                height={barH}
                fill={color}
                fillOpacity="0.35"
              />
            </g>
          );
        })}

        {/* Last Price Line */}
        {visible.length > 0 && (
          <g>
            <line
              x1={padLeft}
              y1={yOf(visible[visible.length - 1].close)}
              x2={width - padRight}
              y2={yOf(visible[visible.length - 1].close)}
              stroke="#94A3B8"
              strokeOpacity="0.4"
              strokeDasharray="2 3"
              strokeWidth="1"
            />
            <rect
              x={width - padRight + 2}
              y={yOf(visible[visible.length - 1].close) - 8}
              width={66}
              height={16}
              rx={2}
              fill={visible[visible.length - 1].close >= visible[visible.length - 1].open ? '#16A34A' : '#DC2626'}
            />
            <text
              x={width - padRight + 6}
              y={yOf(visible[visible.length - 1].close) + 3.5}
              fill="#FFFFFF"
              fontSize="10"
              className="font-mono-tabular font-medium"
            >
              {visible[visible.length - 1].close.toFixed(digits)}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
};
