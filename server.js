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

  // Never used yet
  if (!record.lastMarkedUsed) {
    return {
      email: record.email,
      tier: record.tier,
      status: 'available',
      message: 'Cloud Opus 4.6 Thinking is available!',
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
    // Still in cooldown
    return {
      email: record.email,
      tier: record.tier,
      status: 'cooldown',
      message: 'Cloud Opus is on cooldown.',
      cooldownHours: record.cooldownHours,
      dailyLimit: record.dailyLimit,
      usesToday: record.usesToday,
      remainingSeconds: Math.ceil(remainingMs / 1000),
      availableAt: new Date(availableAt).toISOString()
    };
  }

  // Cooldown passed
  return {
    email: record.email,
    tier: record.tier,
    status: 'available',
    message: 'Cloud Opus 4.6 Thinking is available!',
    cooldownHours: record.cooldownHours,
    dailyLimit: record.dailyLimit,
    usesToday: record.usesToday,
    remainingSeconds: 0
  };
}

// ===========================
// Telegram Helper
// ===========================
function sendTelegram(message) {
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

  return new Promise((resolve, reject) => {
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
      console.error(`  ❌ Telegram request failed:`, err.message);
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
    if (!record.lastMarkedUsed) return; // Not on cooldown

    const status = calculateStatus(record);

    if (status.status === 'available' && !notifiedEmails.has(record.email)) {
      // Cooldown just ended — send notification!
      notifiedEmails.add(record.email);

      const tierEmoji = record.tier === 'pro' ? '⭐' : '🆓';
      const message =
        `✅ <b>Cloud Opus Available!</b>\n\n` +
        `${tierEmoji} <b>${record.email}</b>\n` +
        `Tier: ${record.tier.toUpperCase()}\n\n` +
        `Cloud Opus 4.6 Thinking is now available again! 🚀\n` +
        `Go use it before the next cooldown.`;

      sendTelegram(message);
    } else if (status.status === 'cooldown') {
      // Still on cooldown — make sure we can notify when it ends
      notifiedEmails.delete(record.email);
    }
  });
}

// Run cooldown checker every 30 seconds
setInterval(checkCooldowns, 30 * 1000);

// ===========================
// API Routes
// ===========================

// GET all emails and their status
app.get('/api/emails', (req, res) => {
  const data = loadData();
  const results = data.emails.map((record) => calculateStatus(record));
  res.json(results);
});

// POST add a new email
app.post('/api/emails', (req, res) => {
  const { email, tier } = req.body;
  if (!email || !email.trim()) {
    return res.status(400).json({ error: 'Email is required' });
  }

  const data = loadData();
  const exists = data.emails.find(
    (e) => e.email.toLowerCase() === email.trim().toLowerCase()
  );
  if (exists) {
    return res.status(409).json({ error: 'Email already exists' });
  }

  const tierValue = tier === 'pro' ? 'pro' : 'free';
  const newRecord = {
    email: email.trim().toLowerCase(),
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

// POST mark an email as "just used Cloud Opus"
app.post('/api/emails/mark-used', (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'Email is required' });

  const data = loadData();
  const record = data.emails.find(
    (e) => e.email.toLowerCase() === email.trim().toLowerCase()
  );
  if (!record) return res.status(404).json({ error: 'Email not found' });

  resetDailyIfNeeded(record);
  record.lastMarkedUsed = new Date().toISOString();
  record.usesToday += 1;
  saveData(data);

  // Reset notification flag so we notify when cooldown ends
  notifiedEmails.delete(email.toLowerCase());

  // Send Telegram that cooldown started
  const tierEmoji = record.tier === 'pro' ? '⭐' : '🆓';
  const hours = record.cooldownHours;
  sendTelegram(
    `⏳ <b>Cooldown Started</b>\n\n` +
    `${tierEmoji} <b>${record.email}</b>\n` +
    `Cooldown: ${hours} hours\n` +
    `Available again at: ${new Date(Date.now() + hours * 3600000).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })} IST`
  );

  res.json(calculateStatus(record));
});

// POST reset timer for an email (undo "I Used It")
app.post('/api/emails/reset', (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'Email is required' });

  const data = loadData();
  const record = data.emails.find(
    (e) => e.email.toLowerCase() === email.trim().toLowerCase()
  );
  if (!record) return res.status(404).json({ error: 'Email not found' });

  record.lastMarkedUsed = null;
  record.usesToday = Math.max(0, record.usesToday - 1);
  saveData(data);

  // Clear notification tracking
  notifiedEmails.delete(email.toLowerCase());

  res.json(calculateStatus(record));
});

// DELETE remove an email
app.delete('/api/emails/:email', (req, res) => {
  const emailParam = decodeURIComponent(req.params.email).toLowerCase();
  const data = loadData();
  const idx = data.emails.findIndex(
    (e) => e.email.toLowerCase() === emailParam
  );
  if (idx === -1) return res.status(404).json({ error: 'Email not found' });

  data.emails.splice(idx, 1);
  saveData(data);
  notifiedEmails.delete(emailParam);
  res.json({ success: true });
});

// ===========================
// Start
// ===========================
app.listen(PORT, () => {
  console.log(`\n  ⚡ Anti-Gravity Cloud Opus Tracker`);
  console.log(`  🌐 Running at http://localhost:${PORT}`);
  console.log(`  📧 ${loadData().emails.length} emails loaded`);
  console.log(`  🤖 Telegram notifications active`);
  console.log(`  🔔 Checking cooldowns every 30 seconds\n`);

  // Run initial check
  checkCooldowns();

  // Send startup message
  sendTelegram(
    `🚀 <b>Anti-Gravity Tracker Online!</b>\n\n` +
    `Monitoring ${loadData().emails.length} emails.\n` +
    `You'll get notified when Cloud Opus becomes available.`
  );
});
