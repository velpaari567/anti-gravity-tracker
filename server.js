require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'emails.json');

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
// Data Helpers
// ===========================
function loadData() {
  const raw = fs.readFileSync(DATA_FILE, 'utf8');
  return JSON.parse(raw);
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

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

// Unique key for notification tracking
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
function checkCooldowns() {
  const data = loadData();

  data.emails.forEach((record) => {
    if (!record.lastMarkedUsed) return;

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
  });
}

setInterval(checkCooldowns, 30 * 1000);

// ===========================
// API Routes
// ===========================

// GET emails by platform
app.get('/api/emails', (req, res) => {
  const platform = req.query.platform || 'antigravity';
  const data = loadData();
  const filtered = data.emails.filter((r) => r.platform === platform);
  const results = filtered.map((record) => calculateStatus(record));
  res.json(results);
});

// POST add a new email
app.post('/api/emails', (req, res) => {
  const { email, tier, platform } = req.body;
  if (!email || !email.trim()) {
    return res.status(400).json({ error: 'Email is required' });
  }

  const plat = platform || 'antigravity';
  const data = loadData();
  const exists = data.emails.find(
    (e) => e.email.toLowerCase() === email.trim().toLowerCase() && e.platform === plat
  );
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

  data.emails.push(newRecord);
  saveData(data);
  res.json(calculateStatus(newRecord));
});

// POST mark as used
app.post('/api/emails/mark-used', (req, res) => {
  const { email, platform } = req.body;
  if (!email) return res.status(400).json({ error: 'Email is required' });

  const plat = platform || 'antigravity';
  const data = loadData();
  const record = data.emails.find(
    (e) => e.email.toLowerCase() === email.trim().toLowerCase() && e.platform === plat
  );
  if (!record) return res.status(404).json({ error: 'Email not found' });

  resetDailyIfNeeded(record);
  record.lastMarkedUsed = new Date().toISOString();
  record.usesToday += 1;
  saveData(data);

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
});

// POST reset
app.post('/api/emails/reset', (req, res) => {
  const { email, platform } = req.body;
  if (!email) return res.status(400).json({ error: 'Email is required' });

  const plat = platform || 'antigravity';
  const data = loadData();
  const record = data.emails.find(
    (e) => e.email.toLowerCase() === email.trim().toLowerCase() && e.platform === plat
  );
  if (!record) return res.status(404).json({ error: 'Email not found' });

  record.lastMarkedUsed = null;
  record.usesToday = Math.max(0, record.usesToday - 1);
  saveData(data);

  notifiedEmails.delete(notifKey(email.toLowerCase(), plat));
  res.json(calculateStatus(record));
});

// PATCH update email settings (cooldown, tier, dailyLimit)
app.patch('/api/emails/settings', (req, res) => {
  const { email, platform, cooldownHours, tier, dailyLimit } = req.body;
  if (!email) return res.status(400).json({ error: 'Email is required' });

  const plat = platform || 'antigravity';
  const data = loadData();
  const record = data.emails.find(
    (e) => e.email.toLowerCase() === email.trim().toLowerCase() && e.platform === plat
  );
  if (!record) return res.status(404).json({ error: 'Email not found' });

  if (cooldownHours !== undefined && cooldownHours > 0) record.cooldownHours = Number(cooldownHours);
  if (tier === 'free' || tier === 'pro') record.tier = tier;
  if (dailyLimit !== undefined && dailyLimit > 0) record.dailyLimit = Number(dailyLimit);

  saveData(data);
  res.json(calculateStatus(record));
});

// DELETE
app.delete('/api/emails/:platform/:email', (req, res) => {
  const emailParam = decodeURIComponent(req.params.email).toLowerCase();
  const plat = req.params.platform;
  const data = loadData();
  const idx = data.emails.findIndex(
    (e) => e.email.toLowerCase() === emailParam && e.platform === plat
  );
  if (idx === -1) return res.status(404).json({ error: 'Email not found' });

  data.emails.splice(idx, 1);
  saveData(data);
  notifiedEmails.delete(notifKey(emailParam, plat));
  res.json({ success: true });
});

// ===========================
// Start
// ===========================
app.listen(PORT, () => {
  console.log(`\n  ⚡ Anti-Gravity Cloud Opus Tracker`);
  console.log(`  🌐 Running at http://localhost:${PORT}`);
  console.log(`  📧 ${loadData().emails.length} email records loaded`);
  console.log(`  🤖 Telegram notifications active`);
  console.log(`  🔔 Checking cooldowns every 30 seconds\n`);

  checkCooldowns();

  sendTelegram(
    `🚀 <b>Anti-Gravity Tracker Online!</b>\n\n` +
    `Monitoring ${loadData().emails.length} email records.\n` +
    `You'll get notified when cooldowns end.`
  );
});
