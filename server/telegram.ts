import TelegramBot from 'node-telegram-bot-api';

import { SignalOpportunity } from './types';
import { executeFullScan, executeOracleDeepDive, getScanStatus } from './scanner-service';
import { getSignalsStore } from './signal-db';
import { getAllMarketRegimes } from './agents/market-regime-agent';
import { allAsync, runAsync } from './sqlite-db';
import { formatFinite, optionalFinite } from './utils/integrity';

const DEDUP_WINDOW_MS = 24 * 60 * 60 * 1000; // 24-hour deduplication window

let botInstance: any = null;
let isListenerActive = false;

const sentNotificationsCache = new Map<string, number>();
(async () => {
  await runAsync('CREATE TABLE IF NOT EXISTS telegram_dedup (key TEXT PRIMARY KEY, timestamp INTEGER)').catch(() => {});
  try {
    const rows = await allAsync<any>('SELECT key, timestamp FROM telegram_dedup WHERE timestamp > ?', [Date.now() - DEDUP_WINDOW_MS]);
    rows.forEach(r => sentNotificationsCache.set(r.key, r.timestamp));
    console.log(`[Telegram Deduplication] 🛡️ Loaded ${rows.length} records from SQLite.`);
  } catch(e) {
    console.error('[Telegram Deduplication] Error loading from SQLite:', e);
  }
})().catch(() => {
    runAsync('CREATE TABLE IF NOT EXISTS telegram_dedup (key TEXT PRIMARY KEY, timestamp INTEGER)').catch(console.error);
});

export function shouldDispatchTelegram(key: string, cooldownMs: number = DEDUP_WINDOW_MS): boolean {
  const now = Date.now();
  const lastSent = sentNotificationsCache.get(key);
  if (lastSent && (now - lastSent) < cooldownMs) {
    console.log(`[Telegram Deduplication] 🛡️ Yinelenen bildirim engellendi (Key: ${key})`);
    return false;
  }
  sentNotificationsCache.set(key, now);
  runAsync('INSERT OR REPLACE INTO telegram_dedup (key, timestamp) VALUES (?, ?)', [key, now]).catch(() => {});
  return true;
}

export function getTelegramDeduplicationStats() {
  return {
    totalTrackedKeys: sentNotificationsCache.size
  };
}

export function extractSymbolFromText(input: string): string | null {
  const text = input.trim();
  if (!text) return null;

  const oracleMatch = text.match(/^\/oracle(?:_|\s+)([a-zA-Z0-9.\-_=]+)/i);
  if (oracleMatch && oracleMatch[1]) {
    return oracleMatch[1].toUpperCase();
  }

  if (/^\/oracle$/i.test(text)) {
    return null;
  }

  const freeTextMatch = text.match(/\b([a-zA-Z0-9]{2,10}(?:\.IS)?)\b/i);
  if (freeTextMatch && freeTextMatch[1]) {
    const candidate = freeTextMatch[1].toUpperCase();
    const commonWords = ['ORACLE', 'TARAMA', 'DURUM', 'STATUS', 'YARDIM', 'HELP', 'START', 'INFO', 'ICIN', 'NEDIR', 'NASIL', 'ANALIZ', 'RAPOR', 'ALERT'];
    if (!commonWords.includes(candidate)) {
      return candidate;
    }
  }

  return null;
}

