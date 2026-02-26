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

// Track active countdown intervals per email
const timers = {};

// ===========================
// Load Dashboard on Page Load
// ===========================
document.addEventListener('DOMContentLoaded', loadDashboard);

async function loadDashboard() {
  try {
    const res = await fetch('/api/emails');
    const emails = await res.json();

    dashboardLoading.remove();

    if (emails.length === 0) {
      emptyState.hidden = false;
      return;
    }

    emptyState.hidden = true;
    renderAllCards(emails);
  } catch (err) {
    dashboardLoading.innerHTML = '<p style="color:var(--accent-red)">Failed to load. Is the server running?</p>';
  }
}

// ===========================
// Render All Email Cards
// ===========================
function renderAllCards(emails) {
  // Clear old cards (but not the loading div)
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
      startCardTimer(data.email, data.remainingSeconds, data.cooldownHours * 3600);
    }
  });
}

// ===========================
// Create Email Card
// ===========================
function createCard(data) {
  const card = document.createElement('div');
  card.className = 'email-card';
  card.id = `card-${cssId(data.email)}`;

  const isAvailable = data.status === 'available';

  card.innerHTML = `
    <div class="email-card-header">
      <div class="email-card-left">
        <span class="tier-badge ${data.tier}">${data.tier === 'pro' ? '⭐ Pro' : '🆓 Free'}</span>
        <span class="email-card-email">${data.email}</span>
      </div>
      <div class="email-card-actions">
        <button class="btn-mark-used" onclick="markUsed('${data.email}')">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
          I Used It
        </button>
        ${!isAvailable ? `<button class="btn-reset" onclick="resetEmail('${data.email}')" title="Reset timer">
          ↺ Reset
        </button>` : ''}
        <button class="btn-delete" onclick="deleteEmail('${data.email}')" title="Remove email">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    </div>

    <div class="email-card-status">
      <div class="status-dot ${data.status}"></div>
      <span class="status-text ${data.status}" id="status-text-${cssId(data.email)}">${isAvailable ? '✅ Cloud Opus 4.6 Thinking is Available!' : '⏳ On cooldown...'}</span>
    </div>

    ${!isAvailable ? `
      <div class="email-card-timer" id="timer-${cssId(data.email)}">
        <div class="timer-block">
          <span class="timer-num" id="h-${cssId(data.email)}">00</span>
          <span class="timer-label">Hours</span>
        </div>
        <span class="timer-colon">:</span>
        <div class="timer-block">
          <span class="timer-num" id="m-${cssId(data.email)}">00</span>
          <span class="timer-label">Min</span>
        </div>
        <span class="timer-colon">:</span>
        <div class="timer-block">
          <span class="timer-num" id="s-${cssId(data.email)}">00</span>
          <span class="timer-label">Sec</span>
        </div>
      </div>
      <div class="timer-progress">
        <div class="timer-progress-fill" id="prog-${cssId(data.email)}" style="width:0%"></div>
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
function startCardTimer(email, totalSeconds, maxSeconds) {
  const id = cssId(email);

  // Clear existing timer
  if (timers[email]) clearInterval(timers[email]);

  let remaining = totalSeconds;

  function tick() {
    if (remaining <= 0) {
      clearInterval(timers[email]);
      delete timers[email];
      // Refresh this card to show "available"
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

  tick(); // Immediate first tick
  timers[email] = setInterval(tick, 1000);
}

// ===========================
// Mark as Used
// ===========================
async function markUsed(email) {
  try {
    const res = await fetch('/api/emails/mark-used', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });

    if (!res.ok) {
      const err = await res.json();
      alert(err.error || 'Failed to mark as used');
      return;
    }

    // Reload entire dashboard to refresh all cards
    loadDashboard();
  } catch (err) {
    alert('Connection error. Please try again.');
  }
}

// ===========================
// Reset Timer
// ===========================
async function resetEmail(email) {
  if (!confirm(`Reset timer for ${email}? This will cancel the current cooldown.`)) return;

  try {
    const res = await fetch('/api/emails/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });

    if (!res.ok) {
      const err = await res.json();
      alert(err.error || 'Failed to reset');
      return;
    }

    // Clear timer if active
    if (timers[email]) {
      clearInterval(timers[email]);
      delete timers[email];
    }

    loadDashboard();
  } catch (err) {
    alert('Connection error.');
  }
}

// ===========================
// Delete Email
// ===========================
async function deleteEmail(email) {
  if (!confirm(`Remove ${email} from tracking?`)) return;

  try {
    const res = await fetch(`/api/emails/${encodeURIComponent(email)}`, {
      method: 'DELETE'
    });

    if (!res.ok) {
      alert('Failed to delete email');
      return;
    }

    // Clear timer if active
    if (timers[email]) {
      clearInterval(timers[email]);
      delete timers[email];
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
      body: JSON.stringify({ email, tier })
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
function cssId(email) {
  return email.replace(/[^a-zA-Z0-9]/g, '_');
}
