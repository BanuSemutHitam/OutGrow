/* ============================================================
   OUTGROW — REAL-TIME GYM WORKOUT COMPANION (FRONTEND APP)
   ============================================================ */

// ===================== STATE & CONFIG =====================
const API = window.OUTGROW_API_URL || (window.location.port === '5000'
  ? ''
  : `${window.location.protocol}//${window.location.hostname}:5000`);

const MUSCLE_GROUPS = ['Semua', 'Dada', 'Punggung', 'Bahu', 'Lengan', 'Kaki', 'Core', 'Lainnya'];

let token = localStorage.getItem('gym_token');
let currentUser = null;
let exerciseChart = null;

let allSplits = [];
let allSessions = [];
let allExercises = [];
let selectedLibMuscle = 'Semua';

// Active / Edit / Manual Backdate Workout State
const workoutState = {
  mode: 'start', // 'start' | 'active' | 'summary'
  logEntryType: 'live', // 'live' | 'manual'
  isManualReport: false,
  editWorkoutId: null,
  date: '',
  splitId: null,
  sessionId: null,
  startedAt: null,
  exercises: [] // [{ exercise_id, name, muscle_group, collapsed, prevSets: [], sets: [{ weight, reps, is_completed }] }]
};

let autosaveTimer = null;

// Exercise Picker State
let pickerSelectedIds = new Set();
let pickerMuscleFilter = 'Semua';