export async function handleTelegramIncomingMessage(text: string, chatId?: string): Promise<{ text: string; immediateAck?: string }> {
  const trimmed = text.trim();

  if (/^\/(start|help|yardim)/i.test(trimmed)) {
    const helpMsg = `🏛️ *OLYMPUS ÇOK AJANLI KARAR DESTEK SİSTEMİ* 🏛️\n\n` +
      `*Kullanılabilir Komutlar:*\n` +
      `• \`/tarama\` : Tüm piyasa evrenini arka planda taratır.\n` +
      `• \`/piyasa\` veya \`/rejim\` : 7 Aşamalı Çapraz Piyasa Rejimi ve Nakit Tahsis Bandı analizi.\n` +
      `• \`/oracle <SEMBOL>\` : Belirtilen varlık için kurumsal SMC, Makro ve Çoklu Zaman Dilimi derin analizini yapar.\n` +
      `  _Örnekler:_ \`/oracle TSLA\`, \`/oracle BTC\`, \`/oracle THYAO\`, \`/oracle XAUUSD\`\n` +
      `• \`/durum\` : Sistem ve açık sinyal özetini gösterir.\n\n` +
      `💬 _Doğrudan serbest metinle de sorabilirsiniz: 'TSLA için durum ne?', 'BTC analizi'._\n\n` +
      `⚠️ _Sistem otonom emir göndermez, karar destek çıktısı üretir._`;
    return { text: helpMsg };
  }

  if (/^\/(piyasa|rejim)/i.test(trimmed)) {
    try {
      const regimes = await getAllMarketRegimes();
      const crypto = regimes.crypto;
      const usStock = regimes.us_stock;
      const bist = regimes.bist;
      const commodity = regimes.commodity;

      const regimeMsg = `🏛️ *OLYMPUS | 7 AŞAMALI PİYASA REJİMİ & NAKİT BANDI* 🏛️\n\n` +
        `🌐 *Kripto Piyasası*: *${crypto.stageTitleTr}*\n` +
        `• Rejim Skoru: ${crypto.score}/100 | Önerilen Nakit: *%${crypto.recommendedCashPercent}* (${crypto.recommendedCashBand})\n` +
        `• İşlem İzni: Long: ${crypto.longAllowed ? '✅ Açık' : '❌ Kısıtlı'}, Short: ${crypto.shortAllowed ? '✅ Açık' : '❌ Kısıtlı'}\n` +
        `• _${crypto.executiveRationaleTr}_\n\n` +
        `🇺🇸 *ABD Borsaları (S&P500 / Nasdaq)*: *${usStock.stageTitleTr}*\n` +
        `• Rejim Skoru: ${usStock.score}/100 | Önerilen Nakit: *%${usStock.recommendedCashPercent}* (${usStock.recommendedCashBand})\n` +
        `• İşlem İzni: Long: ${usStock.longAllowed ? '✅ Açık' : '❌ Kısıtlı'}, Short: ${usStock.shortAllowed ? '✅ Açık' : '❌ Kısıtlı'}\n` +
        `• _${usStock.executiveRationaleTr}_\n\n` +
        `🇹🇷 *Borsa İstanbul (BIST 100)*: *${bist.stageTitleTr}*\n` +
        `• Rejim Skoru: ${bist.score}/100 | Önerilen Nakit: *%${bist.recommendedCashPercent}* (${bist.recommendedCashBand})\n` +
        `• _${bist.executiveRationaleTr}_\n\n` +
        `🥇 *Emtia & Ons Altın (XAUUSD)*: *${commodity.stageTitleTr}*\n` +
        `• Rejim Skoru: ${commodity.score}/100 | Önerilen Nakit: *%${commodity.recommendedCashPercent}* (${commodity.recommendedCashBand})\n` +
        `• _${commodity.executiveRationaleTr}_\n\n` +
        `⚠️ _Bölüm 18 gereği: Rejim etiketleri zorlayıcı tasfiye yapmaz, nakit tavanı/tabanı rehberliği sağlar._`;

      return { text: regimeMsg };
    } catch (err: any) {
      return { text: `🚨 *Rejim verisi hesaplanırken hata oluştu:* ${err.message || err}` };
    }
  }

  if (/^\/tarama/i.test(trimmed)) {
    const scanStatus = getScanStatus();
    if (scanStatus.isScanning) {
      return {
        text: `⚠️ *Zaten aktif bir piyasa taraması yürütülüyor.*\nLütfen devam eden turun tamamlanmasını bekleyin.`
      };
    }

    const includeBist = trimmed.toLowerCase().includes('bist');

    executeFullScan(false, includeBist).catch(err => console.error('[Telegram /tarama] Tarama hatası:', err));

    return {
      text: `🏛️ *OLYMPUS | Tam Piyasa Taraması Başlatıldı*\n\n` +
        `Tarama arka planda asenkron olarak yürütülüyor.${includeBist ? ' (🇹🇷 BIST dahil)' : ''}\n` +
        `Bölüm 4 SMC kriterlerine uygun fırsatlar tespit edildiğinde Telegram üzerinden proaktif bildirim gönderilecektir.`
    };
  }

  if (/^\/(durum|status)/i.test(trimmed)) {
    const scanStatus = getScanStatus();
    const allSignals = getSignalsStore();
    const activeSignals = allSignals.filter(s => s.status === 'ACTIVE' || s.status === 'PENDING' || s.status === 'HIT_T1' || s.status === 'HIT_T2');

    const statusMsg = `🏛️ *OLYMPUS | SİSTEM DURUMU* 🏛️\n\n` +
      `• *Aktif Tarama*: ${scanStatus.isScanning ? '⏳ Sürüyor...' : '🟢 Hazır / Beklemede'}\n` +
      `• *Son Tarama*: ${scanStatus.lastScanTime ? new Date(scanStatus.lastScanTime).toLocaleTimeString('tr-TR') : 'Henüz yapılmadı'}\n` +
      `• *Canlı Takip Edilen Fırsatlar*: ${activeSignals.length} adet\n` +
      `• *Toplam Veritabanı Kaydı*: ${allSignals.length} adet\n\n` +
      `_Yeni analiz başlatmak için \`/oracle <SEMBOL>\` veya \`/tarama\` komutunu kullanabilirsiniz._`;
    return { text: statusMsg };
  }

  const symbol = extractSymbolFromText(trimmed);

  if (trimmed.startsWith('/oracle') && !symbol) {
    return {
      text: `⚠️ *Lütfen analiz edilecek sembolü belirtin.*\n\n_Kullanım:_\n\`/oracle TSLA\`\n\`/oracle BTC\`\n\`/oracle THYAO\``
    };
  }

  if (symbol) {
    const immediateAck = `⏳ *${symbol} için OLYMPUS Derin Analiz motoru çalıştırılıyor...*\n_SMC kuralları, MTF teyitleri ve makro risk radarı taranıyor..._`;

    try {
      const oracleResult = await executeOracleDeepDive(symbol);

      if (oracleResult.success && oracleResult.opportunity) {
        const op = oracleResult.opportunity;
        const dirEmoji = op.direction === 'LONG' ? '🟢' : '🔴';
        const responseText = `🏛️ *OLYMPUS ORACLE | DERİN ANALİZ SONUCU* 🏛️\n\n` +
          `${dirEmoji} *${op.symbol}* (${op.name || op.symbol}) — *${op.direction} KURULUMU ONAYLANDI*\n\n` +
          `📊 *Sinyal Gücü Skoru*: %${op.overallScore} (${op.confidenceLabel || 'A SINIFI'})\n` +
          `🎯 *Giriş Bölgesi (FVG)*: \`${op.entryZone.min} - ${op.entryZone.max}\`\n` +
          `🛡️ *Geçersizlik Seviyesi (SL)*: \`${op.invalidationLevel}\`\n\n` +
          `📈 *Hedef Seviyeleri (T1 / T2 / T3)*:\n` +
          `• T1: \`${op.targets.t1.price}\` (+%${op.targets.t1.percentage}) [R:R ${op.targets.t1.rr}]\n` +
          `• T2: \`${op.targets.t2.price}\` (+%${op.targets.t2.percentage}) [R:R ${op.targets.t2.rr}]\n` +
          `• T3: \`${op.targets.t3.price}\` (+%${op.targets.t3.percentage}) [R:R ${op.targets.t3.rr}]\n\n` +
          `🔍 *Teknik Analiz Teyitleri*:\n` +
          `• 4H RSI: ${op.quantDetails?.h4Rsi ?? 'N/A'} (${op.quantDetails?.divergenceType ?? 'Divergence'})\n` +
          `• Yapı Kırılımı (CHOCH): ${op.quantDetails?.chochLevel ?? 'Gövde Kapanışlı'}\n` +
          `• Likidite Sweep: ${op.quantDetails?.sweepLevel ?? 'Onaylı'}\n\n` +
          `🌐 *Makro Durum*: ${op.macroConfirmation?.note ?? 'Nötr / Uyumlu'}\n\n` +
          `⚠️ _Orta vadeli karar destek analizidir. Nihai kararı kullanıcı verir._`;

        return { text: responseText, immediateAck };
      } else {
        const rejectionText = `🏛️ *OLYMPUS ORACLE | ANALİZ RAPORU* 🏛️\n\n` +
          `📌 *Varlık*: *${oracleResult.symbol}*\n` +
          `❌ *Karar*: Giriş Kriterleri Karşılanmadı (İşlem Açılmaz)\n\n` +
          `📋 *Gerekçe & Makro Sentezi*:\n${oracleResult.rejectionReason || 'Varlık Bölüm 4 SMC çekirdek kriterlerini sağlamadı.'}\n\n` +
          `⚠️ _Sermaye koruma prensibi: Net teyit oluşmadan işlem önerilmez._`;

        return { text: rejectionText, immediateAck };
      }
    } catch (err: any) {
      return {
        text: `🚨 *${symbol} için analiz yürütülürken hata oluştu:* ${err.message || err}`,
        immediateAck
      };
    }
  }

  return {
    text: `🏛️ *OLYMPUS Karar Destek Sistemi*\n\n` +
      `Bir varlığı analiz ettirmek için \`/oracle <SEMBOL>\` yazabilir veya \`/tarama\` ile tüm piyasayı taratabilirsiniz.`
  };
}

