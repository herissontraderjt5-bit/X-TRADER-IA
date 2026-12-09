import React, { useState } from 'react';
import { Lock, ShieldCheck, ArrowRight } from 'lucide-react';

interface AuthGateProps {
  configured: boolean;
  usesEnvPasscode: boolean;
  onAuthenticated: (token: string) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  configured,
  usesEnvPasscode,
  onAuthenticated,
}) => {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [forceLoginMode, setForceLoginMode] = useState(false);

  const isClaimMode = !configured && !usesEnvPasscode && !forceLoginMode;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (isClaimMode) {
      if (passcode.length < 6) {
        setError('A senha deve conter no mínimo 6 caracteres.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setError('As senhas digitadas não coincidem.');
        return;
      }
    }

    setLoading(true);
    try {
      const endpoint = isClaimMode ? '/api/auth/claim' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const text = await res.text();
      let data: { error?: string; token?: string } = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        setError(`Erro do servidor (${res.status}). Verifique os logs e variáveis de ambiente.`);
        return;
      }
      if (!res.ok || !data.token) {
        const msg = data.error || `Falha na autenticação (${res.status}).`;
        if (isClaimMode && msg.toLowerCase().includes('configurada')) {
          setForceLoginMode(true);
          setConfirmPasscode('');
          setError('Conta já configurada. Insira sua senha de operador para entrar.');
          return;
        }
        setError(msg);
        return;
      }
      onAuthenticated(data.token);
    } catch {
      setError('Erro de comunicação com o servidor.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#090B0E] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-[#11151B] border border-[#232A35] rounded-lg p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-md bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            {isClaimMode ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-white">AI Trading MT5</h1>
            <p className="text-xs text-slate-400">
              {isClaimMode
                ? 'Configuração inicial de operador'
                : 'Acesso autenticado ao terminal automatizado'}
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed mb-6">
          {isClaimMode
            ? 'Defina a senha mestre do operador para proteger as configurações de risco, ordens e credenciais da ponte MetaTrader 5.'
            : 'Insira a senha do operador para liberar o painel de controle da Inteligência Artificial e integração MT5.'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="operator-passcode" className="block text-xs font-medium text-slate-300 mb-1.5">
              {isClaimMode ? 'Nova senha de operador (mín. 6 caracteres)' : 'Senha de operador'}
            </label>
            <input
              id="operator-passcode"
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              required
              autoFocus
              placeholder="••••••••"
              className="w-full bg-[#090B0E] border border-[#232A35] focus:border-emerald-500 focus:outline-none rounded-md px-3.5 py-2.5 text-sm text-white placeholder-slate-600"
            />
          </div>

          {isClaimMode && (
            <div>
              <label htmlFor="confirm-passcode" className="block text-xs font-medium text-slate-300 mb-1.5">
                Confirmar senha
              </label>
              <input
                id="confirm-passcode"
                type="password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                required
                placeholder="••••••••"
                className="w-full bg-[#090B0E] border border-[#232A35] focus:border-emerald-500 focus:outline-none rounded-md px-3.5 py-2.5 text-sm text-white placeholder-slate-600"
              />
            </div>
          )}

          {error && (
            <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/25 rounded-md px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium text-sm py-2.5 px-4 rounded-md transition-colors cursor-pointer"
          >
            <span>{loading ? 'Validando...' : isClaimMode ? 'Configurar e Entrar' : 'Acessar Terminal'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#1E242E] text-xs text-slate-500 leading-relaxed">
          As credenciais de sessão são assinadas no servidor e mantidas apenas na memória da aba ativa. Senhas da corretora nunca são armazenadas no navegador.
        </div>
      </div>
    </div>
  );
};
