// ===========================
// State
// ===========================
let currentPlatform = 'antigravity';
const timers = {};

// ===========================
// DOM Elements
// ===========================
const addEmailForm = document.getElementById('addEmailForm');
const emailInput = document.getElementById('emailInput');
const tierSelect = document.getElementById('tierSelect');
const formError = document.getElementById('formError');
const dashboard = document.getElementById('dashboard');
const dashboardLoading = document.getElementById('dashboardLoading');
const emptyState = document.getElementById('emptyState');

// ===========================
// Platform Switching
// ===========================
function switchPlatform(platform) {
  currentPlatform = platform;

  // Update tab UI
  document.querySelectorAll('.platform-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.platform === platform);
  });

  // Reload dashboard for this platform
  loadDashboard();
}

// ===========================
// Load Dashboard
// ===========================
document.addEventListener('DOMContentLoaded', loadDashboard);

async function loadDashboard() {
  try {
    const res = await fetch(`/api/emails?platform=${currentPlatform}`);
    const emails = await res.json();

    // Remove loading spinner (first time only)
    const loader = document.getElementById('dashboardLoading');
    if (loader) loader.remove();

    if (emails.length === 0) {
      dashboard.querySelectorAll('.email-card').forEach((el) => el.remove());
      emptyState.hidden = false;
      return;
    }

    emptyState.hidden = true;
    renderAllCards(emails);
  } catch (err) {
    const loader = document.getElementById('dashboardLoading');
    if (loader) loader.innerHTML = '<p style="color:var(--accent-red)">Failed to load. Is the server running?</p>';
  }
}

// ===========================
// Render All Email Cards
// ===========================
function renderAllCards(emails) {
  dashboard.querySelectorAll('.email-card').forEach((el) => el.remove());

  // Clear all timers
  Object.keys(timers).forEach((key) => {
    clearInterval(timers[key]);
    delete timers[key];
  });

  emails.forEach((data) => {
    const card = createCard(data);
    dashboard.appendChild(card);

    if (data.status === 'cooldown' && data.remainingSeconds > 0) {
      startCardTimer(data.email, data.platform, data.remainingSeconds, data.cooldownHours * 3600);
    }
  });
}

