import {
  SupportTicketCategory,
  loadCloudTelegramChatIds,
  saveCloudTelegramChatIds,
} from './firebase';

export const TELEGRAM_BOT_TOKEN =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_TELEGRAM_BOT_TOKEN) ||
  '8840715412:AAGY9Q4akcFltFzQL3zqMprURRy-238GRCY';

// Once discovered/configured, you can also list permanent fallback admin chat IDs here
const DEFAULT_ADMIN_CHAT_IDS: string[] = ['535919638'];

const STORAGE_TG_CHAT_IDS_KEY = 'eesis_tg_chat_ids_v1';
const STORAGE_TG_BOT_INFO_KEY = 'eesis_tg_bot_info_v1';

export interface TelegramBotInfo {
  id: number;
  username: string;
  firstName: string;
}

const CATEGORY_TITLES: Record<SupportTicketCategory, string> = {
  question_issue: '⚠️ Исправление вопроса / Ошибка в тесте',
  technical: '🛠 Техническая проблема / Жалоба',
  suggestion: '💡 Предложение / Идея',
};

export function loadSavedTelegramChatIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_TG_CHAT_IDS_KEY);
    if (!raw) return [...DEFAULT_ADMIN_CHAT_IDS];
    const parsed = JSON.parse(raw);
    const localIds = Array.isArray(parsed)
      ? parsed.map(String).filter(Boolean)
      : [];
    return Array.from(new Set([...DEFAULT_ADMIN_CHAT_IDS, ...localIds]));
  } catch {
    return [...DEFAULT_ADMIN_CHAT_IDS];
  }
}

export function saveTelegramChatIds(ids: string[]): void {
  try {
    const unique = Array.from(
      new Set(ids.map((id) => String(id).trim()).filter(Boolean))
    );
    localStorage.setItem(STORAGE_TG_CHAT_IDS_KEY, JSON.stringify(unique));
  } catch {
    // ignore storage errors
  }
}

export async function addManualTelegramChatId(
  chatId: string,
  syncToCloudIfAdmin = false
): Promise<string[]> {
  const clean = chatId.trim();
  if (!clean) return loadSavedTelegramChatIds();
  const current = loadSavedTelegramChatIds();
  const updated = Array.from(new Set([clean, ...current]));
  saveTelegramChatIds(updated);
  if (syncToCloudIfAdmin) {
    await saveCloudTelegramChatIds(updated).catch(() => false);
  }
  return updated;
}

export async function fetchTelegramBotInfo(): Promise<TelegramBotInfo | null> {
  try {
    const cached = localStorage.getItem(STORAGE_TG_BOT_INFO_KEY);
    if (cached) {
      const parsed = JSON.parse(cached) as TelegramBotInfo;
      if (parsed && parsed.username) return parsed;
    }
  } catch {
    // ignore cache error
  }

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getMe`
    );
    const data = await res.json();
    if (data && data.ok && data.result) {
      const info: TelegramBotInfo = {
        id: Number(data.result.id),
        username: String(data.result.username || ''),
        firstName: String(data.result.first_name || 'Поддержка ЭЭСиС'),
      };
      try {
        localStorage.setItem(STORAGE_TG_BOT_INFO_KEY, JSON.stringify(info));
      } catch {
        // ignore
      }
      return info;
    }
  } catch {
    // ignore network error
  }
  return null;
}

/**
 * Discovers chat_ids from:
 * 1) Local storage + hardcoded defaults
 * 2) Shared Firestore /appConfig/telegram (persists across all visitors & devices)
 * 3) Telegram getUpdates buffer (catches recent /start clicks within 24h)
 */
export async function discoverTelegramChatIds(
  syncToCloudIfAdmin = false
): Promise<string[]> {
  const localIds = loadSavedTelegramChatIds();
  const cloudIds = await loadCloudTelegramChatIds().catch(() => []);
  const combined = new Set<string>([...localIds, ...cloudIds]);

  let foundNewFromUpdates = false;
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates`
    );
    const data = await res.json();
    if (data && data.ok && Array.isArray(data.result)) {
      for (const upd of data.result) {
        const chatId =
          upd?.message?.chat?.id ??
          upd?.edited_message?.chat?.id ??
          upd?.my_chat_member?.chat?.id ??
          upd?.channel_post?.chat?.id ??
          upd?.callback_query?.message?.chat?.id;
        if (chatId !== undefined && chatId !== null) {
          const strId = String(chatId).trim();
          if (strId && !combined.has(strId)) {
            foundNewFromUpdates = true;
          }
          if (strId) combined.add(strId);
        }
      }
    }
  } catch {
    // ignore network errors
  }

  const finalIds = Array.from(combined);
  if (finalIds.length > 0) {
    saveTelegramChatIds(finalIds);
    // Persist newly discovered or local-only IDs into Firestore so ALL users can send messages
    const cloudSet = new Set(cloudIds);
    const needsCloudSync =
      syncToCloudIfAdmin &&
      (foundNewFromUpdates || finalIds.some((id) => !cloudSet.has(id)));
    if (needsCloudSync) {
      await saveCloudTelegramChatIds(finalIds).catch(() => false);
    }
  }
  return finalIds;
}

