/**
 * AdminMessageManager
 * Persistent player <-> site-admin inbox with MongoDB and JSON fallback.
 */

const fs = require('fs');
const path = require('path');
const { randomUUID: uuidv4 } = require('crypto');

let AdminMessageThread = null;
try {
    ({ AdminMessageThread } = require('./models'));
} catch (error) {
    console.warn('[AdminMessages] Mongo model unavailable:', error.message);
}

const { ADMIN_MESSAGES_FILE: THREADS_FILE } = require('./dataPaths');
const { createSaveQueue } = require('./saveQueue');
const threads = new Map();
const threadSaves = createSaveQueue({ name: 'support', model: () => AdminMessageThread, row: playerId => threads.get(playerId) || null, soon: 0 });
const SEND_LIMIT_MS = 5000; // เก็บข้อความไม่เสร็จในนี้ = บอกคนส่งว่าไม่สำเร็จ
let useDatabase = false;
// ยังอ่านกล่องข้อความเดิมไม่ได้ = ห้ามรับ/เขียน ไม่งั้นกล่องที่เพิ่งเริ่มใหม่จะทับข้อความเก่าทั้งกล่อง
let loadPending = false;

function normalizeMessage(message) {
    return {
        messageId: String(message.messageId || uuidv4()),
        sender: message.sender === 'admin' ? 'admin' : 'user',
        body: String(message.body || ''),
        createdAt: new Date(message.createdAt || Date.now()).toISOString(),
        readAt: message.readAt ? new Date(message.readAt).toISOString() : null
    };
}

function normalizeThread(thread) {
    const messages = Array.isArray(thread.messages) ? thread.messages.map(normalizeMessage) : [];
    return {
        playerId: String(thread.playerId || ''),
        playerName: String(thread.playerName || 'Unknown'),
        messages,
        createdAt: new Date(thread.createdAt || messages[0]?.createdAt || Date.now()).toISOString(),
        updatedAt: new Date(thread.updatedAt || Date.now()).toISOString(),
        lastMessageAt: new Date(thread.lastMessageAt || messages[messages.length - 1]?.createdAt || Date.now()).toISOString()
    };
}

async function initAdminMessageManager() {
    const { isDBConnected } = require('./database');
    useDatabase = Boolean(AdminMessageThread && isDBConnected());

    if (useDatabase) {
        loadPending = true;
        const storedThreads = await AdminMessageThread.find({}).sort({ lastMessageAt: -1 }).lean();
        loadPending = false;
        threads.clear();
        threadSaves.reset();
        storedThreads.forEach(thread => {
            const normalized = normalizeThread(thread);
            threads.set(normalized.playerId, normalized);
        });
        console.log(`✅ Admin messages using MongoDB (${threads.size} threads)`);
        return;
    }

    threads.clear();
    if (fs.existsSync(THREADS_FILE)) {
        try {
            const raw = JSON.parse(fs.readFileSync(THREADS_FILE, 'utf8'));
            const storedThreads = Array.isArray(raw) ? raw : Object.values(raw || {});
            storedThreads.forEach(thread => {
                const normalized = normalizeThread(thread);
                if (normalized.playerId) threads.set(normalized.playerId, normalized);
            });
        } catch (error) {
            console.error('[AdminMessages] Could not read JSON fallback:', error.message);
        }
    }
    console.log(`📁 Admin messages using JSON (${threads.size} threads)`);
}