export function initTelegramBotListener() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.log('[Telegram Bot] TELEGRAM_BOT_TOKEN tanımlanmadı. Polling dinleyicisi başlatılmadı.');
    return null;
  }

  if (botInstance || isListenerActive) {
    console.log('[Telegram Bot] Dinleyici zaten aktif.');
    return botInstance;
  }

  try {
    botInstance = new TelegramBot(token, { polling: true });
    isListenerActive = true;
    console.log('[Telegram Bot] 🚀 Telegram Polling Dinleyicisi Başlatıldı (Komutlar: /tarama, /oracle <sembol>, /durum).');

    botInstance.on('polling_error', (error: any) => {
      console.warn(`[Telegram Bot] Polling uyarısı: ${error.message || error.code}`);
    });

    botInstance.on('message', async (msg: any) => {
      const chatId = msg.chat.id;
      const text = msg.text;
      if (!text) return;

      console.log(`[Telegram Bot] 📩 Gelen mesaj (${chatId}): "${text}"`);

      try {
        const result = await handleTelegramIncomingMessage(text, chatId.toString());

        if (result.immediateAck) {
          await botInstance?.sendMessage(chatId, result.immediateAck, { parse_mode: 'Markdown' });
        }

        await botInstance?.sendMessage(chatId, result.text, { parse_mode: 'Markdown' });
      } catch (err: any) {
        console.error('[Telegram Bot] Mesaj işleme hatası:', err);
        await botInstance?.sendMessage(chatId, `🚨 Bir hata oluştu: ${err.message || err}`);
      }
    });

    return botInstance;
  } catch (err: any) {
    console.error('[Telegram Bot] Başlatma hatası:', err);
    return null;
  }
}

