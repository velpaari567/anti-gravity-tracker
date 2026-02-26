require('dotenv').config();
const express = require('express');
const path = require('path');
const https = require('https');
const { MongoClient } = require('mongodb');

const app = express();
const PORT = process.env.PORT || 3000;

// ===========================
// Telegram Bot Config
// ===========================
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';

// Track which emails we already sent notifications for (to avoid spam)
const notifiedEmails = new Set();

// Platform display names
const PLATFORM_NAMES = {
  antigravity: 'Anti-Gravity Cloud Opus',
  googleflow: 'Google Flow'
};

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ===========================
// MongoDB Connection
// ===========================
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017';
const DB_NAME = 'antigravity_tracker';
const COLLECTION = 'emails';

let db;
let emailsCol;

async function connectDB() {
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  db = client.db(DB_NAME);
  emailsCol = db.collection(COLLECTION);

  // Check if collection is empty — seed with defaults
  const count = await emailsCol.countDocuments();
  if (count === 0) {
    console.log('  📋 Seeding default emails...');
    await seedDefaults();
  }

  console.log('  ✅ MongoDB connected');
}

async function seedDefaults() {
  const defaults = [
    { email: 'a.b.dworkskk@gmail.com', platform: 'antigravity', tier: 'pro', cooldownHours: 2, dailyLimit: 50, lastMarkedUsed: null, usesToday: 0, lastResetDate: null },
    { email: 'connectwithmreditor@gmail.com', platform: 'antigravity', tier: 'pro', cooldownHours: 2, dailyLimit: 50, lastMarkedUsed: null, usesToday: 0, lastResetDate: null },
    { email: 'am451086@gmail.com', platform: 'antigravity', tier: 'pro', cooldownHours: 2, dailyLimit: 50, lastMarkedUsed: null, usesToday: 0, lastResetDate: null },
    { email: 'tempomailis001@gmail.com', platform: 'antigravity', tier: 'free', cooldownHours: 8, dailyLimit: 5, lastMarkedUsed: null, usesToday: 0, lastResetDate: null },
    { email: 'aiworkflowabd@gmail.com', platform: 'antigravity', tier: 'free', cooldownHours: 8, dailyLimit: 5, lastMarkedUsed: null, usesToday: 0, lastResetDate: null },
    { email: 'a.b.dworkskk@gmail.com', platform: 'googleflow', tier: 'pro', cooldownHours: 24, dailyLimit: 50, lastMarkedUsed: null, usesToday: 0, lastResetDate: null },
    { email: 'connectwithmreditor@gmail.com', platform: 'googleflow', tier: 'pro', cooldownHours: 24, dailyLimit: 50, lastMarkedUsed: null, usesToday: 0, lastResetDate: null },
    { email: 'am451086@gmail.com', platform: 'googleflow', tier: 'pro', cooldownHours: 24, dailyLimit: 50, lastMarkedUsed: null, usesToday: 0, lastResetDate: null },
    { email: 'tempomailis001@gmail.com', platform: 'googleflow', tier: 'free', cooldownHours: 24, dailyLimit: 5, lastMarkedUsed: null, usesToday: 0, lastResetDate: null },
    { email: 'aiworkflowabd@gmail.com', platform: 'googleflow', tier: 'free', cooldownHours: 24, dailyLimit: 5, lastMarkedUsed: null, usesToday: 0, lastResetDate: null }
  ];
  await emailsCol.insertMany(defaults);
}

// ===========================
// Data Helpers
// ===========================
function resetDailyIfNeeded(record) {
  const today = new Date().toISOString().split('T')[0];
  if (record.lastResetDate !== today) {
    record.usesToday = 0;
    record.lastResetDate = today;
  }
  return record;
}

