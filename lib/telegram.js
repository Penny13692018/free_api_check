import { sleep } from './util.js';

export function createTelegram({ getSettings, saveSettings, onUpdate }) {
  let gen = 0;

  async function call(method, body) {
    const token = getSettings().telegramToken;
    if (!token) return null;
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(45000),
      });
      return await res.json().catch(() => null);
    } catch {
      return null;
    }
  }

  async function sendMessage(text, replyMarkup) {
    const s = getSettings();
    if (!s.telegramToken || !s.telegramChatId) return false;
    const r = await call('sendMessage', { chat_id: s.telegramChatId, text, reply_markup: replyMarkup });
    return !!r?.ok;
  }

  async function handleUpdate(u) {
    if (u.callback_query) {
      const data = String(u.callback_query.data || '');
      if (data.startsWith('ack:')) {
        const ok = await onUpdate({ type: 'ack', siteId: data.slice(4) });
        await call('answerCallbackQuery', {
          callback_query_id: u.callback_query.id,
          text: ok ? '已確認不可用' : '這個站台現在不需要確認',
        });
        const msg = u.callback_query.message;
        if (ok && msg) {
          await call('editMessageReplyMarkup', {
            chat_id: msg.chat.id,
            message_id: msg.message_id,
            reply_markup: { inline_keyboard: [] },
          });
        }
      }
      return;
    }
    const msg = u.message;
    if (msg?.chat?.id != null && typeof msg.text === 'string') {
      const s = getSettings();
      if (!s.telegramChatId) {
        await call('sendMessage', {
          chat_id: msg.chat.id,
          text: `Chat ID：${msg.chat.id}\n把這個數字填入面板的「設定 → Chat ID」。`,
        });
      } else if (msg.text.startsWith('/start')) {
        await call('sendMessage', { chat_id: msg.chat.id, text: '公益站觀測已在這裡推送警示。' });
      }
    }
  }

  async function loop(myGen) {
    while (gen === myGen) {
      const s = getSettings();
      if (!s.telegramToken) {
        await sleep(1500);
        continue;
      }
      const r = await call('getUpdates', {
        offset: s.telegramUpdateOffset || 0,
        timeout: 20,
        allowed_updates: ['message', 'callback_query'],
      });
      if (gen !== myGen) break;
      if (!r?.ok || !Array.isArray(r.result)) {
        await sleep(2500);
        continue;
      }
      if (!r.result.length) continue;
      for (const u of r.result) {
        s.telegramUpdateOffset = Math.max(s.telegramUpdateOffset || 0, u.update_id + 1);
        await handleUpdate(u).catch(() => {});
      }
      saveSettings();
    }
  }

  return {
    sendMessage,
    restart() {
      gen += 1;
      loop(gen);
    },
    stop() {
      gen += 1;
    },
  };
}