async function safeTelegramApiCall(
  token: string,
  method: string,
  payload: any,
  retries: number = 2,
  timeoutMs: number = 7000
): Promise<{ ok: boolean; data?: any; error?: string }> {
  const url = `https://api.telegram.org/bot${token}/${method}`;

  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      const json: any = await res.json().catch(() => ({ ok: false, description: 'Invalid JSON response' }));
      if (json.ok) {
        return { ok: true, data: json.result };
      } else {
        return { ok: false, error: json.description || 'Telegram API hatası' };
      }
    } catch (err: any) {
      clearTimeout(timeoutId);
      const isAbort = err.name === 'AbortError' || err.code === 'ABORT_ERR';
      const isTimeout = isAbort ||
        err.name === 'HeadersTimeoutError' ||
        (err.cause && (err.cause.name === 'HeadersTimeoutError' || err.cause.code === 'UND_ERR_HEADERS_TIMEOUT'));
      const isNetwork = isTimeout ||
        err.code === 'ECONNRESET' ||
        err.code === 'ETIMEDOUT' ||
        err.message?.includes('fetch failed');

      if (attempt <= retries && isNetwork) {
        await new Promise(resolve => setTimeout(resolve, attempt * 1000));
        continue;
      }

      const errMsg = isTimeout ? 'Zaman aşımı (Headers Timeout)' : (err.message || String(err));
      return { ok: false, error: errMsg };
    }
  }

  return { ok: false, error: 'Maksimum deneme sayısına ulaşıldı' };
}

