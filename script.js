/**
 * 🔐 Brute Force Attack Simulator — Frontend Controller
 * ======================================================
 * Handles UI interactions, real-time polling, chart rendering,
 * and all simulation controls.
 */

// ============================================================
// CONFIGURATION
// ============================================================

const API = {
  setup:    '/api/setup',
  preset:   '/api/preset',
  strength: '/api/strength',
  start:    '/api/simulate/start',
  pause:    '/api/simulate/pause',
  stop:     '/api/simulate/stop',
  speed:    '/api/simulate/speed',
  status:   '/api/status',
  reset:    '/api/reset',
  export:   '/api/export',
  manual:   '/api/manual-login',
  config:   '/api/config'
};

const POLL_INTERVAL = 40; // ms (Faster polling for high-speed simulation)

// ============================================================
// STATE
// ============================================================

let pollTimer = null;
let charts = {};
let isSimRunning = false;
let lastAttemptCount = 0;
let typingAnimFrame = null;

// ============================================================
// HELPERS
// ============================================================

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  
  // Flask can be picky about empty bodies with JSON headers
  if (method === 'POST' && !body) body = {};
  
  if (body) opts.body = JSON.stringify(body);
  
  try {
    const res = await fetch(url, opts);
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Server error' }));
      return { error: err.error || `HTTP ${res.status}` };
    }
    return res.json();
  } catch (e) {
    console.error('API Error:', e);
    return { error: 'Network error or server down' };
  }
}

function $(sel) { return document.querySelector(sel); }
function $$(sel) { return document.querySelectorAll(sel); }

function formatTime(seconds) {
  if (seconds == null) return '--';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 10);
  return m > 0 ? `${m}m ${s}.${ms}s` : `${s}.${ms}s`;
}

// ============================================================
// TOAST NOTIFICATIONS
// ============================================================

