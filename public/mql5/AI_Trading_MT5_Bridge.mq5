//+------------------------------------------------------------------+
//|                                       AI_Trading_MT5_Bridge.mq5  |
//|              AI Trading MT5 - Expert Advisor Bridge (MQL5)       |
//+------------------------------------------------------------------+
#property copyright "AI Trading MT5"
#property version   "1.02"

#include <Trade\Trade.mqh>

input string          InpServerUrl        = "https://YOUR_APP_URL"; // URL do painel AI Trading MT5 (sem barra final)
input string          InpBridgeToken      = "COLE_SEU_TOKEN_AQUI";  // Token de ponte gerado em Configuracoes
input int             InpMagicNumber      = 20261209;               // Magic Number exclusivo do robo
input int             InpSyncIntervalMs   = 1000;                   // Intervalo de sincronizacao (ms)
input ENUM_TIMEFRAMES InpCandleTF         = PERIOD_M15;             // Timeframe base enviado para analise
input int             InpCandleCount      = 60;                     // Quantidade de candles enviados por ativo
input int             InpMaxSymbols       = 40;                     // Maximo de ativos sincronizados por ciclo
input int             InpSlippagePoints   = 20;                     // Desvio maximo aceito na execucao
input bool            InpAllBrokerSymbols = false;                // true = todos os ativos da corretora; false = Observacao de Mercado

CTrade   trade;
datetime lastSymbolSync     = 0;
datetime lastErrorLogTime   = 0;
bool     loggedFirstSuccess = false;

//+------------------------------------------------------------------+
//| Escapa strings para JSON                                         |
//+------------------------------------------------------------------+
string JsonEscape(string val)
{
   StringReplace(val, "\\", "\\\\");
   StringReplace(val, "\"", "\\\"");
   return val;
}

//+------------------------------------------------------------------+
//| Executa requisicao HTTP via WebRequest                           |
//+------------------------------------------------------------------+
bool SendHttpRequest(const string method, const string endpoint, const string body, string &response)
{
   string url = InpServerUrl + endpoint;
   string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + InpBridgeToken + "\r\n";
   char   post[];
   char   result[];
   string resultHeaders;

   if(StringLen(body) > 0)
      StringToCharArray(body, post, 0, WHOLE_ARRAY, CP_UTF8);
   else
      ArrayResize(post, 0);

   if(ArraySize(post) > 0 && post[ArraySize(post) - 1] == 0)
      ArrayResize(post, ArraySize(post) - 1);

   ResetLastError();
   int code = WebRequest(method, url, headers, 8000, post, result, resultHeaders);
   if(code == -1)
   {
      int err = GetLastError();
      if(TimeCurrent() - lastErrorLogTime >= 30)
      {
         Print("AI_Trading_MT5 WebRequest erro ", err,
               " | Adicione EXATAMENTE esta URL em Ferramentas -> Opcoes -> Expert Advisors -> Permitir WebRequest: ",
               InpServerUrl);
         lastErrorLogTime = TimeCurrent();
      }
      return false;
   }

   response = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   if(code < 200 || code >= 300)
   {
      if(TimeCurrent() - lastErrorLogTime >= 30)
      {
         Print("AI_Trading_MT5 HTTP ", code, " em ", url,
               " | Resposta: ", StringSubstr(response, 0, 180));
         lastErrorLogTime = TimeCurrent();
      }
      return false;
   }
   return true;
}

//+------------------------------------------------------------------+
//| Inicializacao                                                    |
//+------------------------------------------------------------------+
int OnInit()
{
   trade.SetExpertMagicNumber(InpMagicNumber);
   trade.SetDeviationInPoints(InpSlippagePoints);
   EventSetMillisecondTimer(InpSyncIntervalMs);
   Print("AI Trading MT5 Bridge v1.02 iniciado. URL: ", InpServerUrl);
   SendHeartbeatAndPositions();
   SyncSymbolsAndCandles();
   lastSymbolSync = TimeCurrent();
   return(INIT_SUCCEEDED);
}

//+------------------------------------------------------------------+
//| Finalizacao                                                      |
//+------------------------------------------------------------------+
void OnDeinit(const int reason)
{
   EventKillTimer();
}

//+------------------------------------------------------------------+
//| Loop periodico                                                   |
//+------------------------------------------------------------------+
void OnTimer()
{
   SendHeartbeatAndPositions();
   PollAndExecuteOrders();

   if(TimeCurrent() - lastSymbolSync >= 10)
   {
      SyncSymbolsAndCandles();
      lastSymbolSync = TimeCurrent();
   }
}