export async function sendTelegramNotification(opportunity: SignalOpportunity) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    return;
  }

  const op = opportunity;
  const dedupKey = `NEW_${op.symbol}_${op.direction}_${op.entryZone?.min}`;
  if (!shouldDispatchTelegram(dedupKey)) {
    return;
  }

  const dirEmoji = op.direction === 'LONG' ? '🟢' : '🔴';
  
  const tgMessage = `🏛️ *OLYMPUS | YENİ SİNYAL BİLDİRİMİ* 🏛️\n\n` +
    `${dirEmoji} *${op.symbol}* (${op.name || op.symbol}) — *${op.direction}*\n` +
    `📊 *Kurulum*: ${op.confidenceLabel || 'GÜÇLÜ'} (Skor: %${op.overallScore})\n\n` +
    `🎯 *İdeal Giriş Bölgesi (FVG)*: \`${op.entryZone?.min} - ${op.entryZone?.max}\`\n` +
    `🛡️ *Geçersizlik Seviyesi (SL)*: \`${op.invalidationLevel}\`\n\n` +
    `📈 *Kademeli Kâr Alma Hedefleri*:\n` +
    `• *T1*: \`${op.targets?.t1?.price}\` (+%${op.targets?.t1?.percentage}) [R:R ${op.targets?.t1?.rr} | %${op.targets?.t1?.allocation} Kâr Al]\n` +
    `• *T2*: \`${op.targets?.t2?.price}\` (+%${op.targets?.t2?.percentage}) [R:R ${op.targets?.t2?.rr} | %${op.targets?.t2?.allocation} Kâr Al]\n` +
    `• *T3*: \`${op.targets?.t3?.price}\` (+%${op.targets?.t3?.percentage}) [R:R ${op.targets?.t3?.rr} | %${op.targets?.t3?.allocation} Kâr Al]\n\n` +
    `🔍 *Çekirdek Kriter Özeti*:\n` +
    `• 4H RSI: ${op.quantDetails?.h4Rsi ?? 'N/A'} (${(op.quantDetails?.divergenceType ?? 'N/A').replace(/_/g, ' ')})\n` +
    `• Gövde Kırılımı (CHOCH): ${op.quantDetails?.chochLevel ?? 'N/A'}\n` +
    `• Likidite Sweep: ${op.quantDetails?.sweepLevel ?? 'N/A'}\n` +
    `• Hacim Artış Çarpanı: ${formatFinite(op.quantDetails?.volumeSurgeRatio, 2) === 'N/A' ? 'N/A' : formatFinite(op.quantDetails?.volumeSurgeRatio, 2) + 'x'}\n\n` +
    `🌐 *Makro Durum*: ${op.macroConfirmation?.note ?? 'Nötr / Onaylandı'}\n` +
    `📜 *Tarihsel Fraktal*: ${op.historicalSimilarity?.winRatioText ?? 'Yüksek Benzerlik'}\n\n` +
    `⚠️ _Orta vadeli karar destek önerisidir. Otonom emir verilmez._`;

  const res = await safeTelegramApiCall(token, 'sendMessage', {
    chat_id: chatId,
    text: tgMessage,
    parse_mode: 'Markdown'
  });

  if (res.ok) {
    console.log(`[Telegram] Sinyal gönderildi: ${op.symbol}`);
  } else {
    console.warn(`[Telegram] Sinyal gönderim uyarısı (${op.symbol}): ${res.error}`);
  }
}

