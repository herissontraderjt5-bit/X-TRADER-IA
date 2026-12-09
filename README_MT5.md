# AI Trading MT5 — Documentação de Instalação e Integração

## 1. Arquitetura do Sistema

- **Frontend (React + Vite + Tailwind CSS)**: Painel institucional responsivo (Desktop, Tablet e Mobile) conectado em tempo real via WebSocket (`/ws/client`).
- **Backend (Node.js + Express + WebSocket + SQLite)**:
  - Motor de Inteligência Artificial e Confluência (0–100) avaliando **Fimathe**, **Volume e Order Flow**, **Price Action**, **Smart Money Concepts (SMC)** e **Indicadores Técnicos**.
  - Camada rígida de **Gerenciamento de Risco** (`server/riskManager.ts`) que valida limites diários, exposição, horários, margem e normalização de lotes antes de qualquer despacho.
  - Banco de dados persistente (`data/trading_mt5.db` via SQLite) preservando limites, perfis, configurações de estratégias, logs de decisão e histórico mesmo após reiniciar.
- **Ponte Real com MetaTrader 5 (`public/mql5/AI_Trading_MT5_Bridge.mq5`)**:
  - Expert Advisor em MQL5 executado no MetaTrader 5 Desktop conectado à sua corretora (a mesma conta acessada via `https://web.metatrader.app/terminal`).
  - O terminal Web do MetaTrader 5 não disponibiliza API pública de terceiros para envio direto de ordens; por isso o EA MQL5 atua como executor oficial e seguro dentro da conta, sem automação de cliques e sem expor senhas da corretora no navegador.

---

## 2. Instalação e Execução Local / Servidor

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Inicie em modo desenvolvimento (Express + Vite + WebSocket na porta `3000`):
   ```bash
   npm run dev
   ```
3. Para produção:
   ```bash
   npm run build
   npm start
   ```
4. No primeiro acesso pelo navegador, defina a **senha mestre do operador** (ou configure `MT5_OPERATOR_PASSCODE` nas variáveis de ambiente do servidor).

---

## 3. Conexão com o MetaTrader 5 (Conta Demo ou Real)

1. No painel web, acesse **Configurações → Integração Real com MetaTrader 5**.
2. Clique em **Baixar EA (.mq5)** (`AI_Trading_MT5_Bridge.mq5`) e copie o **Token de Ponte MT5** e a **URL do Servidor**.
3. No **MetaTrader 5 Desktop**:
   - Abra `Arquivo → Abrir Pasta de Dados → MQL5 → Experts` e cole `AI_Trading_MT5_Bridge.mq5`.
   - Abra o **MetaEditor** (`F4`) e compile o arquivo (`F7`).
   - No MT5, acesse `Ferramentas → Opções → Expert Advisors`:
     - Marque **Permitir AlgoTrading**.
     - Marque **Permitir WebRequest para as URLs listadas** e adicione a **URL do Servidor**.
4. Arraste o EA para um gráfico no MT5 e preencha:
   - `InpServerUrl`: URL do painel.
   - `InpBridgeToken`: Token copiado em Configurações.
5. Em segundos, o status no Dashboard mudará para **EA Conectado**, exibindo saldo real, equity, margem, todos os ativos com os sufixos da corretora e posições abertas.

---

## 4. Ordem Recomendada de Testes e Início do Robô

1. **Modo BACKTEST**: Na aba **Inteligência Artificial**, execute um backtest para validar confluência, win rate, profit factor e drawdown com seus parâmetros.
2. **Modo SIMULAÇÃO**: Alterne o seletor de modo para **SIMULAÇÃO** no Dashboard e clique em **INICIAR INTELIGÊNCIA ARTIFICIAL** para acompanhar candles, pontuação de confluência, abertura/fechamento, trailing stop, break-even e bloqueio automático por stop/meta diária em tempo real.
3. **Modo DEMO (MT5)**: Conecte sua conta Demo no MT5 via EA e deixe o robô operar com confirmação real de tickets da corretora.
4. **Modo REAL (MT5)**: Somente após validar em Demo, acesse **Configurações → Liberação Explícita do Modo REAL**, digite `CONFIRMAR REAL` e inicie a operação assistida.