//+------------------------------------------------------------------+
//| Envia conta e posicoes abertas                                   |
//+------------------------------------------------------------------+
void SendHeartbeatAndPositions()
{
   string tradeMode = (AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_REAL) ? "REAL" : "DEMO";
   bool   allowed   = ((bool)TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) && (bool)MQLInfoInteger(MQL_TRADE_ALLOWED));

   string posJson  = "[";
   int    totalPos = PositionsTotal();
   int    added    = 0;
   for(int i = 0; i < totalPos; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(added > 0) posJson += ",";

      string   sym    = PositionGetString(POSITION_SYMBOL);
      long     ptype  = PositionGetInteger(POSITION_TYPE);
      string   dir    = (ptype == POSITION_TYPE_BUY) ? "BUY" : "SELL";
      double   lot    = PositionGetDouble(POSITION_VOLUME);
      double   openP  = PositionGetDouble(POSITION_PRICE_OPEN);
      double   curP   = PositionGetDouble(POSITION_PRICE_CURRENT);
      double   sl     = PositionGetDouble(POSITION_SL);
      double   tp     = PositionGetDouble(POSITION_TP);
      double   profit = PositionGetDouble(POSITION_PROFIT);
      double   swap   = PositionGetDouble(POSITION_SWAP);
      datetime openT  = (datetime)PositionGetInteger(POSITION_TIME);

      posJson += StringFormat(
         "{\"ticket\":\"%I64u\",\"symbol\":\"%s\",\"direction\":\"%s\",\"lot\":%.4f,\"openPrice\":%.6f,\"currentPrice\":%.6f,\"sl\":%.6f,\"tp\":%.6f,\"profit\":%.2f,\"swap\":%.2f,\"openTime\":\"%s\"}",
         ticket, JsonEscape(sym), dir, lot, openP, curP, sl, tp, profit, swap, TimeToString(openT, TIME_DATE | TIME_SECONDS)
      );
      added++;
   }
   posJson += "]";

   double balance = AccountInfoDouble(ACCOUNT_BALANCE);
   string payload = StringFormat(
      "{\"balance\":%.2f,\"equity\":%.2f,\"marginUsed\":%.2f,\"freeMargin\":%.2f,\"marginLevel\":%.2f,\"brokerName\":\"%s\",\"accountNumber\":\"%I64d\",\"currency\":\"%s\",\"leverage\":%I64d,\"tradeAllowed\":%s,\"tradeMode\":\"%s\",\"positions\":%s}",
      balance,
      AccountInfoDouble(ACCOUNT_EQUITY),
      AccountInfoDouble(ACCOUNT_MARGIN),
      AccountInfoDouble(ACCOUNT_MARGIN_FREE),
      AccountInfoDouble(ACCOUNT_MARGIN_LEVEL),
      JsonEscape(AccountInfoString(ACCOUNT_COMPANY)),
      AccountInfoInteger(ACCOUNT_LOGIN),
      JsonEscape(AccountInfoString(ACCOUNT_CURRENCY)),
      AccountInfoInteger(ACCOUNT_LEVERAGE),
      allowed ? "true" : "false",
      tradeMode,
      posJson
   );

   string resp;
   if(SendHttpRequest("POST", "/api/mt5/heartbeat", payload, resp))
   {
      if(!loggedFirstSuccess)
      {
         Print("AI_Trading_MT5 CONECTADO com sucesso! Conta ", AccountInfoInteger(ACCOUNT_LOGIN), " | Saldo: ", DoubleToString(balance, 2));
         loggedFirstSuccess = true;
      }
   }
}

//+------------------------------------------------------------------+
//| Sincroniza ativos disponiveis da corretora + candles             |
//+------------------------------------------------------------------+
void SyncSymbolsAndCandles()
{
   bool onlySelected = !InpAllBrokerSymbols;
   int  total        = SymbolsTotal(onlySelected);
   if(total == 0)
   {
      onlySelected = false;
      total = SymbolsTotal(false);
   }

   string arr   = "[";
   int    count = 0;
   for(int i = 0; i < total && count < InpMaxSymbols; i++)
   {
      string sym = SymbolName(i, onlySelected);
      if(sym == "") continue;

      SymbolSelect(sym, true);
      double bid = SymbolInfoDouble(sym, SYMBOL_BID);
      double ask = SymbolInfoDouble(sym, SYMBOL_ASK);
      if(bid <= 0 || ask <= 0) continue;

      int    digits   = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      double volMin   = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
      double volMax   = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
      double volStep  = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
      double tickSize = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_SIZE);
      double tickVal  = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_VALUE);
      string desc     = SymbolInfoString(sym, SYMBOL_DESCRIPTION);
      string symPath  = SymbolInfoString(sym, SYMBOL_PATH);

      MqlRates rates[];
      ArraySetAsSeries(rates, false);
      int copied = CopyRates(sym, InpCandleTF, 0, InpCandleCount, rates);
      string candlesJson = "[";
      for(int c = 0; c < copied; c++)
      {
         if(c > 0) candlesJson += ",";
         candlesJson += StringFormat(
            "{\"time\":%I64d,\"open\":%.6f,\"high\":%.6f,\"low\":%.6f,\"close\":%.6f,\"tickVolume\":%I64d,\"realVolume\":%I64d}",
            (long)rates[c].time, rates[c].open, rates[c].high, rates[c].low, rates[c].close,
            (long)rates[c].tick_volume, (long)rates[c].real_volume
         );
      }
      candlesJson += "]";

      if(count > 0) arr += ",";
      arr += StringFormat(
         "{\"symbol\":\"%s\",\"description\":\"%s\",\"path\":\"%s\",\"bid\":%.6f,\"ask\":%.6f,\"digits\":%d,\"volumeMin\":%.4f,\"volumeMax\":%.4f,\"volumeStep\":%.4f,\"tickSize\":%.6f,\"tickValue\":%.4f,\"candles\":%s}",
         JsonEscape(sym), JsonEscape(desc), JsonEscape(symPath), bid, ask, digits, volMin, volMax, volStep, tickSize, tickVal, candlesJson
      );
      count++;
   }
   arr += "]";

   string resp;
   SendHttpRequest("POST", "/api/mt5/symbols", "{\"symbols\":" + arr + "}", resp);
}