export async function sendTelegramSignalUpgrade(op: SignalOpportunity, oldOp: SignalOpportunity) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;

  // Fail-Safe Guard: If old values and new values are identical, abort dispatch
  const isIdentical = 
    oldOp.invalidationLevel === op.invalidationLevel &&
    oldOp.entryZone?.min === op.entryZone?.min &&
    oldOp.entryZone?.max === op.entryZone?.max;

  if (isIdentical) {
    console.warn(`[Telegram] 🚫 ${op.symbol} için upgrade değerleri eski kayıtla birebir aynı (SL: ${op.invalidationLevel}, Entry: ${op.entryZone?.min}-${op.entryZone?.max}). Gönderim fail-safe guard tarafından engellendi.`);
    return;
  }

  const dedupKey = `UPGRADE_${op.symbol}_${op.direction}_${formatFinite(op.invalidationLevel, 4)}`;
  if (!shouldDispatchTelegram(dedupKey, 12 * 60 * 60 * 1000)) {
    return;
  }

  const dirEmoji = op.direction === 'LONG' ? '🟢' : '🔴';
  
  const tgMessage = `🏛️ *OLYMPUS | SİNYAL GÜNCELLENDİ* 🏛️\n\n` +
    `${dirEmoji} *${op.symbol}* varlığı için daha güncel bir kurulum tespit edildi.\n\n` +
    `~Eski Giriş: ${oldOp.entryZone?.min}-${oldOp.entryZone?.max}~\n` +
    `👉 *Yeni Giriş Bölgesi*: \`${op.entryZone?.min} - ${op.entryZone?.max}\`\n\n` +
    `~Eski SL: ${oldOp.invalidationLevel}~\n` +
    `🛡️ *Yeni Geçersizlik Seviyesi (SL)*: \`${op.invalidationLevel}\`\n\n` +
    `🎯 *Yeni Hedefler*:\n` +
    `• T1: \`${op.targets?.t1?.price}\` (+%${op.targets?.t1?.percentage})\n` +
    `• T2: \`${op.targets?.t2?.price}\` (+%${op.targets?.t2?.percentage})\n` +
    `• T3: \`${op.targets?.t3?.price}\` (+%${op.targets?.t3?.percentage})\n\n` +
    `_Sistem yeni bir kart açmak yerine mevcut kaydı güncelledi._`;

  const res = await safeTelegramApiCall(token, 'sendMessage', {
    chat_id: chatId,
    text: tgMessage,
    parse_mode: 'Markdown'
  });

  if (res.ok) {
    console.log(`[Telegram] Güncelleme gönderildi: ${op.symbol}`);
  } else {
    console.warn(`[Telegram] Sinyal güncelleme uyarısı (${op.symbol}): ${res.error}`);
  }
}