function saveJson() {
    if (useDatabase) return;
    const directory = path.dirname(THREADS_FILE);
    fs.mkdirSync(directory, { recursive: true });
    const temporaryFile = `${THREADS_FILE}.${process.pid}.tmp`;
    const payload = Object.fromEntries(Array.from(threads.entries()));
    fs.writeFileSync(temporaryFile, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(temporaryFile, THREADS_FILE);
}

function saveThread(playerId) {
    if (useDatabase) threadSaves.mark(playerId);
    else saveJson();
}

function summarizeThread(thread) {
    const lastMessage = thread.messages[thread.messages.length - 1] || null;
    return {
        playerId: thread.playerId,
        playerName: thread.playerName,
        lastMessage,
        lastMessageAt: thread.lastMessageAt,
        unreadForAdmin: thread.messages.filter(message => message.sender === 'user' && !message.readAt).length,
        unreadForUser: thread.messages.filter(message => message.sender === 'admin' && !message.readAt).length,
        messageCount: thread.messages.length
    };
}

function getUnreadAdminCount() {
    return Array.from(threads.values()).reduce((count, thread) => {
        return count + thread.messages.filter(message => message.sender === 'user' && !message.readAt).length;
    }, 0);
}

function listThreads() {
    return Array.from(threads.values())
        .map(summarizeThread)
        .sort((a, b) => new Date(b.lastMessageAt) - new Date(a.lastMessageAt));
}

function getThread(playerId) {
    const thread = threads.get(String(playerId));
    if (!thread) {
        return {
            playerId: String(playerId),
            playerName: 'Unknown',
            messages: [],
            unreadForAdmin: 0,
            unreadForUser: 0
        };
    }
    return {
        ...thread,
        ...summarizeThread(thread)
    };
}

function assertLoaded() {
    if (loadPending) throw new Error('กล่องข้อความยังโหลดไม่เสร็จ');
}

async function appendMessage(playerId, playerName, sender, body) {
    assertLoaded();
    const now = new Date().toISOString();
    const existing = threads.get(String(playerId));
    const thread = existing || normalizeThread({
        playerId,
        playerName,
        messages: [],
        createdAt: now,
        updatedAt: now,
        lastMessageAt: now
    });
    const message = normalizeMessage({
        messageId: uuidv4(),
        sender,
        body,
        createdAt: now,
        readAt: null
    });

    thread.playerName = String(playerName || thread.playerName || 'Unknown');
    thread.messages.push(message);
    thread.updatedAt = now;
    thread.lastMessageAt = now;
    threads.set(thread.playerId, thread);
    try {
        saveThread(thread.playerId);
        if (useDatabase && !(await threadSaves.saved(thread.playerId, SEND_LIMIT_MS))) throw new Error('ฐานข้อมูลไม่ตอบ');
    } catch (error) {
        // ยังไม่ได้เก็บ = ยังไม่ถือว่าส่ง เอาออกก่อน ไม่งั้นกดส่งใหม่แล้วได้ข้อความซ้ำ
        withdrawMessage(thread, message);
        throw error;
    }
    return { message, thread: getThread(thread.playerId) };
}

function withdrawMessage(thread, message) {
    thread.messages = thread.messages.filter(item => item !== message);
    const last = thread.messages[thread.messages.length - 1];
    if (last) thread.lastMessageAt = last.createdAt;
    else threads.delete(thread.playerId);
    if (useDatabase) saveThread(thread.playerId);
}

async function markRead(playerId, reader) {
    assertLoaded();
    const thread = threads.get(String(playerId));
    if (!thread) return getThread(playerId);

    const senderToMark = reader === 'admin' ? 'user' : 'admin';
    const now = new Date().toISOString();
    let changed = false;
    thread.messages.forEach(message => {
        if (message.sender === senderToMark && !message.readAt) {
            message.readAt = now;
            changed = true;
        }
    });
    if (changed) {
        thread.updatedAt = now;
        saveThread(thread.playerId);
    }
    return getThread(playerId);
}

/** เขียนกล่องข้อความที่ค้างอยู่เดี๋ยวนี้ · true = ลงครบ */
function persistNow(ms) {
    return useDatabase ? threadSaves.flush(ms) : Promise.resolve(true);
}

/** บัญชีถูกลบ: ทิ้งทั้งบทสนทนา (แถวในฐานข้อมูลลบที่ playerErasure.js) · คืนจำนวนข้อความ */
function forget(playerIds) {
    const found = playerIds.map(id => threads.get(String(id))).filter(Boolean);
    found.forEach(thread => threads.delete(thread.playerId));
    if (found.length && !useDatabase) saveJson();
    return found.reduce((sum, thread) => sum + thread.messages.length, 0);
}

module.exports = {
    initAdminMessageManager,
    listThreads,
    getThread,
    appendMessage,
    markRead,
    forget,
    getUnreadAdminCount,
    persistNow
};
