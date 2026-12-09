import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, RefreshCw, Save, ShieldAlert, ShieldCheck } from 'lucide-react';
import type {
  ConfigProfile,
  ExecutionMode,
  RiskConfig,
  StrategyConfig,
  TerminalSnapshot,
  Timeframe,
} from '../types/trading';

interface RiskManagementViewProps {
  riskConfig: RiskConfig;
  currency: string;
  onSaveRisk: (config: RiskConfig) => Promise<void>;
}

export const RiskManagementView: React.FC<RiskManagementViewProps> = ({
  riskConfig,
  currency,
  onSaveRisk,
}) => {
  const [draft, setDraft] = useState<RiskConfig>(riskConfig);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDraft(riskConfig);
  }, [riskConfig]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveRisk(draft);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white">Gerenciamento de Risco e Limites Persistentes</h1>
          <p className="text-xs text-slate-400 mt-1">
            Nenhuma estratégia pode ignorar o stop diário, a meta diária ou os limites de exposição configurados abaixo. Os valores permanecem salvos mesmo após reiniciar.
          </p>
        </div>

        <button
          type="submit"
          className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-4 py-2.5 rounded-md cursor-pointer whitespace-nowrap shrink-0"
        >
          {saved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          <span>{saved ? 'Limites Salvos' : 'Salvar Gerenciamento'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#11151B] border border-[#232A35] rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white pb-3 border-b border-[#1E242E]">
            Lote e Exposição por Operação
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-400 mb-1.5">Lote padrão de entrada (inicial 0.01)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={draft.defaultLot}
                onChange={(e) => setDraft({ ...draft, defaultLot: Number(e.target.value) })}
                className="w-full bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-white font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1.5">Risco máximo por operação (%)</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="25"
                value={draft.maxRiskPerTradePct}
                onChange={(e) => setDraft({ ...draft, maxRiskPerTradePct: Number(e.target.value) })}
                className="w-full bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-white font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1.5">Máximo de posições simultâneas</label>
              <input
                type="number"
                min="1"
                max="30"
                value={draft.maxSimultaneousPositions}
                onChange={(e) => setDraft({ ...draft, maxSimultaneousPositions: Number(e.target.value) })}
                className="w-full bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-white font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1.5">Pontuação mínima da IA (0–100)</label>
              <input
                type="number"
                min="0"
                max="100"
                value={draft.minAiScore}
                onChange={(e) => setDraft({ ...draft, minAiScore: Number(e.target.value) })}
                className="w-full bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-white font-mono-tabular"
              />
            </div>
          </div>
        </div>

        <div className="bg-[#11151B] border border-[#232A35] rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white pb-3 border-b border-[#1E242E]">
            Proteção Diária e Horário Operacional
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-400 mb-1.5">Stop Loss diário ({currency})</label>
              <input
                type="number"
                step="1"
                min="1"
                value={draft.dailyStopLossMoney}
                onChange={(e) => setDraft({ ...draft, dailyStopLossMoney: Number(e.target.value) })}
                className="w-full bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-red-400 font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1.5">Meta de lucro diário ({currency})</label>
              <input
                type="number"
                step="1"
                min="1"
                value={draft.dailyTakeProfitMoney}
                onChange={(e) => setDraft({ ...draft, dailyTakeProfitMoney: Number(e.target.value) })}
                className="w-full bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-emerald-400 font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1.5">Máximo de operações por dia</label>
              <input
                type="number"
                min="1"
                value={draft.maxDailyTrades}
                onChange={(e) => setDraft({ ...draft, maxDailyTrades: Number(e.target.value) })}
                className="w-full bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-white font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1.5">Máximo de perdas consecutivas</label>
              <input
                type="number"
                min="1"
                value={draft.maxConsecutiveLosses}
                onChange={(e) => setDraft({ ...draft, maxConsecutiveLosses: Number(e.target.value) })}
                className="w-full bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-white font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1.5">Início permitido</label>
              <input
                type="time"
                value={draft.tradingStartHour}
                onChange={(e) => setDraft({ ...draft, tradingStartHour: e.target.value })}
                className="w-full bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-white font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1.5">Fim permitido</label>
              <input
                type="time"
                value={draft.tradingEndHour}
                onChange={(e) => setDraft({ ...draft, tradingEndHour: e.target.value })}
                className="w-full bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-white font-mono-tabular"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-200 pt-2 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.autoStopOnLimit}
              onChange={(e) => setDraft({ ...draft, autoStopOnLimit: e.target.checked })}
              className="accent-emerald-500"
            />
            Interromper a IA automaticamente ao atingir Stop diário, Meta diária ou Limite de perdas consecutivas
          </label>
        </div>
      </div>
    </form>
  );
};