// ===================== API HELPERS =====================
async function api(endpoint, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API}${endpoint}`, { ...options, headers });
  if (res.status === 401) {
    logout();
    throw new Error('Sesi telah berakhir');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || data.error || 'Permintaan gagal');
  return data;
}

function apiGet(url) { return api(url); }
function apiPost(url, body) { return api(url, { method: 'POST', body: JSON.stringify(body) }); }
function apiPut(url, body) { return api(url, { method: 'PUT', body: JSON.stringify(body) }); }
function apiDelete(url) { return api(url, { method: 'DELETE' }); }

// ===================== TOAST NOTIFICATIONS =====================
function toast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

// ===================== AUTH FLOW =====================
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;
  try {
    const data = await apiPost('/api/auth/login', { username, password });
    token = data.token;
    localStorage.setItem('gym_token', token);
    currentUser = data.user;
    showApp();
    toast('Selamat datang kembali, ' + (currentUser.name || currentUser.username) + '!');
  } catch (err) {
    toast(err.message, 'error');
  }
});

document.getElementById('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('reg-username').value.trim();
  const password = document.getElementById('reg-password').value;
  if (username.length < 3) return toast('Username minimal 3 karakter', 'error');
  if (password.length < 6) return toast('Kata sandi minimal 6 karakter', 'error');
  try {
    const data = await apiPost('/api/auth/register', { username, password });
    token = data.token;
    localStorage.setItem('gym_token', token);
    currentUser = data.user;
    showApp();
    toast('Akun berhasil dibuat! Selamat datang, ' + (currentUser.name || currentUser.username) + '!');
  } catch (err) {
    toast(err.message, 'error');
  }
});

document.getElementById('to-register-btn').addEventListener('click', (e) => { e.preventDefault(); showAuthForm('register'); });
document.getElementById('to-login-btn').addEventListener('click', (e) => { e.preventDefault(); showAuthForm('login'); });
document.getElementById('back-to-login-btn')?.addEventListener('click', (e) => { e.preventDefault(); showAuthForm('login'); });

function showAuthForm(type) {
  document.getElementById('login-box').style.display = type === 'login' ? 'block' : 'none';
  document.getElementById('register-box').style.display = type === 'register' ? 'block' : 'none';
  const forgotBox = document.getElementById('forgot-box');
  if (forgotBox) forgotBox.style.display = type === 'forgot' ? 'block' : 'none';
}

function logout() {
  token = null;
  currentUser = null;
  localStorage.removeItem('gym_token');
  document.getElementById('auth-screen').style.display = 'flex';
  document.getElementById('app-screen').style.display = 'none';
}

document.getElementById('logout-btn').addEventListener('click', () => {
  logout();
  toast('Anda telah keluar');
});

// ===================== APP INIT =====================
async function showApp() {
  document.getElementById('auth-screen').style.display = 'none';
  document.getElementById('app-screen').style.display = 'flex';

  if (!currentUser) {
    try {
      currentUser = await apiGet('/api/users/me');
    } catch {
      return logout();
    }
  }

  document.getElementById('nav-username').textContent = currentUser.name || currentUser.username;
  document.getElementById('nav-useremail').textContent = '@' + (currentUser.username || currentUser.name);
  document.getElementById('nav-avatar').textContent = (currentUser.name || currentUser.username).charAt(0).toUpperCase();
  document.getElementById('settings-name').value = currentUser.name || currentUser.username;
  document.getElementById('settings-username').value = currentUser.username || currentUser.name;

  navigateFromHash();
  loadDashboard();
}

// ===================== SPA NAVIGATION =====================
const navLinks = document.querySelectorAll('.nav-link[data-view]');
const viewMap = {
  'dashboard': 'Dasbor',
  'log-workout': 'Catat Latihan',
  'history': 'Riwayat Latihan',
  'progress': 'Perkembangan & PR',
  'splits': 'Split & Sesi',
  'exercises': 'Daftar Latihan',
  'settings': 'Pengaturan Akun'
};

navLinks.forEach(link => {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    const view = link.dataset.view;
    window.location.hash = view;
    navigateTo(view);
  });
});

function openWorkoutLog() {
  window.location.hash = 'log-workout';
  navigateTo('log-workout');
}

document.getElementById('quick-log-btn').addEventListener('click', openWorkoutLog);
document.getElementById('side-log-btn').addEventListener('click', openWorkoutLog);
document.getElementById('dash-cta-btn').addEventListener('click', openWorkoutLog);

document.querySelectorAll('.card-action').forEach(a => {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    const hash = a.getAttribute('href').replace('#', '');
    window.location.hash = hash;
    navigateTo(hash);
  });
});

window.addEventListener('hashchange', navigateFromHash);

function navigateFromHash() {
  const hash = window.location.hash.replace('#', '') || 'dashboard';
  navigateTo(viewMap[hash] ? hash : 'dashboard');
}

function navigateTo(view) {
  navLinks.forEach(l => l.classList.toggle('active', l.dataset.view === view));
  document.querySelectorAll('.view-section').forEach(s => s.classList.remove('active'));
  document.getElementById(`view-${view}`).classList.add('active');
  document.getElementById('page-title').textContent = viewMap[view] || 'Dasbor';

  if (view === 'dashboard') loadDashboard();
  if (view === 'splits') loadSplits();
  if (view === 'exercises') loadExercises();
  if (view === 'history') loadHistory();
  if (view === 'progress') loadProgressExerciseList();
  if (view === 'log-workout') initLogWorkoutView();
}

// ===================== DASHBOARD =====================
async function loadDashboard() {
  try {
    const [stats, prs, activeServer] = await Promise.all([
      apiGet('/api/stats'),
      apiGet('/api/prs'),
      apiGet('/api/workouts/active').catch(() => null)
    ]);

    const localDraft = loadLocalDraft();
    const hasActive = Boolean(localDraft?.sessionId || activeServer);
    const ctaSub = document.getElementById('dash-cta-sub');
    const ctaTitle = document.getElementById('dash-cta-title');
    const ctaBtn = document.getElementById('dash-cta-btn');

    if (hasActive) {
      const sesName = activeServer?.session_name || 'Sesi Aktif';
      ctaSub.textContent = 'Latihan sedang berlangsung';
      ctaTitle.textContent = `⚡ Lanjutkan Latihan: ${sesName}`;
      ctaBtn.textContent = 'Lanjutkan →';
    } else {
      ctaSub.textContent = 'Siap berlatih hari ini?';
      ctaTitle.textContent = 'Mulai Sesi Latihan Baru';
      ctaBtn.textContent = '+ Mulai Latihan';
    }

    document.getElementById('dash-total-workouts').textContent = stats.totalWorkouts;
    document.getElementById('dash-total-splits').textContent = stats.totalSplits;
    document.getElementById('dash-total-exercises').textContent = stats.totalExercises;
    document.getElementById('dash-total-prs').textContent = prs.length;

    const recentList = document.getElementById('dash-recent-list');
    if (stats.recentWorkouts.length === 0) {
      recentList.innerHTML = '<div class="empty-state">Belum ada sesi latihan tercatat. Mulai catat sekarang!</div>';
    } else {
      recentList.innerHTML = stats.recentWorkouts.map(w => `
        <div class="list-item-card" onclick="viewWorkoutDetail('${w.id}')" style="cursor:pointer">
          <div>
            <strong>${esc(w.session_name)}</strong>
            <div style="font-size:0.8rem; color:var(--text-subtle)">${esc(w.split_name)} • ${formatDate(w.date)}</div>
          </div>
          <span style="color:var(--accent-primary); font-size:0.85rem;">Detail →</span>
        </div>
      `).join('');
    }

    const prsList = document.getElementById('dash-prs-list');
    if (prs.length === 0) {
      prsList.innerHTML = '<div class="empty-state">Catat latihan untuk menghitung Personal Record secara otomatis.</div>';
    } else {
      prsList.innerHTML = prs.slice(0, 6).map(p => `
        <div class="list-item-card">
          <strong>${esc(p.name)}</strong>
          <span style="color:var(--accent-primary); font-weight:700;">${p.pr} kg</span>
        </div>
      `).join('');
    }
  } catch (err) {
    console.error('Kesalahan dasbor:', err);
  }
}

// ===================== SPLITS & SESSIONS MANAGEMENT =====================
async function loadSplits() {
  try {
    const [splits, sessions] = await Promise.all([apiGet('/api/splits'), apiGet('/api/sessions')]);
    allSplits = splits;
    allSessions = sessions;
    renderSplitsList();
  } catch (err) {
    console.error('Kesalahan memuat split:', err);
  }
}

function renderSplitsList() {
  const queryText = (document.getElementById('split-search-input').value || '').trim().toLowerCase();
  const container = document.getElementById('splits-list');

  const filtered = allSplits.filter(sp => {
    if (!queryText) return true;
    const spMatch = sp.name.toLowerCase().includes(queryText);
    const sesMatch = allSessions.some(s => s.split_id === sp.id && s.name.toLowerCase().includes(queryText));
    return spMatch || sesMatch;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <p>Split atau sesi tidak ditemukan${queryText ? ` untuk "${esc(queryText)}"` : ''}.</p>
        <button class="btn btn-primary btn-sm" style="margin-top:0.75rem;" onclick="openCreateSplitModal('${esc(queryText)}')">+ Tambah Split Custom</button>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(s => {
    const sessions = allSessions.filter(ses => ses.split_id === s.id);
    return `
      <div class="split-card">
        <div class="split-header">
          <div>
            <div style="display:flex;align-items:center;gap:8px;">
              <h4>${esc(s.name)}</h4>
              <span class="${s.is_default ? 'badge-default' : 'badge-custom'}">${s.is_default ? 'Default' : 'Custom'}</span>
            </div>
            ${s.description ? `<p class="split-desc">${esc(s.description)}</p>` : ''}
          </div>
          <div style="display:flex;gap:0.5rem;">
            ${!s.is_default ? `
              <button class="btn btn-secondary btn-sm" onclick="openEditSplit('${s.id}','${esc(s.name)}','${esc(s.description || '')}')">Ubah</button>
              <button class="btn btn-danger btn-sm" onclick="deleteSplit('${s.id}')">Hapus</button>
            ` : ''}
          </div>
        </div>
        <div class="sessions-list-box">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem;">
            <span class="sessions-title">Sesi (${sessions.length})</span>
            <button class="btn btn-secondary btn-sm" onclick="openAddSession('${s.id}')">+ Tambah Sesi Custom</button>
          </div>
          <div class="sessions-tag-list">
            ${sessions.length === 0 ? '<span style="color:var(--text-subtle); font-size:0.85rem;">Belum ada sesi</span>' : ''}
            ${sessions.map(ses => `
              <span class="session-tag">
                ${esc(ses.name)}
                <span class="${ses.is_default ? 'badge-default' : 'badge-custom'}" style="font-size:9px;padding:1px 5px;">${ses.is_default ? 'Default' : 'Custom'}</span>
                ${!ses.is_default ? `
                  <button onclick="openEditSession('${s.id}', '${ses.id}', '${esc(ses.name)}')" title="Ubah" style="color:var(--text-main);">✎</button>
                  <button onclick="deleteSession('${ses.id}')" title="Hapus">✕</button>
                ` : ''}
              </span>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

document.getElementById('split-search-input').addEventListener('input', renderSplitsList);

window.openCreateSplitModal = function (prefill = '') {
  document.getElementById('split-id').value = '';
  document.getElementById('split-name').value = prefill;
  document.getElementById('split-desc').value = '';
  document.getElementById('split-modal-title').textContent = 'Buat Split Custom';
  openModal('split-modal');
};

document.getElementById('create-split-modal-btn').addEventListener('click', () => window.openCreateSplitModal());

document.getElementById('split-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('split-id').value;
  const name = document.getElementById('split-name').value;
  const description = document.getElementById('split-desc').value;
  try {
    let created;
    if (id) {
      await apiPut(`/api/splits/${id}`, { name, description });
      toast('Split berhasil diperbarui');
    } else {
      created = await apiPost('/api/splits', { name, description });
      toast('Split custom berhasil dibuat');
    }
    closeModal('split-modal');
    await loadSplits();
    if (document.getElementById('view-log-workout').classList.contains('active') && workoutState.mode === 'start') {
      if (created?.id) workoutState.splitId = created.id;
      renderStartPanel();
    }
  } catch (err) { toast(err.message, 'error'); }
});

window.openEditSplit = function (id, name, desc) {
  document.getElementById('split-id').value = id;
  document.getElementById('split-name').value = name;
  document.getElementById('split-desc').value = desc;
  document.getElementById('split-modal-title').textContent = 'Ubah Split Custom';
  openModal('split-modal');
};

window.deleteSplit = async function (id) {
  if (!confirm('Hapus split custom ini? Jika pernah dipakai di riwayat latihan, split akan diarsipkan.')) return;
  try {
    const res = await apiDelete(`/api/splits/${id}`);
    toast(res.message || 'Split dihapus');
    loadSplits();
  } catch (err) { toast(err.message, 'error'); }
};

window.openAddSession = function (splitId, prefill = '') {
  document.getElementById('session-split-id').value = splitId;
  document.getElementById('session-id').value = '';
  document.getElementById('session-name').value = prefill;
  document.getElementById('session-modal-title').textContent = 'Tambah Sesi Custom';
  openModal('session-modal');
};

window.openEditSession = function (splitId, sessionId, name) {
  document.getElementById('session-split-id').value = splitId;
  document.getElementById('session-id').value = sessionId;
  document.getElementById('session-name').value = name;
  document.getElementById('session-modal-title').textContent = 'Ubah Sesi Custom';
  openModal('session-modal');
};

document.getElementById('session-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const splitId = document.getElementById('session-split-id').value;
  const sessionId = document.getElementById('session-id').value;
  const name = document.getElementById('session-name').value;
  try {
    let created;
    if (sessionId) {
      await apiPut(`/api/sessions/${sessionId}`, { name });
      toast('Sesi berhasil diperbarui');
    } else {
      created = await apiPost(`/api/splits/${splitId}/sessions`, { name });
      toast('Sesi custom berhasil ditambahkan');
    }
    closeModal('session-modal');
    await loadSplits();
    if (document.getElementById('view-log-workout').classList.contains('active') && workoutState.mode === 'start') {
      if (created?.id) startActiveWorkout(splitId, created.id);
      else renderStartPanel();
    }
  } catch (err) { toast(err.message, 'error'); }
});

window.deleteSession = async function (id) {
  if (!confirm('Hapus sesi custom ini? Jika pernah dipakai di riwayat, sesi akan diarsipkan.')) return;
  try {
    const res = await apiDelete(`/api/sessions/${id}`);
    toast(res.message || 'Sesi dihapus');
    loadSplits();
  } catch (err) { toast(err.message, 'error'); }
};

// ===================== EXERCISES LIBRARY =====================
async function loadExercises() {
  try {
    allExercises = await apiGet('/api/exercises');
    renderMuscleFilterPills('exercise-muscle-filters', selectedLibMuscle, (m) => {
      selectedLibMuscle = m;
      renderExercisesList();
    });
    renderExercisesList();
  } catch (err) { console.error('Kesalahan memuat daftar latihan:', err); }
}

function renderMuscleFilterPills(containerId, activeMuscle, onSelect) {
  const el = document.getElementById(containerId);
  el.innerHTML = MUSCLE_GROUPS.map(m => `
    <button type="button" class="muscle-pill ${m === activeMuscle ? 'active' : ''}" data-muscle="${m}">${m}</button>
  `).join('');
  el.querySelectorAll('.muscle-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      onSelect(btn.dataset.muscle);
      renderMuscleFilterPills(containerId, btn.dataset.muscle, onSelect);
    });
  });
}

function renderExercisesList() {
  const queryText = (document.getElementById('exercise-search-input').value || '').trim().toLowerCase();
  const container = document.getElementById('exercises-list');
  const filtered = allExercises.filter(ex => {
    const matchText = !queryText || ex.name.toLowerCase().includes(queryText);
    const matchMuscle = selectedLibMuscle === 'Semua' || (ex.muscle_group || 'Lainnya') === selectedLibMuscle;
    return matchText && matchMuscle;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1;">
        <p>Gerakan tidak ditemukan${queryText ? ` untuk "${esc(queryText)}"` : ''}.</p>
        <button class="btn btn-primary btn-sm" style="margin-top:0.75rem;" onclick="openAddExerciseModal('${esc(queryText)}')">+ Tambah Latihan Custom</button>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(ex => `
    <div class="exercise-card">
      <div>
        <strong>${esc(ex.name)}</strong>
        <div style="margin-top:4px;display:flex;gap:6px;align-items:center;">
          <span class="${ex.is_default ? 'badge-default' : 'badge-custom'}">${ex.is_default ? 'Default' : 'Custom'}</span>
          <span class="helper-text">${esc(ex.muscle_group || 'Lainnya')}</span>
        </div>
      </div>
      <div class="exercise-actions">
        ${!ex.is_default ? `
          <button class="btn btn-secondary btn-sm" onclick="openEditExercise('${ex.id}', '${esc(ex.name)}', '${esc(ex.muscle_group || 'Lainnya')}')">Ubah</button>
          <button class="btn btn-danger btn-sm" onclick="deleteExercise('${ex.id}')">Hapus</button>
        ` : ''}
      </div>
    </div>
  `).join('');
}

document.getElementById('exercise-search-input').addEventListener('input', renderExercisesList);

window.openAddExerciseModal = function (prefill = '') {
  document.getElementById('exercise-id').value = '';
  document.getElementById('exercise-name').value = prefill;
  document.getElementById('exercise-muscle').value = 'Lainnya';
  document.getElementById('exercise-modal-title').textContent = 'Tambah Latihan Custom';
  openModal('exercise-modal');
};

document.getElementById('add-exercise-modal-btn').addEventListener('click', () => window.openAddExerciseModal());

document.getElementById('exercise-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('exercise-id').value;
  const name = document.getElementById('exercise-name').value;
  const muscle_group = document.getElementById('exercise-muscle').value;
  try {
    let created;
    if (id) {
      await apiPut(`/api/exercises/${id}`, { name, muscle_group });
      toast('Latihan berhasil diperbarui');
    } else {
      created = await apiPost('/api/exercises', { name, muscle_group });
      toast('Latihan custom berhasil ditambahkan');
    }
    closeModal('exercise-modal');
    await loadExercises();
    if (document.getElementById('exercise-picker-modal').style.display === 'flex') {
      if (created?.id) pickerSelectedIds.add(created.id);
      renderExercisePickerList();
    }
  } catch (err) { toast(err.message, 'error'); }
});

window.openEditExercise = function (id, name, muscleGroup = 'Lainnya') {
  document.getElementById('exercise-id').value = id;
  document.getElementById('exercise-name').value = name;
  document.getElementById('exercise-muscle').value = muscleGroup;
  document.getElementById('exercise-modal-title').textContent = 'Ubah Latihan Custom';
  openModal('exercise-modal');
};

window.deleteExercise = async function (id) {
  if (!confirm('Hapus latihan custom ini? Jika sudah pernah dicatat di riwayat, latihan akan diarsipkan agar riwayat tetap aman.')) return;
  try {
    const res = await apiDelete(`/api/exercises/${id}`);
    toast(res.message || 'Latihan dihapus');
    loadExercises();
  } catch (err) { toast(err.message, 'error'); }
};

// ===================== REAL-TIME WORKOUT COMPANION =====================
function draftKey() {
  return currentUser ? `outgrow_active_${currentUser.id}` : 'outgrow_active';
}

function loadLocalDraft() {
  try {
    const raw = localStorage.getItem(draftKey());
    return raw ? JSON.parse(raw) : null;
  } catch (_) { return null; }
}

function saveLocalDraft() {
  if (workoutState.editWorkoutId || workoutState.isManualReport || workoutState.mode === 'start') return;
  localStorage.setItem(draftKey(), JSON.stringify({
    date: workoutState.date,
    splitId: workoutState.splitId,
    sessionId: workoutState.sessionId,
    startedAt: workoutState.startedAt,
    exercises: workoutState.exercises
  }));

  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    if (!workoutState.splitId || !workoutState.sessionId || workoutState.editWorkoutId) return;
    apiPut('/api/workouts/active', {
      date: workoutState.date,
      split_id: workoutState.splitId,
      session_id: workoutState.sessionId,
      exercises: workoutState.exercises.map(ex => ({
        exercise_id: ex.exercise_id,
        sets: ex.sets.map(s => ({
          weight: s.weight === '' ? 0 : Number(s.weight),
          reps: s.reps === '' ? 0 : Number(s.reps),
          is_completed: Boolean(s.is_completed)
        }))
      }))
    }).catch(() => {});
  }, 600);
}

function clearLocalDraft() {
  clearTimeout(autosaveTimer);
  localStorage.removeItem(draftKey());
}

async function initLogWorkoutView() {
  try {
    const [splits, sessions, exercises] = await Promise.all([
      apiGet('/api/splits'),
      apiGet('/api/sessions'),
      apiGet('/api/exercises')
    ]);
    allSplits = splits;
    allSessions = sessions;
    allExercises = exercises;

    if (workoutState.editWorkoutId && workoutState.mode === 'active') {
      return renderLogMode();
    }

    if (workoutState.logEntryType === 'manual' && workoutState.mode === 'start') {
      return renderLogMode();
    }

    const local = loadLocalDraft();
    if (local?.splitId && local?.sessionId) {
      Object.assign(workoutState, {
        mode: 'active',
        editWorkoutId: null,
        date: local.date || new Date().toISOString().slice(0, 10),
        splitId: local.splitId,
        sessionId: local.sessionId,
        startedAt: local.startedAt || new Date().toISOString(),
        exercises: Array.isArray(local.exercises) ? local.exercises : []
      });
      return renderLogMode();
    }

    const serverActive = await apiGet('/api/workouts/active').catch(() => null);
    if (serverActive) {
      Object.assign(workoutState, {
        mode: 'active',
        editWorkoutId: null,
        date: (serverActive.date || new Date().toISOString().slice(0, 10)).substring(0, 10),
        splitId: serverActive.split_id,
        sessionId: serverActive.session_id,
        startedAt: serverActive.started_at || new Date().toISOString(),
        exercises: (serverActive.exercises || []).map(ex => ({
          exercise_id: ex.exercise_id,
          name: ex.exercise_name,
          muscle_group: allExercises.find(e => e.id === ex.exercise_id)?.muscle_group || 'Lainnya',
          collapsed: false,
          prevSets: [],
          sets: (ex.sets || []).map(s => ({
            weight: String(s.weight),
            reps: String(s.reps),
            is_completed: Boolean(s.is_completed)
          }))
        }))
      });
      await hydratePrevSets();
      return renderLogMode();
    }

    workoutState.mode = 'start';
    workoutState.date = new Date().toISOString().slice(0, 10);
    workoutState.splitId = null;
    workoutState.sessionId = null;
    workoutState.exercises = [];
    renderLogMode();
  } catch (err) {
    toast('Gagal memuat halaman latihan', 'error');
  }
}

function renderLogMode() {
  document.getElementById('log-start-panel').style.display = workoutState.mode === 'start' ? 'block' : 'none';
  document.getElementById('log-active-panel').style.display = workoutState.mode === 'active' ? 'block' : 'none';
  document.getElementById('log-summary-panel').style.display = workoutState.mode === 'summary' ? 'block' : 'none';

  if (workoutState.mode === 'start') {
    document.getElementById('log-date').value = workoutState.date || new Date().toISOString().slice(0, 10);
    updateModeToggleUI();
    renderStartPanel();
  } else if (workoutState.mode === 'active') {
    renderActiveWorkout();
  } else if (workoutState.mode === 'summary') {
    renderWorkoutSummary();
  }
}

// Sub-view A: 2-Tap Start
function renderStartPanel() {
  const splitQuery = (document.getElementById('log-split-search').value || '').trim().toLowerCase();
  const splitList = document.getElementById('log-split-list');
  const filteredSplits = allSplits.filter(sp => !splitQuery || sp.name.toLowerCase().includes(splitQuery));

  if (filteredSplits.length === 0) {
    splitList.innerHTML = `
      <div class="empty-state">
        <p>Split tidak ditemukan.</p>
        <button type="button" class="btn btn-secondary btn-xs" style="margin-top:6px;" onclick="openCreateSplitModal('${esc(splitQuery)}')">+ Buat Split Custom</button>
      </div>
    `;
  } else {
    splitList.innerHTML = filteredSplits.map(sp => `
      <button type="button" class="select-row ${workoutState.splitId === sp.id ? 'selected' : ''}" onclick="pickStartSplit('${sp.id}')">
        <span>${esc(sp.name)}</span>
        <span class="${sp.is_default ? 'badge-default' : 'badge-custom'}">${sp.is_default ? 'Default' : 'Custom'}</span>
      </button>
    `).join('');
  }

  const sesSearchEl = document.getElementById('log-session-search');
  const addSesBtn = document.getElementById('log-quick-add-session-btn');
  const sesList = document.getElementById('log-session-list');

  if (!workoutState.splitId) {
    sesSearchEl.disabled = true;
    addSesBtn.disabled = true;
    sesList.innerHTML = '<div class="empty-state">Pilih Split di sebelah untuk langsung memulai sesi.</div>';
    return;
  }

  sesSearchEl.disabled = false;
  addSesBtn.disabled = false;

  const sesQuery = (sesSearchEl.value || '').trim().toLowerCase();
  const splitSessions = allSessions.filter(s => s.split_id === workoutState.splitId);
  const filteredSessions = splitSessions.filter(s => !sesQuery || s.name.toLowerCase().includes(sesQuery));

  if (filteredSessions.length === 0) {
    sesList.innerHTML = `
      <div class="empty-state">
        <p>Session tidak ditemukan.</p>
        <button type="button" class="btn btn-secondary btn-xs" style="margin-top:6px;" onclick="openAddSession('${workoutState.splitId}', '${esc(sesQuery)}')">+ Buat Session Custom</button>
      </div>
    `;
  } else {
    sesList.innerHTML = filteredSessions.map(ses => `
      <button type="button" class="select-row" onclick="startActiveWorkout('${workoutState.splitId}', '${ses.id}')">
        <span>${esc(ses.name)}</span>
        <span class="${ses.is_default ? 'badge-default' : 'badge-custom'}">${ses.is_default ? 'Default' : 'Custom'}</span>
      </button>
    `).join('');
  }
}

window.pickStartSplit = function (splitId) {
  workoutState.splitId = splitId;
  renderStartPanel();
};

function updateModeToggleUI() {
  document.querySelectorAll('#log-mode-toggle .mode-toggle-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.logMode === workoutState.logEntryType);
  });
}

document.querySelectorAll('#log-mode-toggle .mode-toggle-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    workoutState.logEntryType = btn.dataset.logMode;
    updateModeToggleUI();
  });
});

document.getElementById('log-date').addEventListener('change', (e) => {
  workoutState.date = e.target.value;
  const todayStr = new Date().toISOString().slice(0, 10);
  if (workoutState.date && workoutState.date < todayStr) {
    workoutState.logEntryType = 'manual';
    updateModeToggleUI();
  }
});

document.getElementById('history-backdate-btn').addEventListener('click', () => {
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  workoutState.mode = 'start';
  workoutState.logEntryType = 'manual';
  workoutState.isManualReport = true;
  workoutState.editWorkoutId = null;
  workoutState.date = yesterday;
  workoutState.splitId = null;
  workoutState.sessionId = null;
  workoutState.exercises = [];
  openWorkoutLog();
});

window.startActiveWorkout = function (splitId, sessionId) {
  workoutState.mode = 'active';
  workoutState.isManualReport = workoutState.logEntryType === 'manual';
  workoutState.editWorkoutId = null;
  workoutState.date = document.getElementById('log-date').value || new Date().toISOString().slice(0, 10);
  workoutState.splitId = splitId;
  workoutState.sessionId = sessionId;
  workoutState.startedAt = new Date().toISOString();
  workoutState.exercises = [];
  saveLocalDraft();
  renderLogMode();
};

document.getElementById('log-split-search').addEventListener('input', renderStartPanel);
document.getElementById('log-session-search').addEventListener('input', renderStartPanel);
document.getElementById('log-quick-add-split-btn').addEventListener('click', () => window.openCreateSplitModal());
document.getElementById('log-quick-add-session-btn').addEventListener('click', () => {
  if (workoutState.splitId) window.openAddSession(workoutState.splitId);
});

// Sub-view B: Active Workout
async function hydratePrevSets() {
  await Promise.all(workoutState.exercises.map(async (ex) => {
    if (ex.prevLoaded) return;
    try {
      const res = await apiGet(`/api/exercises/${ex.exercise_id}/last-performance`);
      ex.prevSets = res.sets || [];
      ex.prevLoaded = true;
    } catch (_) {
      ex.prevSets = [];
    }
  }));
}

function renderActiveWorkout() {
  const split = allSplits.find(s => s.id === workoutState.splitId);
  const session = allSessions.find(s => s.id === workoutState.sessionId);
  const titlePrefix = workoutState.editWorkoutId ? 'Edit: ' : '';
  document.getElementById('active-workout-title').textContent = `${titlePrefix}${session?.name || 'Sesi'} • ${split?.name || 'Split'}`;
  document.getElementById('active-workout-date').value = workoutState.date;
  document.getElementById('discard-active-btn').textContent = workoutState.editWorkoutId ? 'Batal Edit' : 'Batal';

  const container = document.getElementById('active-exercises-container');
  if (workoutState.exercises.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="border:1px dashed var(--border-light); background:var(--bg-card);">
        Belum ada gerakan. Tekan <strong>+ Tambah Gerakan</strong> di bawah untuk mulai mencatat set Anda.
      </div>
    `;
    return;
  }

  container.innerHTML = workoutState.exercises.map((ex, exIdx) => {
    const doneCount = ex.sets.filter(s => s.is_completed).length;
    return `
      <div class="live-ex-card">
        <div class="live-ex-header" onclick="toggleExerciseCollapse(${exIdx})">
          <div>
            <h4>${ex.collapsed ? '▶' : '▼'} ${esc(ex.name)}</h4>
            <span class="helper-text">${esc(ex.muscle_group || 'Lainnya')} • ${doneCount}/${ex.sets.length} set selesai</span>
          </div>
          <button type="button" class="btn btn-danger btn-xs" onclick="event.stopPropagation(); removeActiveExercise(${exIdx})">Hapus</button>
        </div>
        ${ex.collapsed ? '' : `
          <div class="live-ex-body">
            <table class="live-set-table">
              <thead>
                <tr>
                  <th>Set</th>
                  <th>Prev</th>
                  <th>kg</th>
                  <th>Reps</th>
                  <th style="text-align:right;">Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${ex.sets.map((s, sIdx) => {
                  const prev = ex.prevSets?.[sIdx];
                  const prevText = prev ? `${prev.weight}×${prev.reps}` : '—';
                  const lockedAttr = s.is_completed ? 'disabled' : '';
                  return `
                    <tr class="live-set-row ${s.is_completed ? 'done' : ''}">
                      <td><span class="set-num-pill">${sIdx + 1}</span></td>
                      <td><span class="prev-set-hint">${prevText}</span></td>
                      <td>
                        <input type="number" inputmode="decimal" step="2.5" min="0" class="live-num-input"
                          placeholder="${prev ? prev.weight : '0'}" value="${s.weight}" ${lockedAttr}
                          oninput="updateLiveSet(${exIdx}, ${sIdx}, 'weight', this.value)">
                      </td>
                      <td>
                        <input type="number" inputmode="numeric" min="1" class="live-num-input"
                          placeholder="${prev ? prev.reps : '0'}" value="${s.reps}" ${lockedAttr}
                          oninput="updateLiveSet(${exIdx}, ${sIdx}, 'reps', this.value)">
                      </td>
                      <td style="text-align:right;">
                        ${s.is_completed
                          ? `<button type="button" class="btn btn-secondary set-action-btn" onclick="editRecordedSet(${exIdx}, ${sIdx})">Edit</button>`
                          : `<button type="button" class="btn btn-primary set-action-btn" onclick="recordSet(${exIdx}, ${sIdx})">Catat</button>`
                        }
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
            <button type="button" class="btn btn-secondary btn-sm btn-block" onclick="addLiveSet(${exIdx})">+ Tambah Set</button>
          </div>
        `}
      </div>
    `;
  }).join('');
}

document.getElementById('active-workout-date').addEventListener('change', (e) => {
  workoutState.date = e.target.value;
  saveLocalDraft();
});

window.toggleExerciseCollapse = function (exIdx) {
  workoutState.exercises[exIdx].collapsed = !workoutState.exercises[exIdx].collapsed;
  renderActiveWorkout();
};

window.removeActiveExercise = function (exIdx) {
  workoutState.exercises.splice(exIdx, 1);
  saveLocalDraft();
  renderActiveWorkout();
};

window.addLiveSet = function (exIdx) {
  const sets = workoutState.exercises[exIdx].sets;
  const prev = sets[sets.length - 1] || { weight: '', reps: '' };
  sets.push({ weight: prev.weight, reps: prev.reps, is_completed: workoutState.isManualReport });
  saveLocalDraft();
  renderActiveWorkout();
};

window.removeLiveSet = function (exIdx, sIdx) {
  const sets = workoutState.exercises[exIdx].sets;
  if (sets.length <= 1) return;
  sets.splice(sIdx, 1);
  saveLocalDraft();
  renderActiveWorkout();
};

window.updateLiveSet = function (exIdx, sIdx, field, val) {
  workoutState.exercises[exIdx].sets[sIdx][field] = val;
  saveLocalDraft();
};

window.recordSet = function (exIdx, sIdx) {
  const set = workoutState.exercises[exIdx].sets[sIdx];
  const prev = workoutState.exercises[exIdx].prevSets?.[sIdx];

  if (set.weight === '' && prev) set.weight = String(prev.weight);
  if (set.reps === '' && prev) set.reps = String(prev.reps);

  const w = parseFloat(set.weight);
  const r = parseInt(set.reps, 10);
  if (Number.isNaN(w) || w < 0 || Number.isNaN(r) || r < 1) {
    return toast('Isi beban (>= 0) dan reps (>= 1) sebelum mencatat set', 'error');
  }

  set.is_completed = true;
  saveLocalDraft();
  renderActiveWorkout();
};

window.editRecordedSet = function (exIdx, sIdx) {
  workoutState.exercises[exIdx].sets[sIdx].is_completed = false;
  saveLocalDraft();
  renderActiveWorkout();
};

document.getElementById('discard-active-btn').addEventListener('click', async () => {
  const msg = workoutState.editWorkoutId
    ? 'Batalkan pengeditan latihan ini?'
    : 'Batalkan latihan yang sedang berlangsung? Data set yang belum disimpan akan dihapus.';
  if (!confirm(msg)) return;

  if (!workoutState.editWorkoutId && !workoutState.isManualReport) {
    clearLocalDraft();
    await apiDelete('/api/workouts/active').catch(() => {});
  }
  workoutState.editWorkoutId = null;
  workoutState.isManualReport = false;
  workoutState.mode = 'start';
  workoutState.exercises = [];
  renderLogMode();
  loadDashboard();
});

// Add-As-You-Go Exercise Picker
document.getElementById('open-exercise-picker-btn').addEventListener('click', () => {
  pickerSelectedIds = new Set();
  pickerMuscleFilter = 'Semua';
  document.getElementById('picker-exercise-search').value = '';
  renderMuscleFilterPills('picker-muscle-filters', pickerMuscleFilter, (m) => {
    pickerMuscleFilter = m;
    renderExercisePickerList();
  });
  renderExercisePickerList();
  openModal('exercise-picker-modal');
});

function renderExercisePickerList() {
  const queryText = (document.getElementById('picker-exercise-search').value || '').trim().toLowerCase();
  const list = document.getElementById('picker-exercise-list');
  document.getElementById('picker-selected-count').textContent = pickerSelectedIds.size;

  const filtered = allExercises.filter(ex => {
    const matchText = !queryText || ex.name.toLowerCase().includes(queryText);
    const matchMuscle = pickerMuscleFilter === 'Semua' || (ex.muscle_group || 'Lainnya') === pickerMuscleFilter;
    return matchText && matchMuscle;
  });

  if (filtered.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <p>Gerakan tidak ditemukan.</p>
        <button type="button" class="btn btn-secondary btn-xs" style="margin-top:6px;" onclick="openAddExerciseModal('${esc(queryText)}')">+ Buat "${esc(queryText || 'Gerakan')}"</button>
      </div>
    `;
    return;
  }

  list.innerHTML = filtered.map(ex => {
    const selected = pickerSelectedIds.has(ex.id);
    return `
      <button type="button" class="select-row ${selected ? 'selected' : ''}" onclick="togglePickerExercise('${ex.id}')">
        <span>${selected ? '✓ ' : ''}${esc(ex.name)}</span>
        <span class="helper-text">${esc(ex.muscle_group || 'Lainnya')}</span>
      </button>
    `;
  }).join('');
}

window.togglePickerExercise = function (id) {
  if (pickerSelectedIds.has(id)) pickerSelectedIds.delete(id);
  else pickerSelectedIds.add(id);
  renderExercisePickerList();
};

document.getElementById('picker-exercise-search').addEventListener('input', renderExercisePickerList);
document.getElementById('picker-new-exercise-btn').addEventListener('click', () => window.openAddExerciseModal());

document.getElementById('confirm-add-exercises-btn').addEventListener('click', async () => {
  if (pickerSelectedIds.size === 0) return toast('Pilih minimal satu gerakan', 'error');

  for (const id of pickerSelectedIds) {
    const ex = allExercises.find(e => e.id === id);
    if (!ex) continue;
    workoutState.exercises.push({
      exercise_id: ex.id,
      name: ex.name,
      muscle_group: ex.muscle_group || 'Lainnya',
      collapsed: false,
      prevSets: [],
      sets: [{ weight: '', reps: '', is_completed: workoutState.isManualReport }]
    });
  }

  closeModal('exercise-picker-modal');
  await hydratePrevSets();
  // Pre-fill first set from Prev if available
  workoutState.exercises.forEach(ex => {
    if (ex.sets.length === 1 && ex.sets[0].weight === '' && ex.prevSets?.[0]) {
      ex.sets[0].weight = String(ex.prevSets[0].weight);
      ex.sets[0].reps = String(ex.prevSets[0].reps);
    }
  });
  saveLocalDraft();
  renderActiveWorkout();
});

// Finish -> Summary
document.getElementById('finish-workout-btn').addEventListener('click', async () => {
  const completedExercises = workoutState.exercises
    .map(ex => ({ ...ex, completedSets: ex.sets.filter(s => s.is_completed) }))
    .filter(ex => ex.completedSets.length > 0);

  if (completedExercises.length === 0) {
    return toast('Tekan "Catat" pada minimal satu set sebelum menyelesaikan latihan', 'error');
  }

  workoutState.mode = 'summary';
  renderLogMode();
});

document.getElementById('back-to-active-btn').addEventListener('click', () => {
  workoutState.mode = 'active';
  renderLogMode();
});

async function renderWorkoutSummary() {
  const split = allSplits.find(s => s.id === workoutState.splitId);
  const session = allSessions.find(s => s.id === workoutState.sessionId);

  const completedExercises = workoutState.exercises
    .map(ex => ({ ...ex, completedSets: ex.sets.filter(s => s.is_completed) }))
    .filter(ex => ex.completedSets.length > 0);

  let totalSets = 0;
  let totalVolume = 0;
  for (const ex of completedExercises) {
    for (const s of ex.completedSets) {
      totalSets++;
      totalVolume += Number(s.weight) * Number(s.reps);
    }
  }

  let prs = [];
  try { prs = await apiGet('/api/prs'); } catch (_) {}
  const prMap = new Map(prs.map(p => [p.id, Number(p.pr)]));
  const newPrs = [];
  if (!workoutState.editWorkoutId) {
    for (const ex of completedExercises) {
      const maxW = ex.completedSets.reduce((m, s) => Math.max(m, Number(s.weight)), 0);
      const prevPr = prMap.get(ex.exercise_id) || 0;
      if (maxW > 0 && maxW > prevPr) {
        newPrs.push({ name: ex.name, weight: maxW, prevPr });
      }
    }
  }

  document.getElementById('summary-heading').textContent = workoutState.editWorkoutId ? 'Ringkasan Perubahan Latihan' : 'Latihan Selesai!';
  document.getElementById('log-review-summary').innerHTML = `
    <div class="review-meta-grid">
      <div><span class="helper-text">Tanggal</span><div><strong>${formatDate(workoutState.date)}</strong></div></div>
      <div><span class="helper-text">Split &amp; Session</span><div><strong>${esc(split?.name || '-')} → ${esc(session?.name || '-')}</strong></div></div>
      <div><span class="helper-text">Total Set / Volume</span><div><strong>${totalSets} set • ${totalVolume.toLocaleString('id-ID')} kg</strong></div></div>
    </div>

    ${newPrs.length > 0 ? `
      <div class="pr-celebration-box">
        <h4>🏆 Personal Record (PR) Baru!</h4>
        ${newPrs.map(p => `<div style="font-size:13px;">• <strong>${esc(p.name)}</strong>: ${p.weight} kg ${p.prevPr > 0 ? `(sebelumnya ${p.prevPr} kg)` : ''}</div>`).join('')}
      </div>
    ` : ''}

    ${completedExercises.map(ex => `
      <div class="review-ex-card">
        <h5>${esc(ex.name)} (${ex.completedSets.length} set)</h5>
        <table class="data-table">
          <thead><tr><th>Set</th><th>Beban (kg)</th><th>Reps</th></tr></thead>
          <tbody>
            ${ex.completedSets.map((s, idx) => `<tr><td>${idx + 1}</td><td>${s.weight} kg</td><td>${s.reps}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    `).join('')}
  `;
}

document.getElementById('save-workout-btn').addEventListener('click', async () => {
  const completedExercises = workoutState.exercises
    .map(ex => ({
      exercise_id: ex.exercise_id,
      sets: ex.sets
        .filter(s => s.is_completed)
        .map((s, idx) => ({
          set_number: idx + 1,
          weight: parseFloat(s.weight),
          reps: parseInt(s.reps, 10),
          is_completed: true
        }))
    }))
    .filter(ex => ex.sets.length > 0);

  const payload = {
    date: workoutState.date,
    split_id: workoutState.splitId,
    session_id: workoutState.sessionId,
    started_at: workoutState.startedAt,
    is_manual_report: workoutState.isManualReport,
    exercises: completedExercises
  };

  try {
    if (workoutState.editWorkoutId) {
      await apiPut(`/api/workouts/${workoutState.editWorkoutId}`, payload);
      toast('Catatan latihan berhasil diperbarui!');
    } else {
      await apiPost('/api/workouts', payload);
      toast('Latihan berhasil disimpan!');
      if (!workoutState.isManualReport) clearLocalDraft();
    }

    workoutState.editWorkoutId = null;
    workoutState.isManualReport = false;
    workoutState.logEntryType = 'live';
    workoutState.mode = 'start';
    workoutState.splitId = null;
    workoutState.sessionId = null;
    workoutState.exercises = [];

    window.location.hash = 'history';
    navigateTo('history');
    loadDashboard();
  } catch (err) {
    toast(err.message, 'error');
  }
});

// ===================== WORKOUT HISTORY =====================
async function loadHistory() {
  try {
    const workouts = await apiGet('/api/workouts');
    const container = document.getElementById('history-list');
    if (workouts.length === 0) {
      container.innerHTML = '<div class="empty-state">Belum ada riwayat latihan tercatat.</div>';
      return;
    }
    container.innerHTML = workouts.map(w => `
      <div class="history-card" onclick="viewWorkoutDetail('${w.id}')">
        <div class="history-date">${formatDate(w.date)}</div>
        <div class="history-session">${esc(w.session_name)}</div>
        <div class="history-split">${esc(w.split_name)}</div>
      </div>
    `).join('');
  } catch (err) { console.error('Kesalahan memuat riwayat:', err); }
}

window.viewWorkoutDetail = async function (id) {
  try {
    const w = await apiGet(`/api/workouts/${id}`);
    document.getElementById('modal-workout-title').textContent = `${w.split_name} → ${w.session_name} (${formatDate(w.date)})`;
    const content = document.getElementById('modal-workout-content');
    content.innerHTML = w.exercises.map(ex => `
      <div style="margin-bottom:1.25rem;">
        <h4 style="margin-bottom:0.5rem; color:var(--accent-secondary);">${esc(ex.exercise_name)}</h4>
        <table class="data-table">
          <thead><tr><th>Set</th><th>Beban (kg)</th><th>Reps</th></tr></thead>
          <tbody>
            ${ex.sets.map(s => `<tr><td>${s.set_number}</td><td>${s.weight}</td><td>${s.reps}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    `).join('');

    document.getElementById('modal-edit-workout-btn').onclick = async () => {
      closeModal('workout-detail-modal');
      Object.assign(workoutState, {
        mode: 'active',
        editWorkoutId: w.id,
        date: (w.date || '').substring(0, 10),
        splitId: w.split_id,
        sessionId: w.session_id,
        startedAt: w.started_at || new Date().toISOString(),
        exercises: w.exercises.map(ex => ({
          exercise_id: ex.exercise_id,
          name: ex.exercise_name,
          muscle_group: 'Lainnya',
          collapsed: false,
          prevSets: [],
          sets: ex.sets.map(s => ({ weight: String(s.weight), reps: String(s.reps), is_completed: true }))
        }))
      });
      openWorkoutLog();
    };

    document.getElementById('modal-delete-workout-btn').onclick = async () => {
      if (!confirm('Hapus latihan ini? Tindakan ini akan memperbarui grafik dan PR.')) return;
      try {
        await apiDelete(`/api/workouts/${id}`);
        toast('Latihan berhasil dihapus');
        closeModal('workout-detail-modal');
        loadHistory();
        loadDashboard();
      } catch (err) { toast(err.message, 'error'); }
    };

    openModal('workout-detail-modal');
  } catch (err) { toast('Gagal memuat detail latihan', 'error'); }
};

// ===================== PROGRESS & PR =====================
async function loadProgressExerciseList() {
  try {
    const exercises = await apiGet('/api/exercises');
    const sel = document.getElementById('progress-exercise-select');
    sel.innerHTML = '<option value="">-- Pilih Latihan untuk Dipantau --</option>';
    exercises.forEach(ex => {
      sel.innerHTML += `<option value="${ex.id}">${esc(ex.name)} (${ex.is_default ? 'Default' : 'Custom'})</option>`;
    });
  } catch (err) { console.error('Kesalahan memuat data perkembangan:', err); }
}

document.getElementById('progress-exercise-select').addEventListener('change', async (e) => {
  const exId = e.target.value;
  if (!exId) {
    document.getElementById('progress-empty').style.display = 'block';
    document.getElementById('progress-content').style.display = 'none';
    return;
  }

  try {
    const data = await apiGet(`/api/exercises/${exId}/progress`);
    document.getElementById('progress-empty').style.display = 'none';
    document.getElementById('progress-content').style.display = 'block';
    document.getElementById('progress-pr-val').textContent = data.pr + ' kg';

    const tbody = document.querySelector('#progress-table tbody');
    tbody.innerHTML = data.history.map(h => `
      <tr>
        <td>${formatDate(h.date)}</td>
        <td>${h.weight}</td>
        <td>${h.reps}</td>
      </tr>
    `).join('');

    renderProgressChart(data.chartHistory || []);
  } catch (err) { toast('Gagal memuat perkembangan', 'error'); }
});

function renderProgressChart(chartHistory) {
  if (exerciseChart) exerciseChart.destroy();

  const labels = chartHistory.map(item => item.date.substring(0, 10));
  const values = chartHistory.map(item => Number(item.maxWeight));

  const ctx = document.getElementById('exerciseChart').getContext('2d');
  exerciseChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Beban Maksimum Harian (kg)',
        data: values,
        borderColor: '#ccff00',
        backgroundColor: 'rgba(204, 255, 0, 0.08)',
        fill: true,
        tension: 0.3,
        pointBackgroundColor: '#ccff00',
        pointBorderWidth: 2,
        pointRadius: 5
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#94a3b8', font: { family: 'Inter', size: 11, weight: '600' }, boxWidth: 12, boxHeight: 2 } }
      },
      scales: {
        x: {
          ticks: { color: '#64748b', font: { family: 'Inter', size: 10 } },
          grid: { color: '#1b202c' },
          border: { color: '#262c3a' }
        },
        y: {
          ticks: { color: '#64748b', font: { family: 'Inter', size: 10 } },
          grid: { color: '#1b202c' },
          border: { color: '#262c3a' },
          beginAtZero: false
        }
      }
    }
  });
}

// ===================== SETTINGS (CHANGE PASSWORD) =====================
document.getElementById('change-password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const currentPassword = document.getElementById('current-password').value;
  const newPassword = document.getElementById('new-password').value;
  if (newPassword.length < 6) return toast('Kata sandi baru minimal 6 karakter', 'error');
  try {
    await apiPut('/api/users/password', { currentPassword, newPassword });
    toast('Kata sandi berhasil diperbarui');
    document.getElementById('current-password').value = '';
    document.getElementById('new-password').value = '';
  } catch (err) { toast(err.message, 'error'); }
});

// ===================== MODAL HELPERS =====================
function openModal(id) {
  document.getElementById(id).style.display = 'flex';
}

window.closeModal = function (id) {
  document.getElementById(id).style.display = 'none';
};

document.querySelectorAll('.modal-backdrop').forEach(modal => {
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.style.display = 'none';
  });
});

// ===================== UTILITY =====================
function esc(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' });
}

// ===================== BOOT =====================
(async () => {
  if (token) {
    try {
      currentUser = await apiGet('/api/users/me');
      showApp();
    } catch {
      logout();
    }
  }
})();