function showToast(message, type = 'info', duration = 3500) {
  const container = $('#toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `<span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('fade-out');
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

// ============================================================
// THEME TOGGLE
// ============================================================

function togglePasswordVisibility(inputId, buttonId) {
  const input = document.getElementById(inputId);
  const button = document.getElementById(buttonId);
  if (!input || !button) return;
  const isPassword = input.type === 'password';
  
  input.type = isPassword ? 'text' : 'password';
  
  // Update icon
  if (isPassword) {
    button.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="eye-off-icon"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>
    `;
  } else {
    button.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="eye-icon"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
    `;
  }
}

function initTheme() {
  const saved = localStorage.getItem('theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);

  const toggle = $('#theme-toggle');
  if (toggle) {
    toggle.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      const next = current === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('theme', next);
      updateChartTheme();
    });
  }
}

// ============================================================
// PASSWORD STRENGTH METER
// ============================================================

async function checkPasswordStrength(password) {
  if (!password) {
    updateStrengthUI(null);
    return;
  }
  const data = await api(API.strength, 'POST', { password });
  updateStrengthUI(data);
}

function updateStrengthUI(data) {
  const fill = $('#strength-fill');
  const label = $('#strength-label');
  if (!fill || !label) return;

  if (!data) {
    fill.style.width = '0%';
    fill.className = 'strength-meter-fill';
    label.textContent = '';
    return;
  }

  fill.style.width = data.score + '%';
  fill.className = 'strength-meter-fill ' + data.level;
  label.textContent = data.level.charAt(0).toUpperCase() + data.level.slice(1) +
                      ` (${data.score}/100)`;
  label.style.color = data.level === 'strong' ? 'var(--success)' :
                       data.level === 'medium' ? 'var(--warning)' : 'var(--danger)';
}

// ============================================================
// ACCOUNT SETUP
// ============================================================

async function setupAccount() {
  const userEl = $('#input-username');
  const pwEl = $('#input-password');
  if (!userEl || !pwEl) return;

  const username = userEl.value.trim() || 'admin';
  const password = pwEl.value.trim();
  const charsetMode = $('#charset-mode').value;

  if (!password) {
    showToast('Please enter a password', 'error');
    return;
  }

  const data = await api(API.setup, 'POST', { username, password, charset_mode: charsetMode });
  if (data.error) {
    showToast(data.error, 'error');
    return;
  }

  showToast(`Account "${username}" created`, 'success');
  updateStrengthUI(data.strength);
  enableSimControls(true);
}

async function usePreset(strength) {
  const charsetMode = $('#charset-mode').value;
  const data = await api(API.preset, 'POST', { strength, charset_mode: charsetMode });
  if (data.error) {
    showToast(data.error, 'error');
    return;
  }

  // Update chips
  $$('.chip').forEach(c => {
    c.classList.remove('active');
    if (c.textContent.toLowerCase().includes(strength)) {
      c.classList.add('active');
    }
  });

  showToast(`${strength} password set — ${data.password_hint}`, 'info');
  updateStrengthUI(data.strength);
  enableSimControls(true);
  const pwEl = $('#input-password');
  if (pwEl) {
    pwEl.value = '';
    pwEl.placeholder = data.password_hint;
  }
}

// ============================================================
// SIMULATION CONTROLS
// ============================================================

async function startSimulation() {
  try {
    const data = await api(API.start, 'POST');

    if (data.error) {
      showToast(data.error, 'error');
      return;
    }

    showToast('🚀 Simulation started', 'info');
    isSimRunning = true;
    updateControlButtons('running');
    startPolling();
    resetCharts();
  } catch (err) {
    console.error('Start error:', err);
    showToast('Failed to start simulation', 'error');
  }
}

async function pauseSimulation() {
  const data = await api(API.pause, 'POST');
  if (data.error) return showToast(data.error, 'error');

  if (data.paused) {
    showToast('⏸ Simulation paused', 'warning');
    updateControlButtons('paused');
  } else {
    showToast('▶ Simulation resumed', 'info');
    updateControlButtons('running');
  }
}

async function stopSimulation() {
  await api(API.stop, 'POST');
  isSimRunning = false;
  stopPolling();
  showToast('⏹ Simulation stopped', 'warning');
  updateControlButtons('idle');
}

async function resetSystem() {
  await api(API.reset, 'POST');
  isSimRunning = false;
  stopPolling();
  lastAttemptCount = 0;

  // Clear UI
  updateControlButtons('idle');
  updateStatusBanner('idle', 'System ready');
  $('#terminal-output').innerHTML = '';
  $('#current-pw-display').textContent = '';
  $('#login-sim-pw').value = '';
  $('#login-sim-pw').style.borderColor = '';
  $('#login-sim-pw').style.color = '';
  $('#btn-auto-login').style.display = 'none';
  updateMetrics({
    total_attempts: 0, failed_attempts: 0, successful_attempts: 0,
    lockouts_triggered: 0, time_elapsed: 0, crack_time: null,
    failed_streak: 0, max_before_lockout: null
  });
  
  // Sync UI with current config after reset
  pollStatus();
  
  resetCharts();
  enableSimControls(false);
  $$('.chip').forEach(c => c.classList.remove('active'));
  $('#input-password').value = '';
  $('#input-password').placeholder = 'Enter password...';
  updateStrengthUI(null);

  showToast('🔄 System reset', 'info');
}

function updateControlButtons(state) {
  const btnStart = $('#btn-start');
  const btnPause = $('#btn-pause');
  const btnResume = $('#btn-resume');
  const btnStop  = $('#btn-stop');

  btnStart.disabled = state === 'running' || state === 'paused';
  btnStop.disabled  = state === 'idle';

  if (state === 'paused') {
    btnPause.style.display = 'none';
    btnResume.style.display = 'inline-flex';
    btnResume.disabled = false;
  } else {
    btnPause.style.display = 'inline-flex';
    btnResume.style.display = 'none';
    btnPause.disabled = state === 'idle';
  }
}

function enableSimControls(enabled) {
  $('#btn-start').disabled = !enabled;
}

// ============================================================
// POLLING & REAL-TIME UPDATES
// ============================================================

function startPolling() {
  stopPolling();
  pollTimer = setInterval(pollStatus, POLL_INTERVAL);
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function pollStatus() {
  try {
    const data = await api(API.status);
    updateDashboard(data);

    // Auto-stop polling when simulation ends
    if (!data.simulation_running && data.status !== 'locked') {
      if (data.status === 'cracked' || data.status === 'exhausted') {
        isSimRunning = false;
        stopPolling();
        updateControlButtons('idle');

        if (data.status === 'cracked') {
          showToast(`🔓 Password cracked: "${data.account_info.cracked_password}" in ${formatTime(data.metrics.crack_time)}`, 'success', 6000);
        }
      }
    }
  } catch (e) {
    console.error('Poll error:', e);
  }
}

function updateDashboard(data) {
  // Status banner
  updateStatusBanner(data.status, getStatusMessage(data));

  // Current attempt typing animation
  if (data.current_attempt) {
    animateTyping(data.current_attempt);
  }

  // Terminal log
  updateTerminal(data.recent_attempts);

  // Metrics
  updateMetrics(data.metrics);

  // Progress bar (streak towards lockout)
  updateProgressBar(data.metrics.failed_streak, data.metrics.max_before_lockout);

  // Charts
  updateChartsData(data);

  // Login sim card animation
  const autoLoginBtn = $('#btn-auto-login');
  if (data.status === 'cracked' && data.account_info.cracked_password) {
    const pw = data.account_info.cracked_password;
    $('#login-sim-pw').value = pw;
    $('#current-pw-display').textContent = pw;
    $('#login-sim-pw').style.borderColor = 'var(--success)';
    $('#login-sim-pw').style.color = 'var(--success)';
    autoLoginBtn.style.display = 'block';
  }
  if (data.status === 'locked') {
    $('#login-sim-pw').style.borderColor = 'var(--locked)';
    autoLoginBtn.style.display = 'none';
  }
  if (data.status === 'idle' || data.status === 'paused') {
    autoLoginBtn.style.display = 'none';
  }
}

function getStatusMessage(data) {
  switch (data.status) {
    case 'idle':      return 'System ready — configure and start';
    case 'running':   return `Attempting passwords... (${data.metrics.total_attempts} tried)`;
    case 'paused':    return 'Simulation paused';
    case 'locked':    return `🔒 Account locked — ${data.lock_info.remaining}s remaining`;
    case 'cracked':   return `🔓 Password cracked in ${formatTime(data.metrics.crack_time)}!`;
    case 'exhausted': return 'All candidates exhausted';
    default:          return data.status;
  }
}

function updateStatusBanner(status, message) {
  const banner = $('#status-banner');
  banner.className = 'status-banner ' + status;
  $('#status-text').textContent = message;
}

function animateTyping(password) {
  if (typingAnimFrame) cancelAnimationFrame(typingAnimFrame);
  
  typingAnimFrame = requestAnimationFrame(() => {
    const display = $('#current-pw-display');
    const simPw = $('#login-sim-pw');
    
    if (display) display.textContent = password;
    if (simPw) {
      simPw.value = password;
      simPw.style.borderColor = '';
      simPw.style.color = '';
    }
  });
}

function updateTerminal(attempts) {
  const terminal = $('#terminal-output');

  if (!attempts || attempts.length === 0) return;

  // Only render new attempts
  const newCount = attempts.length;
  if (newCount <= lastAttemptCount && lastAttemptCount > 0) return;

  const startIdx = lastAttemptCount > 0 ? lastAttemptCount : 0;
  const fragment = document.createDocumentFragment();

  for (let i = startIdx; i < newCount; i++) {
    const a = attempts[i];
    const line = document.createElement('div');
    line.className = 'terminal-line';
    line.innerHTML = `
      <span class="attempt-num">#${a.attempt}</span>
      <span class="attempt-pw">${escapeHtml(a.password)}</span>
      <span class="attempt-status ${a.result}">${a.result.toUpperCase()}</span>
    `;
    fragment.appendChild(line);
  }

  terminal.appendChild(fragment);
  terminal.scrollTop = terminal.scrollHeight;
  lastAttemptCount = newCount;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function updateMetrics(m) {
  $('#metric-total').textContent = m.total_attempts.toLocaleString();
  $('#metric-failed').textContent = m.failed_attempts.toLocaleString();
  $('#metric-success').textContent = m.successful_attempts.toLocaleString();
  $('#metric-lockouts').textContent = m.lockouts_triggered.toLocaleString();
  $('#metric-time').textContent = formatTime(m.time_elapsed);
  $('#metric-crack').textContent = m.crack_time != null ? formatTime(m.crack_time) : '--';
}

function updateProgressBar(streak, max) {
  if (!max) {
    $('#lockout-progress-fill').style.width = '0%';
    $('#lockout-label').textContent = `${streak} / -- attempts before lockout`;
    return;
  }
  
  const isUnlimited = max >= 10000000;
  const pct = isUnlimited ? 0 : Math.min((streak / max) * 100, 100);
  
  $('#lockout-progress-fill').style.width = pct + '%';
  
  if (isUnlimited) {
    $('#lockout-label').textContent = `${streak.toLocaleString()} attempts (Lockout disabled)`;
  } else {
    $('#lockout-label').textContent = `${streak.toLocaleString()} / ${max.toLocaleString()} attempts before lockout`;
  }
}

// ============================================================
// CHARTS (Chart.js)
// ============================================================

function getChartColors() {
  const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
  return {
    grid: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
    text: isDark ? '#94a3b8' : '#475569'
  };
}

function initCharts() {
  const colors = getChartColors();

  // Line Chart — Attempts Over Time
  charts.line = new Chart($('#chart-line'), {
    type: 'line',
    data: {
      labels: [],
      datasets: [{
        label: 'Cumulative Attempts',
        data: [],
        borderColor: '#6366f1',
        backgroundColor: 'rgba(99,102,241,0.15)',
        fill: true,
        tension: 0.35,
        pointRadius: 0,
        borderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      plugins: { legend: { display: false } },
      scales: {
        x: { title: { display: true, text: 'Time (s)', color: colors.text },
             ticks: { color: colors.text, maxTicksLimit: 10 },
             grid: { color: colors.grid } },
        y: { title: { display: true, text: 'Attempts', color: colors.text },
             ticks: { color: colors.text },
             grid: { color: colors.grid }, beginAtZero: true }
      }
    }
  });

  // Pie Chart — Success vs Failure
  charts.pie = new Chart($('#chart-pie'), {
    type: 'doughnut',
    data: {
      labels: ['Failed', 'Success', 'Lockouts'],
      datasets: [{
        data: [0, 0, 0],
        backgroundColor: ['#ef4444', '#22c55e', '#f97316'],
        borderWidth: 0,
        hoverOffset: 8
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 400 },
      plugins: {
        legend: { position: 'bottom', labels: { color: colors.text, padding: 14, usePointStyle: true } }
      },
      cutout: '65%'
    }
  });

  // Bar Chart — Strength vs Crack Time
  charts.bar = new Chart($('#chart-bar'), {
    type: 'bar',
    data: {
      labels: ['Weak', 'Medium', 'Strong'],
      datasets: [{
        label: 'Crack Time (s)',
        data: [0, 0, 0],
        backgroundColor: ['#ef4444', '#f59e0b', '#22c55e'],
        borderRadius: 6,
        barPercentage: 0.5
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 400 },
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: colors.text }, grid: { display: false } },
        y: { title: { display: true, text: 'Seconds', color: colors.text },
             ticks: { color: colors.text },
             grid: { color: colors.grid }, beginAtZero: true }
      }
    }
  });
}

function updateChartTheme() {
  const colors = getChartColors();
  Object.values(charts).forEach(chart => {
    if (chart.options.scales) {
      Object.values(chart.options.scales).forEach(scale => {
        if (scale.ticks) scale.ticks.color = colors.text;
        if (scale.title) scale.title.color = colors.text;
        if (scale.grid) scale.grid.color = colors.grid;
      });
    }
    if (chart.options.plugins?.legend?.labels) {
      chart.options.plugins.legend.labels.color = colors.text;
    }
    chart.update('none');
  });
}

function updateChartsData(data) {
  // Line chart
  if (data.timeline && data.timeline.length > 0) {
    const labels = data.timeline.map(t => t.time);
    const values = data.timeline.map(t => t.attempts);
    charts.line.data.labels = labels;
    charts.line.data.datasets[0].data = values;
    charts.line.update('none');
  }

  // Pie chart
  const m = data.metrics;
  charts.pie.data.datasets[0].data = [
    m.failed_attempts,
    m.successful_attempts,
    m.lockouts_triggered
  ];
  charts.pie.update('none');

  // Bar chart — update current strength slot
  if (data.status === 'cracked' && m.crack_time != null) {
    const strength = data.account_info?.strength?.level;
    const idx = strength === 'weak' ? 0 : strength === 'medium' ? 1 : 2;
    charts.bar.data.datasets[0].data[idx] = m.crack_time;
    charts.bar.update('none');
  }
}

function resetCharts() {
  if (charts.line) {
    charts.line.data.labels = [];
    charts.line.data.datasets[0].data = [];
    charts.line.update('none');
  }
  if (charts.pie) {
    charts.pie.data.datasets[0].data = [0, 0, 0];
    charts.pie.update('none');
  }
  // Don't reset bar chart — it accumulates across runs
  lastAttemptCount = 0;
}

// ============================================================
// RATE LIMIT CONFIG
// ============================================================

const MAX_ATTEMPTS_MAPPING = {
  0: 5,
  1: 10,
  2: 50,
  3: 100,
  4: 500,
  5: 1000,
  6: 10000000 // 10 Million
};

const LOCKOUT_DUR_MAPPING = {
  0: 1,
  1: 5,
  2: 10,
  3: 15,
  4: 20
};

function updateMaxAttemptsDisplay() {
  const slider = $('#input-max-attempts');
  const display = $('#max-attempts-value');
  const val = parseInt(slider.value);
  
  if (val === 6) {
    display.textContent = 'Unlimited attempts';
  } else {
    display.textContent = MAX_ATTEMPTS_MAPPING[val] + ' attempts';
  }
}

function updateLockoutDurDisplay() {
  const slider = $('#input-lockout-dur');
  const display = $('#lockout-dur-value');
  const val = parseInt(slider.value);
  display.textContent = LOCKOUT_DUR_MAPPING[val] + 's';
}

async function updateConfig() {
  const maxAttemptsIdx = parseInt($('#input-max-attempts').value);
  const maxAttempts = MAX_ATTEMPTS_MAPPING[maxAttemptsIdx];
  
  const lockoutDurIdx = parseInt($('#input-lockout-dur').value);
  const lockoutDur = LOCKOUT_DUR_MAPPING[lockoutDurIdx];

  const data = await api(API.config, 'POST', {
    max_failed_attempts: maxAttempts,
    lockout_duration: lockoutDur
  });

  if (data.error) {
    showToast(data.error, 'error');
    return;
  }

  const attemptsText = maxAttempts >= 10000000 ? 'Unlimited' : data.max_failed_attempts;
  showToast(`⚙️ Lockout after ${attemptsText} fails, ${data.lockout_duration}s lock`, 'success');
}

// ============================================================
// EXPORT RESULTS
// ============================================================

async function exportResults() {
  try {
    const data = await api(API.export);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brute-force-results-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('📥 Results exported', 'success');
  } catch (e) {
    showToast('Export failed', 'error');
  }
}

// ============================================================
// MANUAL LOGIN
// ============================================================

async function manualLogin() {
  const username = $('#manual-username').value.trim();
  const password = $('#manual-password').value.trim();

  if (!username || !password) {
    showToast('Enter username and password', 'error');
    return;
  }

  const data = await api(API.manual, 'POST', { username, password });

  if (data.error) {
    showToast(data.error, 'error');
    return;
  }

  if (data.success) {
    showToast('✅ Login successful!', 'success');
  } else {
    showToast(data.message || 'Login failed', data.status === 'locked' ? 'warning' : 'error');
  }
}

async function manualLoginFromSim() {
  const username = $('#input-username').value.trim() || 'admin';
  const password = $('#login-sim-pw').value;

  if (!password) {
    showToast('No password to login with', 'error');
    return;
  }

  const data = await api(API.manual, 'POST', { username, password });

  if (data.error) {
    showToast(data.error, 'error');
    return;
  }

  if (data.success) {
    showToast('✅ Login successful!', 'success');
  } else {
    showToast(data.message || 'Login failed', data.status === 'locked' ? 'warning' : 'error');
  }
}

// ============================================================
// INITIALIZATION
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  initCharts();

  // Password input — live strength check
  let strengthTimer;
  $('#input-password').addEventListener('input', (e) => {
    clearTimeout(strengthTimer);
    strengthTimer = setTimeout(() => checkPasswordStrength(e.target.value), 250);
  });

  // Max Attempts slider
  $('#input-max-attempts').addEventListener('input', updateMaxAttemptsDisplay);
  updateMaxAttemptsDisplay();

  // Lockout Duration slider
  $('#input-lockout-dur').addEventListener('input', updateLockoutDurDisplay);
  updateLockoutDurDisplay();

  // Initial state
  enableSimControls(false);
  updateControlButtons('idle');
  updateStatusBanner('idle', 'System ready — configure an account to begin');

  // Initial sync with backend config
  pollStatus();

  console.log('🔐 Brute Force Simulator initialized');
});