// ===========================
// Create Email Card
// ===========================
function createCard(data) {
  const card = document.createElement('div');
  card.className = 'email-card';
  card.id = `card-${cssId(data.email, data.platform)}`;

  const isAvailable = data.status === 'available';
  const id = cssId(data.email, data.platform);
  const escapedEmail = data.email.replace(/'/g, "\\'");

  card.innerHTML = `
    <div class="email-card-header">
      <div class="email-card-left">
        <span class="tier-badge ${data.tier}">${data.tier === 'pro' ? '⭐ Pro' : '🆓 Free'}</span>
        <span class="email-card-email">${data.email}</span>
      </div>
      <div class="email-card-actions">
        <button class="btn-mark-used" onclick="markUsed('${escapedEmail}', '${data.platform}')">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
          I Used It
        </button>
        ${!isAvailable ? `<button class="btn-reset" onclick="resetEmail('${escapedEmail}', '${data.platform}')" title="Reset timer">
          ↺ Reset
        </button>` : ''}
        <button class="btn-delete" onclick="deleteEmail('${escapedEmail}', '${data.platform}')" title="Remove email">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    </div>

    <div class="email-card-status">
      <div class="status-dot ${data.status}"></div>
      <span class="status-text ${data.status}" id="status-text-${id}">${isAvailable ? '✅ Available!' : '⏳ On cooldown...'}</span>
    </div>

    ${!isAvailable ? `
      <div class="email-card-timer" id="timer-${id}">
        <div class="timer-block">
          <span class="timer-num" id="h-${id}">00</span>
          <span class="timer-label">Hours</span>
        </div>
        <span class="timer-colon">:</span>
        <div class="timer-block">
          <span class="timer-num" id="m-${id}">00</span>
          <span class="timer-label">Min</span>
        </div>
        <span class="timer-colon">:</span>
        <div class="timer-block">
          <span class="timer-num" id="s-${id}">00</span>
          <span class="timer-label">Sec</span>
        </div>
      </div>
      <div class="timer-progress">
        <div class="timer-progress-fill" id="prog-${id}" style="width:0%"></div>
      </div>
    ` : ''}

    <div class="email-card-usage">
      <span class="usage-stat">Cooldown: <strong>${data.cooldownHours}h</strong></span>
      <span class="usage-stat">Used Today: <strong>${data.usesToday}</strong></span>
      <span class="usage-stat">Daily Limit: <strong>${data.dailyLimit}</strong></span>
    </div>
  `;

  return card;
}

// ===========================
// Countdown Timer per Card
// ===========================
function startCardTimer(email, platform, totalSeconds, maxSeconds) {
  const id = cssId(email, platform);
  const timerKey = `${platform}::${email}`;

  if (timers[timerKey]) clearInterval(timers[timerKey]);

  let remaining = totalSeconds;

  function tick() {
    if (remaining <= 0) {
      clearInterval(timers[timerKey]);
      delete timers[timerKey];
      loadDashboard();
      return;
    }

    const h = Math.floor(remaining / 3600);
    const m = Math.floor((remaining % 3600) / 60);
    const s = remaining % 60;

    const hEl = document.getElementById(`h-${id}`);
    const mEl = document.getElementById(`m-${id}`);
    const sEl = document.getElementById(`s-${id}`);
    const progEl = document.getElementById(`prog-${id}`);

    if (hEl) hEl.textContent = String(h).padStart(2, '0');
    if (mEl) mEl.textContent = String(m).padStart(2, '0');
    if (sEl) sEl.textContent = String(s).padStart(2, '0');

    if (progEl) {
      const elapsed = maxSeconds - remaining;
      progEl.style.width = `${Math.min((elapsed / maxSeconds) * 100, 100)}%`;
    }

    remaining--;
  }

  tick();
  timers[timerKey] = setInterval(tick, 1000);
}

// ===========================
// Mark as Used
// ===========================
async function markUsed(email, platform) {
  try {
    const res = await fetch('/api/emails/mark-used', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, platform })
    });

    if (!res.ok) {
      const err = await res.json();
      alert(err.error || 'Failed to mark as used');
      return;
    }

    loadDashboard();
  } catch (err) {
    alert('Connection error.');
  }
}

// ===========================
// Reset Timer
// ===========================
async function resetEmail(email, platform) {
  if (!confirm(`Reset timer for ${email}?`)) return;

  try {
    const res = await fetch('/api/emails/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, platform })
    });

    if (!res.ok) {
      const err = await res.json();
      alert(err.error || 'Failed to reset');
      return;
    }

    const timerKey = `${platform}::${email}`;
    if (timers[timerKey]) {
      clearInterval(timers[timerKey]);
      delete timers[timerKey];
    }

    loadDashboard();
  } catch (err) {
    alert('Connection error.');
  }
}

// ===========================
// Delete Email
// ===========================
async function deleteEmail(email, platform) {
  if (!confirm(`Remove ${email} from ${platform}?`)) return;

  try {
    const res = await fetch(`/api/emails/${platform}/${encodeURIComponent(email)}`, {
      method: 'DELETE'
    });

    if (!res.ok) {
      alert('Failed to delete');
      return;
    }

    const timerKey = `${platform}::${email}`;
    if (timers[timerKey]) {
      clearInterval(timers[timerKey]);
      delete timers[timerKey];
    }

    loadDashboard();
  } catch (err) {
    alert('Connection error.');
  }
}

// ===========================
// Add Email
// ===========================
addEmailForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  formError.hidden = true;

  const email = emailInput.value.trim();
  const tier = tierSelect.value;

  if (!email) return;

  try {
    const res = await fetch('/api/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, tier, platform: currentPlatform })
    });

    const data = await res.json();

    if (!res.ok) {
      formError.textContent = data.error || 'Failed to add email';
      formError.hidden = false;
      return;
    }

    emailInput.value = '';
    emptyState.hidden = true;
    loadDashboard();
  } catch (err) {
    formError.textContent = 'Connection error.';
    formError.hidden = false;
  }
});

// ===========================
// Utility
// ===========================
function cssId(email, platform) {
  return `${platform}_${email}`.replace(/[^a-zA-Z0-9]/g, '_');
}