interface SettingsViewProps {
  snapshot: TerminalSnapshot;
  authToken: string;
  onSaveRisk: (config: RiskConfig) => Promise<void>;
  onApplyProfile: (profileId: string) => Promise<void>;
  onCreateProfile: (name: string, description: string) => Promise<void>;
  onToggleStrategy: (strat: StrategyConfig) => Promise<void>;
  onSelectMode: (mode: ExecutionMode, confirmReal?: boolean) => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  snapshot,
  authToken,
  onSaveRisk,
  onApplyProfile,
  onCreateProfile,
  onSelectMode,
}) => {
  const [draft, setDraft] = useState<RiskConfig>(snapshot.riskConfig);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileDesc, setNewProfileDesc] = useState('');
  const [bridgeInfo, setBridgeInfo] = useState<{
    bridgeToken: string;
    serverUrl: string;
    eaDownloadUrl: string;
    isAiStudioPreviewProxy?: boolean;
    lastBridgeAttemptAt?: string | null;
    lastBridgeStatus?: 'NO_REQUEST_YET' | 'CONNECTED' | 'AUTH_ERROR';
    lastBridgeNote?: string;
    lastHeartbeatAt?: string | null;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedEa, setCopiedEa] = useState(false);
  const [downloadingEa, setDownloadingEa] = useState(false);
  const [realConfirmText, setRealConfirmText] = useState('');

  useEffect(() => {
    setDraft(snapshot.riskConfig);
  }, [snapshot.riskConfig]);

  const loadBridgeInfo = () => {
    fetch('/api/mt5/bridge-config', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => r.json())
      .then((d) => setBridgeInfo(d))
      .catch(() => {});
  };

  useEffect(() => {
    loadBridgeInfo();
  }, [authToken]);

  const rotateToken = async () => {
    const res = await fetch('/api/mt5/rotate-token', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json();
    if (data.bridgeToken && bridgeInfo) {
      setBridgeInfo({ ...bridgeInfo, bridgeToken: data.bridgeToken });
    }
  };

  const fetchConfiguredEaSource = async (): Promise<{ filename: string; content: string } | null> => {
    const res = await fetch('/api/mt5/ea-source', {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (!res.ok) return null;
    return res.json();
  };

  const handleDownloadEa = async () => {
    setDownloadingEa(true);
    try {
      const data = await fetchConfiguredEaSource();
      if (!data) return;
      const blob = new Blob([data.content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = data.filename || 'AI_Trading_MT5_Bridge.mq5';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingEa(false);
    }
  };

  const handleCopyEa = async () => {
    const data = await fetchConfiguredEaSource();
    if (!data) return;
    await navigator.clipboard?.writeText(data.content);
    setCopiedEa(true);
    setTimeout(() => setCopiedEa(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">Configurações Avançadas e Integração MetaTrader 5</h1>
        <p className="text-xs text-slate-400 mt-1">
          Perfis salvos, trailing stop, break-even automático, habilitação controlada de conta real e instalação do Expert Advisor MQL5.
        </p>
      </div>

      {/* Saved Profiles */}
      <section className="bg-[#11151B] border border-[#232A35] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#1E242E]">
          <div>
            <h2 className="text-sm font-semibold text-white">Perfis de Configuração</h2>
            <p className="text-xs text-slate-400">Perfil ativo: {snapshot.activeProfileName}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {snapshot.profiles.map((p: ConfigProfile) => (
            <div
              key={p.id}
              className={`bg-[#0D1015] border rounded-md p-4 flex flex-col justify-between gap-3 ${
                snapshot.activeProfileName === p.name ? 'border-emerald-500/50' : 'border-[#1E242E]'
              }`}
            >
              <div>
                <div className="text-sm font-semibold text-white">{p.name}</div>
                <p className="text-xs text-slate-400 mt-1">{p.description}</p>
                <div className="mt-2.5 text-[11px] font-mono-tabular text-slate-300 space-y-0.5">
                  <div>Lote: {p.riskConfig.defaultLot} · Score mín.: {p.riskConfig.minAiScore}/100</div>
                  <div>Stop: -${p.riskConfig.dailyStopLossMoney} · Meta: +${p.riskConfig.dailyTakeProfitMoney}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onApplyProfile(p.id)}
                className="w-full py-1.5 text-xs font-medium bg-[#171C24] hover:bg-[#1E2530] border border-[#2A3342] text-white rounded cursor-pointer"
              >
                {snapshot.activeProfileName === p.name ? 'Perfil Ativo' : 'Aplicar Perfil'}
              </button>
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-[#1E242E] flex flex-wrap items-center gap-2 text-xs">
          <input
            type="text"
            value={newProfileName}
            onChange={(e) => setNewProfileName(e.target.value)}
            placeholder="Nome do novo perfil..."
            className="bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-white"
          />
          <input
            type="text"
            value={newProfileDesc}
            onChange={(e) => setNewProfileDesc(e.target.value)}
            placeholder="Descrição breve..."
            className="flex-1 min-w-[200px] bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-white"
          />
          <button
            type="button"
            onClick={async () => {
              if (!newProfileName.trim()) return;
              await onCreateProfile(newProfileName, newProfileDesc);
              setNewProfileName('');
              setNewProfileDesc('');
            }}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium rounded cursor-pointer"
          >
            Salvar Perfil Atual
          </button>
        </div>
      </section>

      {/* Advanced Execution Parameters */}
      <section className="bg-[#11151B] border border-[#232A35] rounded-lg p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white pb-3 border-b border-[#1E242E]">
          Parâmetros Avançados de Execução e Proteção
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Timeframe Principal</label>
            <select
              value={draft.primaryTimeframe}
              onChange={(e) => setDraft({ ...draft, primaryTimeframe: e.target.value as Timeframe })}
              className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-2 text-white font-mono-tabular"
            >
              {(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'] as Timeframe[]).map((tf) => (
                <option key={tf} value={tf}>{tf}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">TF Confirmação</label>
            <select
              value={draft.confirmationTimeframe}
              onChange={(e) => setDraft({ ...draft, confirmationTimeframe: e.target.value as Timeframe })}
              className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-2 text-white font-mono-tabular"
            >
              {(['M5', 'M15', 'M30', 'H1', 'H4', 'D1'] as Timeframe[]).map((tf) => (
                <option key={tf} value={tf}>{tf}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Stop Loss (pips)</label>
            <input
              type="number"
              min="3"
              value={draft.defaultSlPips}
              onChange={(e) => setDraft({ ...draft, defaultSlPips: Number(e.target.value) })}
              className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-2 text-white font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Take Profit (pips)</label>
            <input
              type="number"
              min="5"
              value={draft.defaultTpPips}
              onChange={(e) => setDraft({ ...draft, defaultTpPips: Number(e.target.value) })}
              className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-2 text-white font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Trailing Stop (pips)</label>
            <input
              type="number"
              min="0"
              value={draft.trailingStopPips}
              onChange={(e) => setDraft({ ...draft, trailingStopPips: Number(e.target.value) })}
              className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-2 text-white font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Break-Even (pips)</label>
            <input
              type="number"
              min="0"
              value={draft.breakEvenPips}
              onChange={(e) => setDraft({ ...draft, breakEvenPips: Number(e.target.value) })}
              className="w-full bg-[#090B0E] border border-[#232A35] rounded px-2.5 py-2 text-white font-mono-tabular"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="text-xs text-slate-400">
            Fuso horário operacional: <span className="text-slate-200 font-mono-tabular">{draft.timezone}</span>
          </div>
          <button
            type="button"
            onClick={() => onSaveRisk(draft)}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium rounded cursor-pointer"
          >
            Aplicar Parâmetros Avançados
          </button>
        </div>
      </section>

      {/* MT5 Real Integration Bridge Setup */}
      <section className="bg-[#11151B] border border-[#232A35] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1E242E]">
          <div>
            <h2 className="text-base font-semibold text-white">Integração Real com MetaTrader 5 (Expert Advisor MQL5)</h2>
            <p className="text-xs text-slate-400 mt-1">
              O terminal web <span className="text-slate-200">web.metatrader.app/terminal</span> não expõe API pública de ordens; conecte o EA MQL5 no MT5 Desktop conectado à mesma conta da corretora.
            </p>
          </div>
          {bridgeInfo && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyEa}
                className="inline-flex items-center gap-2 bg-[#171C24] hover:bg-[#1F2631] border border-[#2A3342] text-slate-200 text-xs font-medium px-3.5 py-2 rounded-md whitespace-nowrap cursor-pointer"
              >
                {copiedEa ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedEa ? 'Código Copiado' : 'Copiar Código MQL5'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadEa}
                disabled={downloadingEa}
                className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-md whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{downloadingEa ? 'Gerando...' : 'Baixar EA (.mq5)'}</span>
              </button>
            </div>
          )}
        </div>

        {bridgeInfo && (
          <div className="space-y-4">
            {bridgeInfo.isAiStudioPreviewProxy && bridgeInfo.lastBridgeStatus === 'NO_REQUEST_YET' && (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-md p-4 text-xs text-amber-200 space-y-1.5 leading-relaxed">
                <div className="font-semibold text-amber-300">
                  Importante para conectar seu MT5 Desktop ao painel na nuvem
                </div>
                <p>
                  O link de desenvolvimento (<span className="font-mono-tabular">{bridgeInfo.serverUrl}</span>) é um preview privado protegido pela sua conta Google — o MetaTrader 5 Desktop não possui cookies do navegador para passar por esse bloqueio.
                </p>
                <p>
                  Para conectar sem rodar localmente: clique em <strong>Deploy / Publish</strong> no topo do Google AI Studio para publicar o app em uma URL pública do Cloud Run, abra o painel por essa URL publicada, baixe o EA novamente (ou cole a URL publicada em <span className="font-mono-tabular">InpServerUrl</span>) e adicione-a dando <strong>duplo clique</strong> em <span className="font-mono-tabular">+ adicionar nova URL</span> dentro de <em>Ferramentas → Opções → Expert Advisors → Permitir WebRequest</em> no MT5.
                </p>
              </div>
            )}

            <div className="bg-[#0D1015] border border-[#1E242E] rounded p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="text-slate-400">
                  Diagnóstico de recepção do servidor:{' '}
                  <span
                    className={`font-semibold ${
                      bridgeInfo.lastBridgeStatus === 'CONNECTED'
                        ? 'text-emerald-400'
                        : bridgeInfo.lastBridgeStatus === 'AUTH_ERROR'
                          ? 'text-red-400'
                          : 'text-amber-400'
                    }`}
                  >
                    {bridgeInfo.lastBridgeStatus === 'CONNECTED'
                      ? 'Sinal MT5 recebido'
                      : bridgeInfo.lastBridgeStatus === 'AUTH_ERROR'
                        ? 'Erro de autenticação do token'
                        : 'Aguardando primeiro pacote do EA'}
                  </span>
                </div>
                <div className="text-slate-300">{bridgeInfo.lastBridgeNote}</div>
                {bridgeInfo.lastHeartbeatAt && (
                  <div className="text-slate-500 font-mono-tabular">
                    Último heartbeat: {new Date(bridgeInfo.lastHeartbeatAt).toLocaleString()}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={loadBridgeInfo}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#171C24] hover:bg-[#1F2631] border border-[#2A3342] text-slate-200 rounded cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Atualizar Diagnóstico</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="bg-[#0D1015] border border-[#1E242E] rounded p-4 space-y-3">
                <div>
                  <div className="text-slate-400 mb-1">URL do Servidor (para InpServerUrl e WebRequest no MT5)</div>
                  <div className="font-mono-tabular text-emerald-400 bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 break-all">
                    {bridgeInfo.serverUrl}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-slate-400">Token de Ponte MT5 (para InpBridgeToken)</span>
                    <button
                      type="button"
                      onClick={rotateToken}
                      className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Rotacionar Token</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 font-mono-tabular text-slate-200 bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 truncate">
                      {bridgeInfo.bridgeToken}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(bridgeInfo.bridgeToken);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      }}
                      className="px-3 py-2 bg-[#171C24] border border-[#2A3342] text-slate-200 rounded hover:bg-[#1F2631] cursor-pointer"
                    >
                      {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-[#0D1015] border border-[#1E242E] rounded p-4 space-y-2 text-slate-300 leading-relaxed">
                <div className="font-semibold text-white">Checklist no MetaTrader 5 Desktop:</div>
                <ol className="list-decimal list-inside space-y-1.5 text-xs">
                  <li>No MT5, clique no botão <strong>AlgoTrading</strong> na barra superior até ficar <strong>verde</strong>.</li>
                  <li>Acesse <strong>Ferramentas → Opções → Expert Advisors</strong>, marque <em>Permitir AlgoTrading</em> e <em>Permitir WebRequest para as URLs listadas</em> adicionando a URL do servidor.</li>
                  <li>Ao arrastar o EA para o gráfico, confirme na aba <em>Comum</em> que <strong>Permitir AlgoTrading</strong> está marcado.</li>
                  <li>Verifique a aba <strong>Experts</strong> no rodapé do MT5: o EA imprime mensagens de conexão confirmada ou o código de erro HTTP/WebRequest caso haja bloqueio.</li>
                </ol>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Explicit Real Mode Safety Gate */}
      <section className="bg-[#11151B] border border-[#232A35] rounded-lg p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          {snapshot.realModeConfirmed ? (
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-red-400" />
          )}
          <span>Liberação Explícita do Modo REAL</span>
        </div>
        <p className="text-xs text-slate-400">
          Por segurança, o sistema opera inicialmente em DEMO, BACKTEST ou SIMULAÇÃO. Para liberar envios automáticos em conta REAL após testar sua conta DEMO e conectar o EA, digite <strong>CONFIRMAR REAL</strong> abaixo.
        </p>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <input
            type="text"
            value={realConfirmText}
            onChange={(e) => setRealConfirmText(e.target.value)}
            placeholder="Digite CONFIRMAR REAL"
            className="bg-[#090B0E] border border-[#232A35] rounded px-3 py-2 text-white font-mono-tabular"
          />
          <button
            type="button"
            disabled={realConfirmText.trim().toUpperCase() !== 'CONFIRMAR REAL'}
            onClick={() => onSelectMode('REAL', true)}
            className="px-4 py-2 bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white font-semibold rounded cursor-pointer"
          >
            Habilitar Modo REAL
          </button>
          {snapshot.executionMode === 'REAL' && (
            <span className="text-red-400 font-medium">Modo REAL habilitado (exige EA MT5 conectado)</span>
          )}
        </div>
      </section>
    </div>
  );
};
