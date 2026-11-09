import { SupportTicketCategory } from './firebase';

export const TELEGRAM_BOT_TOKEN =
  '8840715412:AAGY9Q4akcFltFzQL3zqMprURRy-238GRCY';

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
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function saveTelegramChatIds(ids: string[]): void {
  try {
    const unique = Array.from(new Set(ids.map((id) => String(id).trim()).filter(Boolean)));
    localStorage.setItem(STORAGE_TG_CHAT_IDS_KEY, JSON.stringify(unique));
  } catch {
    // ignore storage errors
  }
}

export function addManualTelegramChatId(chatId: string): string[] {
  const clean = chatId.trim();
  if (!clean) return loadSavedTelegramChatIds();
  const current = loadSavedTelegramChatIds();
  const updated = Array.from(new Set([clean, ...current]));
  saveTelegramChatIds(updated);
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
 * Discovers chat_ids of the admin/users who pressed /start or messaged the bot.
 * Does NOT pass `offset` so updates remain in Telegram's buffer for all visitors.
 */
export async function discoverTelegramChatIds(): Promise<string[]> {
  const existing = new Set<string>(loadSavedTelegramChatIds());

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
          existing.add(String(chatId));
        }
      }
    }
  } catch {
    // ignore network errors
  }

  const finalIds = Array.from(existing);
  if (finalIds.length > 0) {
    saveTelegramChatIds(finalIds);
  }
  return finalIds;
}

export async function sendSupportMessageToTelegram(params: {
  displayName: string;
  contactInfo: string;
  category: SupportTicketCategory;
  questionRef?: string;
  message: string;
}): Promise<{
  sentToTelegram: boolean;
  chatIds: string[];
  botInfo: TelegramBotInfo | null;
}> {
  const [chatIds, botInfo] = await Promise.all([
    discoverTelegramChatIds(),
    fetchTelegramBotInfo(),
  ]);

  if (chatIds.length === 0) {
    return {
      sentToTelegram: false,
      chatIds: [],
      botInfo,
    };
  }

  const categoryTitle =
    CATEGORY_TITLES[params.category] || CATEGORY_TITLES.question_issue;
  const lines = [
    '📩 Новое обращение с сайта Тренажёра ЭЭСиС',
    '',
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

  await Promise.all(
    chatIds.map(async (chatId) => {
      try {
        const res = await fetch(
          `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              chat_id: chatId,
              text,
            }),
          }
        );
        const json = await res.json();
        if (json && json.ok) {
          deliveredCount++;
        }
      } catch {
        // ignore individual chat send error
      }
    })
  );

  return {
    sentToTelegram: deliveredCount > 0,
    chatIds,
    botInfo,
  };
}
