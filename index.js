/**
 * Telegram AI Image Generator Bot
 * Pollinations.ai API orqali ishlaydi
 */

require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const crypto = require("crypto");

// Bot tokenini tekshirish
const token = process.env.BOT_TOKEN;
if (!token) {
    console.error("XATO: .env faylida BOT_TOKEN topilmadi!");
    process.exit(1);
}

// Cooldown saqlash uchun (Map: userId -> lastTimestamp)
const cooldowns = new Map();
const COOLDOWN_TIME = 15000; // 15 soniya

/**
 * IPv6 muammosini hal qilish uchun TelegramBot sozlamalari
 * request.agentOptions.family = 4 ulanishni faqat IPv4 orqali amalga oshiradi
 */
const bot = new TelegramBot(token, {
    polling: true,
    request: {
        agentOptions: {
            family: 4
        }
    }
});

/**
 * Ma'lum vaqt kutish funksiyasi
 * @param {number} ms 
 */
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Pollinations AI uchun URL yaratish
 * @param {string} prompt 
 */
function buildImageUrl(prompt) {
    const seed = crypto.randomInt(0, 999999999);
    const encodedPrompt = encodeURIComponent(prompt);
    // Parametrlar: width, height, seed, nologo, enhance
    return `https://image.pollinations.ai/prompt/${encodedPrompt}?width=1024&height=1024&seed=${seed}&nologo=true&enhance=true`;
}

/**
 * Rasmni Buffer ko'rinishida yuklab olish (Retry mexanizmi bilan)
 * @param {string} prompt 
 * @param {number} retries 
 */
async function generateImageBuffer(prompt, retries = 3) {
    const url = buildImageUrl(prompt);
    
    for (let i = 0; i < retries; i++) {
        try {
            // Node 18+ built-in fetch
            const response = await fetch(url);
            
            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
            
            const arrayBuffer = await response.arrayBuffer();
            return Buffer.from(arrayBuffer);
        } catch (error) {
            console.error(`Urinish #${i + 1} muvaffaqiyatsiz: ${error.message}`);
            if (i === retries - 1) throw error;
            await sleep(2000); // Retrylar orasida 2 soniya kutish
        }
    }
}

/**
 * Cooldown tekshirish
 * @param {number} userId 
 */
function checkCooldown(userId) {
    const now = Date.now();
    const lastTime = cooldowns.get(userId) || 0;
    
    if (now - lastTime < COOLDOWN_TIME) {
        const remaining = Math.ceil((COOLDOWN_TIME - (now - lastTime)) / 1000);
        return { isLimited: true, remaining };
    }
    
    cooldowns.set(userId, now);
    return { isLimited: false };
}

/**
 * Asosiy prompt ishlovchisi
 * @param {object} msg 
 * @param {string} promptText 
 */
async function handlePrompt(msg, promptText) {
    const chatId = msg.chat.id;
    const userId = msg.from.id;

    if (!promptText || promptText.length < 3) {
        return bot.sendMessage(chatId, "Iltimos, rasm uchun batafsilroq matn (prompt) yuboring.");
    }

    // Cooldown tekshirish
    const cooldownStatus = checkCooldown(userId);
    if (cooldownStatus.isLimited) {
        return bot.sendMessage(chatId, `⏳ Iltimos, biroz kuting. Keyingi rasm uchun ${cooldownStatus.remaining} soniya qoldi.`);
    }

    const waitMsg = await bot.sendMessage(chatId, "🎨 Rasm tayyorlanmoqda, iltimos kuting...");

    try {
        const imageBuffer = await generateImageBuffer(promptText);
        
        await bot.sendPhoto(chatId, imageBuffer, {
            caption: `✅ Tayyor! \nPrompt: ${promptText.substring(0, 100)}`,
            reply_to_message_id: msg.message_id
        });
        
    } catch (error) {
        console.error("Rasm yuborishda xatolik:", error);
        bot.sendMessage(chatId, "❌ Kechirasiz, rasm yaratishda xatolik yuz berdi. Keyinroq qayta urinib ko'ring.");
    } finally {
        bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
    }
}

// --- Bot Komandalari ---

bot.onText(/\/start/, (msg) => {
    bot.sendMessage(msg.chat.id, "Assalomu alaykum! Men AI orqali rasm yaratuvchi botman.\n\nRasm yaratish uchun matn yuboring yoki /img buyrug'idan foydalaning.");
});

bot.onText(/\/help/, (msg) => {
    bot.sendMessage(msg.chat.id, "Botdan foydalanish:\n1. Shunchaki rasm ta'rifini yozib yuboring.\n2. Yoki /img <matn> ko'rinishida yozing.\n\nNamuna: /img kosmosdagi robot mushuk");
});

bot.onText(/\/img (.+)/, (msg, match) => {
    handlePrompt(msg, match[1]);
});

// Oddiy matnli xabarlarni tutib olish
bot.on('message', (msg) => {
    if (msg.text && !msg.text.startsWith('/')) {
        handlePrompt(msg, msg.text);
    }
});

// --- Xatolarni boshqarish ---

bot.on('polling_error', (error) => {
    // ETIMEDOUT xatolarini log qilish
    console.error(`[Polling Error] ${error.code}: ${error.message}`);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
});

console.log("Bot muvaffaqiyatli ishga tushdi...");