function calculateStatus(record) {
  record = resetDailyIfNeeded(record);
  const now = Date.now();

  if (!record.lastMarkedUsed) {
    return {
      email: record.email,
      platform: record.platform,
      tier: record.tier,
      status: 'available',
      message: `${PLATFORM_NAMES[record.platform] || record.platform} is available!`,
      cooldownHours: record.cooldownHours,
      dailyLimit: record.dailyLimit,
      usesToday: record.usesToday,
      remainingSeconds: 0
    };
  }

  const lastUsed = new Date(record.lastMarkedUsed).getTime();
  const cooldownMs = record.cooldownHours * 60 * 60 * 1000;
  const availableAt = lastUsed + cooldownMs;
  const remainingMs = availableAt - now;

  if (remainingMs > 0) {
    return {
      email: record.email,
      platform: record.platform,
      tier: record.tier,
      status: 'cooldown',
      message: 'On cooldown.',
      cooldownHours: record.cooldownHours,
      dailyLimit: record.dailyLimit,
      usesToday: record.usesToday,
      remainingSeconds: Math.ceil(remainingMs / 1000),
      availableAt: new Date(availableAt).toISOString()
    };
  }

  return {
    email: record.email,
    platform: record.platform,
    tier: record.tier,
    status: 'available',
    message: `${PLATFORM_NAMES[record.platform] || record.platform} is available!`,
    cooldownHours: record.cooldownHours,
    dailyLimit: record.dailyLimit,
    usesToday: record.usesToday,
    remainingSeconds: 0
  };
}

function notifKey(email, platform) {
  return `${platform}::${email}`;
}

// ===========================
// Telegram Helper
// ===========================
function sendTelegram(message) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return Promise.resolve(false);

  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
  const payload = JSON.stringify({
    chat_id: TELEGRAM_CHAT_ID,
    text: message,
    parse_mode: 'HTML'
  });

  const options = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload)
    }
  };

  return new Promise((resolve) => {
    const req = https.request(url, options, (res) => {
      let body = '';
      res.on('data', (c) => body += c);
      res.on('end', () => {
        if (res.statusCode === 200) {
          console.log(`  📨 Telegram notification sent!`);
          resolve(true);
        } else {
          console.error(`  ❌ Telegram error: ${body}`);
          resolve(false);
        }
      });
    });
    req.on('error', (err) => {
      console.error(`  ❌ Telegram failed:`, err.message);
      resolve(false);
    });
    req.write(payload);
    req.end();
  });
}

// ===========================
// Background Cooldown Checker
// ===========================
async function checkCooldowns() {
  try {
    const records = await emailsCol.find({ lastMarkedUsed: { $ne: null } }).toArray();

    for (const record of records) {
      const status = calculateStatus(record);
      const key = notifKey(record.email, record.platform);

      if (status.status === 'available' && !notifiedEmails.has(key)) {
        notifiedEmails.add(key);

        const tierEmoji = record.tier === 'pro' ? '⭐' : '🆓';
        const platName = PLATFORM_NAMES[record.platform] || record.platform;
        sendTelegram(
          `✅ <b>${platName} Available!</b>\n\n` +
          `${tierEmoji} <b>${record.email}</b>\n` +
          `Platform: ${platName}\n` +
          `Tier: ${record.tier.toUpperCase()}\n\n` +
          `Ready to use again! 🚀`
        );
      } else if (status.status === 'cooldown') {
        notifiedEmails.delete(key);
      }
    }
  } catch (err) {
    console.error('  ❌ Cooldown check error:', err.message);
  }
}

setInterval(checkCooldowns, 30 * 1000);

// ===========================
// API Routes
// ===========================