export async function sendTelegramTrimExit(
  symbol: string, 
  actionType: 'TRIM' | 'EXIT' | 'STAGE_1_TRIM' | 'STAGE_2_HALF_EXIT' | 'STAGE_3_FULL_EXIT' | 'RE_ENTRY', 
  reason: string, 
  currentPrice: number
) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;

  const dedupKey = `TRIM_EXIT_${symbol}_${actionType}_${Math.floor(Date.now() / (1000 * 60 * 60 * 2))}`;
  if (!shouldDispatchTelegram(dedupKey, 2 * 60 * 60 * 1000)) {
    return;
  }

  let title = '⚠️ AĞIRLIK AZALTMA SİNYALİ';
  let instruction = '_Pozisyon ağırlığını %50 azaltın veya Stop-Loss seviyesini başabaşa (Entry) çekin._';

  if (actionType === 'STAGE_1_TRIM') {
    title = '⚠️ AŞAMA 1: ANLIK KIRILIM (TRIM / AĞIRLIK AZALT)';
    instruction = '⚡ _Anlık fiyat destek seviyesini test etti/ihlal etti. Ağırlığı kısmen azaltın (%25-30 Trim) ve Stop-Loss seviyesini başabaşa (Entry) çekin._';
  } else if (actionType === 'STAGE_2_HALF_EXIT') {
    title = '🛑 AŞAMA 2: 15M MUM KAPANIŞI (%50 SATIŞ)';
    instruction = '🛡️ _15 Dakikalık mum kapanışı destek altında teyit edildi! Pozisyonun %50\'sini kapatın, kârı ve sermayeyi koruyun._';
  } else if (actionType === 'STAGE_3_FULL_EXIT' || actionType === 'EXIT') {
    title = '🚨 AŞAMA 3: 1H MUM KAPANIŞI (%100 TAM ÇIKIŞ)';
    instruction = '🔒 _1 Saatlik mum desteğin altında kapandı! Pozisyon %100 kapatıldı. Sistem otomatik olarak yeni düşen trend çizgisi ile Re-Entry (Yeniden Giriş) takibine geçti._';
  } else if (actionType === 'RE_ENTRY') {
    title = '🔄 YENİDEN GİRİŞ (RE-ENTRY) TEYİDİ';
    instruction = '🎯 _Tam çıkış sonrası yeni düşen trend çizgisi yukarı kırıldı! Pozisyona yeniden giriş teyit edildi._';
  }
  
  const tgMessage = `🏛️ *OLYMPUS | ${title}* 🏛️\n\n` +
    `*Varlık*: ${symbol}\n` +
    `*Anlık Fiyat*: ${currentPrice}\n\n` +
    `*Gerekçe*: ${reason}\n\n` +
    instruction;

  const res = await safeTelegramApiCall(token, 'sendMessage', {
    chat_id: chatId,
    text: tgMessage,
    parse_mode: 'Markdown'
  });

  if (res.ok) {
    console.log(`[Telegram] ${actionType} gönderildi: ${symbol}`);
  } else {
    console.warn(`[Telegram] ${actionType} gönderim uyarısı (${symbol}): ${res.error}`);
  }
}

export async function sendTelegramUpdate(op: SignalOpportunity, type: 'ACTIVATED' | 'HIT_T1' | 'HIT_T2' | 'HIT_T3' | 'SL_HIT' | 'INVALIDATED') {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) return;

  const dedupKey = `STATUS_${op.id}_${type}`;
  const symbolDedupKey = `SYMBOL_STATUS_${op.symbol}_${type}`;
  if (!shouldDispatchTelegram(dedupKey) || !shouldDispatchTelegram(symbolDedupKey, 6 * 60 * 60 * 1000)) {
    return;
  }

  const dirEmoji = op.direction === 'LONG' ? '🟢' : '🔴';
  let title = '';
  let msg = '';

  if (type === 'ACTIVATED') {
    title = `🚀 *İŞLEME GİRİLDİ*`;
    msg = `${dirEmoji} *${op.symbol}* fiyatı giriş bölgesine (${op.entryZone?.min}-${op.entryZone?.max}) ulaştı ve aktifleşti.`;
  } else if (type === 'HIT_T1') {
    title = `🎯 *HEDEF 1 VURULDU*`;
    msg = `${dirEmoji} *${op.symbol}* İlk hedefe ulaştı (${op.targets?.t1?.price}). Kâr Al: %${op.targets?.t1?.allocation}. Stop-loss başabaş seviyesine (Entry) çekilmelidir.`;
  } else if (type === 'HIT_T2') {
    title = `🎯 *HEDEF 2 VURULDU*`;
    msg = `${dirEmoji} *${op.symbol}* İkinci hedefe ulaştı (${op.targets?.t2?.price}). Kâr Al: %${op.targets?.t2?.allocation}.`;
  } else if (type === 'HIT_T3') {
    title = `🏆 *ANA HEDEF VURULDU (FULL TP)*`;
    msg = `${dirEmoji} *${op.symbol}* Tüm hedeflere ulaştı ve işlem kapandı (${op.targets?.t3?.price}). Toplam RR: ${op.targets?.t3?.rr}`;
  } else if (type === 'SL_HIT') {
    title = `🛑 *STOP-LOSS VURULDU (ZARAR DURDURULDU)*`;
    msg = `${dirEmoji} *${op.symbol}* aktif pozisyonu stop-loss seviyesini (${op.invalidationLevel}) kırdı. İşlem -1R ile kapatıldı.`;
  } else if (type === 'INVALIDATED') {
    title = `⚠️ *FIRSAT KAÇTI / YAPI BOZULDU*`;
    msg = `${dirEmoji} *${op.symbol}* bekleyen sinyali fiyata giriş yapamadan iptal oldu veya yapısal seviye bozuldu. Pozisyon açılmadı.`;
  }

  const tgMessage = `🏛️ *OLYMPUS | ${title}* 🏛️\n\n${msg}`;

  const res = await safeTelegramApiCall(token, 'sendMessage', {
    chat_id: chatId,
    text: tgMessage,
    parse_mode: 'Markdown'
  });

  if (res.ok) {
    console.log(`[Telegram] Sinyal durum güncellemesi gönderildi: ${op.symbol} -> ${type}`);
  } else {
    console.warn(`[Telegram] Sinyal güncelleme uyarısı (${op.symbol} -> ${type}): ${res.error}`);
  }
}