//+------------------------------------------------------------------+
//| Busca ordens aprovadas pelo backend e confirma execucao real     |
//+------------------------------------------------------------------+
void PollAndExecuteOrders()
{
   string resp;
   if(!SendHttpRequest("GET", "/api/mt5/orders", "", resp)) return;

   int idx = StringFind(resp, "\"id\":\"");
   while(idx != -1)
   {
      string id         = ExtractJsonField(resp, "id", idx);
      string actionType = ExtractJsonField(resp, "action_type", idx);
      string sym        = ExtractJsonField(resp, "symbol", idx);
      double lot        = StringToDouble(ExtractJsonField(resp, "lot", idx));
      double sl         = StringToDouble(ExtractJsonField(resp, "sl", idx));
      double tp         = StringToDouble(ExtractJsonField(resp, "tp", idx));
      string ticketStr  = ExtractJsonField(resp, "ticket", idx);
      ulong  ticket     = (ticketStr == "" || ticketStr == "null") ? 0 : (ulong)StringToInteger(ticketStr);

      bool   ok        = false;
      ulong  resTicket = 0;
      double execPrice = 0;

      if(actionType == "OPEN_BUY")
      {
         double ask = SymbolInfoDouble(sym, SYMBOL_ASK);
         ok = trade.Buy(lot, sym, ask, sl, tp, "AI_TRADING_MT5");
         resTicket = trade.ResultOrder();
         execPrice = trade.ResultPrice();
      }
      else if(actionType == "OPEN_SELL")
      {
         double bid = SymbolInfoDouble(sym, SYMBOL_BID);
         ok = trade.Sell(lot, sym, bid, sl, tp, "AI_TRADING_MT5");
         resTicket = trade.ResultOrder();
         execPrice = trade.ResultPrice();
      }
      else if(actionType == "CLOSE_POSITION" && ticket > 0)
      {
         ok = trade.PositionClose(ticket);
         resTicket = ticket;
         execPrice = trade.ResultPrice();
      }
      else if(actionType == "MODIFY_SL_TP" && ticket > 0)
      {
         ok = trade.PositionModify(ticket, sl, tp);
         resTicket = ticket;
      }

      string confirmJson = StringFormat(
         "{\"orderId\":\"%s\",\"success\":%s,\"ticket\":\"%I64u\",\"executionPrice\":%.6f,\"retcode\":%u,\"message\":\"%s\"}",
         JsonEscape(id), ok ? "true" : "false", resTicket, execPrice, trade.ResultRetcode(), JsonEscape(trade.ResultRetcodeDescription())
      );
      string confResp;
      SendHttpRequest("POST", "/api/mt5/confirmations", confirmJson, confResp);

      idx = StringFind(resp, "\"id\":\"", idx + 10);
   }
}

//+------------------------------------------------------------------+
//| Extrai campo JSON simples                                        |
//+------------------------------------------------------------------+
string ExtractJsonField(const string &json, const string key, const int startPos)
{
   string needle = "\"" + key + "\":";
   int p = StringFind(json, needle, startPos);
   if(p == -1) return "";
   p += StringLen(needle);
   if(StringSubstr(json, p, 1) == "\"")
   {
      p++;
      int end = StringFind(json, "\"", p);
      return (end > p) ? StringSubstr(json, p, end - p) : "";
   }
   int endComma = StringFind(json, ",", p);
   int endBrace = StringFind(json, "}", p);
   int end = (endComma != -1 && (endBrace == -1 || endComma < endBrace)) ? endComma : endBrace;
   return (end > p) ? StringSubstr(json, p, end - p) : "";
}
//+------------------------------------------------------------------+