// GET emails by platform
app.get('/api/emails', async (req, res) => {
  try {
    const platform = req.query.platform || 'antigravity';
    const records = await emailsCol.find({ platform }).toArray();
    const results = records.map((r) => calculateStatus(r));
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// POST add a new email
app.post('/api/emails', async (req, res) => {
  try {
    const { email, tier, platform } = req.body;
    if (!email || !email.trim()) {
      return res.status(400).json({ error: 'Email is required' });
    }

    const plat = platform || 'antigravity';
    const exists = await emailsCol.findOne({
      email: email.trim().toLowerCase(),
      platform: plat
    });
    if (exists) {
      return res.status(409).json({ error: 'Email already exists for this platform' });
    }

    const tierValue = tier === 'pro' ? 'pro' : 'free';
    const newRecord = {
      email: email.trim().toLowerCase(),
      platform: plat,
      tier: tierValue,
      cooldownHours: tierValue === 'pro' ? 2 : 8,
      dailyLimit: tierValue === 'pro' ? 50 : 5,
      lastMarkedUsed: null,
      usesToday: 0,
      lastResetDate: null
    };

    await emailsCol.insertOne(newRecord);
    res.json(calculateStatus(newRecord));
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// POST mark as used
app.post('/api/emails/mark-used', async (req, res) => {
  try {
    const { email, platform } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required' });

    const plat = platform || 'antigravity';
    const record = await emailsCol.findOne({
      email: email.trim().toLowerCase(),
      platform: plat
    });
    if (!record) return res.status(404).json({ error: 'Email not found' });

    resetDailyIfNeeded(record);
    const now = new Date().toISOString();

    await emailsCol.updateOne(
      { _id: record._id },
      { $set: { lastMarkedUsed: now, usesToday: record.usesToday + 1, lastResetDate: record.lastResetDate } }
    );

    record.lastMarkedUsed = now;
    record.usesToday += 1;

    const key = notifKey(email.toLowerCase(), plat);
    notifiedEmails.delete(key);

    const tierEmoji = record.tier === 'pro' ? '⭐' : '🆓';
    const platName = PLATFORM_NAMES[plat] || plat;
    const hours = record.cooldownHours;
    sendTelegram(
      `⏳ <b>Cooldown Started</b>\n\n` +
      `${tierEmoji} <b>${record.email}</b>\n` +
      `Platform: ${platName}\n` +
      `Cooldown: ${hours} hours\n` +
      `Available at: ${new Date(Date.now() + hours * 3600000).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })} IST`
    );

    res.json(calculateStatus(record));
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// POST reset
app.post('/api/emails/reset', async (req, res) => {
  try {
    const { email, platform } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required' });

    const plat = platform || 'antigravity';
    const record = await emailsCol.findOne({
      email: email.trim().toLowerCase(),
      platform: plat
    });
    if (!record) return res.status(404).json({ error: 'Email not found' });

    const newUses = Math.max(0, record.usesToday - 1);
    await emailsCol.updateOne(
      { _id: record._id },
      { $set: { lastMarkedUsed: null, usesToday: newUses } }
    );

    record.lastMarkedUsed = null;
    record.usesToday = newUses;

    notifiedEmails.delete(notifKey(email.toLowerCase(), plat));
    res.json(calculateStatus(record));
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// PATCH update email settings
app.patch('/api/emails/settings', async (req, res) => {
  try {
    const { email, platform, cooldownHours, tier, dailyLimit } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required' });

    const plat = platform || 'antigravity';
    const record = await emailsCol.findOne({
      email: email.trim().toLowerCase(),
      platform: plat
    });
    if (!record) return res.status(404).json({ error: 'Email not found' });

    const updates = {};
    if (cooldownHours !== undefined && cooldownHours > 0) updates.cooldownHours = Number(cooldownHours);
    if (tier === 'free' || tier === 'pro') updates.tier = tier;
    if (dailyLimit !== undefined && dailyLimit > 0) updates.dailyLimit = Number(dailyLimit);

    if (Object.keys(updates).length > 0) {
      await emailsCol.updateOne({ _id: record._id }, { $set: updates });
      Object.assign(record, updates);
    }

    res.json(calculateStatus(record));
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// DELETE
app.delete('/api/emails/:platform/:email', async (req, res) => {
  try {
    const emailParam = decodeURIComponent(req.params.email).toLowerCase();
    const plat = req.params.platform;

    const result = await emailsCol.deleteOne({ email: emailParam, platform: plat });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Email not found' });

    notifiedEmails.delete(notifKey(emailParam, plat));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// ===========================
// Start
// ===========================
async function start() {
  try {
    await connectDB();

    app.listen(PORT, () => {
      console.log(`\n  ⚡ Anti-Gravity Cloud Opus Tracker`);
      console.log(`  🌐 Running at http://localhost:${PORT}`);
      console.log(`  🤖 Telegram notifications active`);
      console.log(`  🔔 Checking cooldowns every 30 seconds\n`);

      checkCooldowns();

      sendTelegram(
        `🚀 <b>Anti-Gravity Tracker Online!</b>\n\n` +
        `You'll get notified when cooldowns end.`
      );
    });
  } catch (err) {
    console.error('  ❌ Failed to start:', err.message);
    process.exit(1);
  }
}

start();