async function postTelegramSendMessage(
  chatId: string,
  text: string
): Promise<{ ok: boolean; description?: string; networkError?: boolean }> {
  try {
    // Use application/x-www-form-urlencoded (CORS simple request — avoids OPTIONS preflight blocks)
    const body = new URLSearchParams({
      chat_id: chatId,
      text,
    });
    const res = await fetch(
      `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
      {
        method: 'POST',
        body,
      }
    );
    const json = await res.json();
    if (json && json.ok) {
      return { ok: true };
    }
    return {
      ok: false,
      description: String(json?.description || `HTTP ${res.status}`),
    };
  } catch (err) {
    return {
      ok: false,
      networkError: true,
      description: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function sendTelegramTestMessage(
  chatIds: string[]
): Promise<{ ok: boolean; errorDetail?: string }> {
  if (chatIds.length === 0) {
    return { ok: false, errorDetail: 'Chat ID не указан' };
  }
  const text =
    '✅ Проверка связи: бот поддержки Тренажёра ЭЭСиС успешно подключён! Все обращения студентов будут приходить сюда.';

  let lastError: string | undefined;
  for (const id of chatIds) {
    const res = await postTelegramSendMessage(id, text);
    if (res.ok) return { ok: true };
    lastError = res.description;
  }
  return { ok: false, errorDetail: lastError };
}

export async function sendSupportMessageToTelegram(params: {
  displayName: string;
  contactInfo: string;
  testPart: '2' | '3';
  category: SupportTicketCategory;
  questionRef?: string;
  message: string;
}): Promise<{
  sentToTelegram: boolean;
  chatIds: string[];
  botInfo: TelegramBotInfo | null;
  errorReason?: 'no_chat_id' | 'network_blocked' | 'telegram_api_error';
  errorDetail?: string;
}> {
  const [chatIds, botInfo] = await Promise.all([
    discoverTelegramChatIds(false),
    fetchTelegramBotInfo(),
  ]);

  if (chatIds.length === 0) {
    return {
      sentToTelegram: false,
      chatIds: [],
      botInfo,
      errorReason: 'no_chat_id',
      errorDetail:
        'Получатель в Telegram ещё не привязан (администратору нужно нажать /start в боте).',
    };
  }

  const categoryTitle =
    CATEGORY_TITLES[params.category] || CATEGORY_TITLES.question_issue;
  const lines = [
    '📩 Новое обращение с сайта Тренажёра',
    '',
    `📚 Раздел: Тест ${params.testPart}`,
    `📌 Тема: ${categoryTitle}`,
    ...(params.questionRef
      ? [`🔢 Вопрос: № ${params.questionRef.trim()}`]
      : []),
    `👤 От: ${params.displayName.trim() || 'Студент'}`,
    `📱 Контакт для связи: ${params.contactInfo.trim() || 'Не указан'}`,
    '',
    '💬 Сообщение:',
    params.message.trim(),
  ];

  const text = lines.join('\n');
  let deliveredCount = 0;
  let hadNetworkError = false;
  let lastApiError: string | undefined;

  await Promise.all(
    chatIds.map(async (chatId) => {
      const res = await postTelegramSendMessage(chatId, text);
      if (res.ok) {
        deliveredCount++;
      } else {
        if (res.networkError) hadNetworkError = true;
        if (res.description) lastApiError = res.description;
      }
    })
  );

  return {
    sentToTelegram: deliveredCount > 0,
    chatIds,
    botInfo,
    ...(deliveredCount === 0
      ? {
          errorReason: hadNetworkError
            ? ('network_blocked' as const)
            : ('telegram_api_error' as const),
          errorDetail: lastApiError,
        }
      : {}),
  };
}