/**
 * GÖREV 4.2: Portföy Rotasyon Bildirimi (sendTelegramPortfolioRotation)
 * Bir varlık çift eşikli histerezisi geçip mevcut bir varlığı portföyden düşürdüğünde
 * Telegram'a şık, acil ve net bir rotasyon bildirimi gönderir.
 */
export async function sendTelegramPortfolioRotation(
  outAsset: SignalOpportunity,
  inAsset: SignalOpportunity,
  reason: string,
  netAlpha: number
) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;

  const dedupKey = `ROTATION_${outAsset.symbol}_${inAsset.symbol}_${Math.floor(Date.now() / (1000 * 60 * 60 * 6))}`;
  if (!shouldDispatchTelegram(dedupKey, 6 * 60 * 60 * 1000)) {
    return;
  }

  const outScore = optionalFinite(outAsset.curatorScore) ?? optionalFinite(outAsset.overallScore);
  const inScore = optionalFinite(inAsset.curatorScore) ?? optionalFinite(inAsset.overallScore);

  const tgMessage = `🔄 *OLYMPUS ELİT PORTFÖY ROTASYONU (SWAP)* 🔄\n\n` +
    `🔴 *Çıkarılan*: *${outAsset.symbol}* (Skor: %${outScore === null ? 'N/A' : outScore})\n` +
    `🟢 *Eklenen*: *${inAsset.symbol}* (Skor: %${inScore === null ? 'N/A' : inScore})\n` +
    `📊 *Net Asimetri Kazancı*: \`${netAlpha >= 0 ? '+' : ''}${netAlpha.toFixed(2)}R\`\n` +
    `⚖️ *Gerekçe*: ${reason}\n\n` +
    `_Sistem global 10 varlık tavanını korumak için en zayıf pozisyonu daha yüksek asimetrili adayla değiştirdi._`;

  const res = await safeTelegramApiCall(token, 'sendMessage', {
    chat_id: chatId,
    text: tgMessage,
    parse_mode: 'Markdown'
  });

  if (res.ok) {
    console.log(`[Telegram] Rotasyon bildirimi gönderildi: ${outAsset.symbol} -> ${inAsset.symbol}`);
  } else {
    console.warn(`[Telegram] Rotasyon bildirim uyarısı (${outAsset.symbol} -> ${inAsset.symbol}): ${res.error}`);
  }
}

export async function sendTelegramCustomMessage(text: string, customToken?: string, customChatId?: string): Promise<{ success: boolean; message: string }> {
  const token = customToken || process.env.TELEGRAM_BOT_TOKEN;
  const chatId = customChatId || process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    return { success: false, message: 'Telegram Bot Token veya Chat ID girilmedi. Lütfen ayarlarınızı kontrol edin.' };
  }

  const res = await safeTelegramApiCall(token, 'sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'Markdown'
  });

  if (res.ok) {
    return { success: true, message: 'Telegram bildirimi gerçek Telegram botunuza başarıyla iletildi.' };
  } else {
    return { success: false, message: res.error || 'Telegram API hatası' };
  }
}