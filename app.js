/**
 * Imposter – Partyspiel | Client-Side Game Engine & PWA Controller
 * Läuft komplett lokal & offline über localStorage + Service Worker.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'imposter_state_v1';
  const CUSTOM_CAT_ID = 'custom';
  const MAX_HISTORY = 120;
  const MIN_PLAYERS = 3;
  const MAX_PLAYERS = 20;

  const BASE_CATEGORIES = Array.isArray(window.IMPOSTER_CATEGORIES)
    ? window.IMPOSTER_CATEGORIES
    : [];

  const DEFAULT_STATE = {
    players: ['Alex', 'Lena', 'Max', 'Maya'],
    settings: {
      imposterCount: 1,
      randomImposters: false,
      showCategoryToImposter: true,
      showHintToImposter: true,
      timerSeconds: 180,
      muted: false
    },
    selectedCategories: BASE_CATEGORIES
      .filter((c) => c.group === 'normal')
      .map((c) => c.id),
    customWords: [],
    usedWords: [],
    scores: {
      crew: 0,
      imposter: 0
    },
    theme: 'light'
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);

      const players = Array.isArray(parsed.players)
        ? parsed.players.filter((p) => typeof p === 'string').slice(0, MAX_PLAYERS)
        : DEFAULT_STATE.players.slice();
      while (players.length < MIN_PLAYERS) {
        players.push(`Spieler ${players.length + 1}`);
      }

      const validCatIds = new Set(BASE_CATEGORIES.map((c) => c.id));
      validCatIds.add(CUSTOM_CAT_ID);
      const selectedCategories = Array.isArray(parsed.selectedCategories)
        ? parsed.selectedCategories.filter((id) => validCatIds.has(id))
        : DEFAULT_STATE.selectedCategories.slice();

      const customWords = Array.isArray(parsed.customWords)
        ? parsed.customWords
            .filter((w) => w && typeof w.word === 'string' && w.word.trim())
            .map((w) => ({
              word: w.word.trim().slice(0, 40),
              hint: typeof w.hint === 'string' ? w.hint.trim().slice(0, 24) : ''
            }))
        : [];

      const merged = {
        players,
        settings: {
          ...DEFAULT_STATE.settings,
          ...(parsed.settings || {})
        },
        selectedCategories,
        customWords,
        usedWords: Array.isArray(parsed.usedWords) ? parsed.usedWords.slice(-MAX_HISTORY) : [],
        scores: {
          crew: Number(parsed.scores?.crew) || 0,
          imposter: Number(parsed.scores?.imposter) || 0
        },
        theme: parsed.theme === 'dark' ? 'dark' : 'light'
      };
      return merged;
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  let state = loadState();
  let round = null;
  let timerInterval = null;
  let deferredInstallPrompt = null;
  let audioCtx = null;

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  function getMaxImposters(playerCount) {
    return Math.max(1, Math.min(Math.floor((playerCount - 1) / 2), 6));
  }

  function clampImposterCount() {
    const max = getMaxImposters(state.players.length);
    if (state.settings.imposterCount > max) state.settings.imposterCount = max;
    if (state.settings.imposterCount < 1) state.settings.imposterCount = 1;
  }

  function getAllCategories() {
    const list = BASE_CATEGORIES.slice();
    if (state.customWords.length > 0) {
      list.push({
        id: CUSTOM_CAT_ID,
        name: 'Eigene Wörter',
        emoji: '✨',
        description: 'Deine persönlichen Insider',
        group: 'custom',
        isSpicy: false,
        words: state.customWords
      });
    }
    return list;
  }

  // ==================== DOM REFERENCES ====================
  const el = {
    metaThemeColor: document.getElementById('metaThemeColor'),
    totalWordsLabel: document.getElementById('totalWordsLabel'),

    views: {
      setup: document.getElementById('viewSetup'),
      reveal: document.getElementById('viewReveal'),
      discussion: document.getElementById('viewDiscussion'),
      vote: document.getElementById('viewVote'),
      summary: document.getElementById('viewSummary')
    },

    // Header actions
    btnOpenInstall: document.getElementById('btnOpenInstall'),
    btnOpenRules: document.getElementById('btnOpenRules'),
    btnToggleTheme: document.getElementById('btnToggleTheme'),
    iconMoon: document.getElementById('iconMoon'),
    iconSun: document.getElementById('iconSun'),

    // Setup
    playerCountBadge: document.getElementById('playerCountBadge'),
    playerList: document.getElementById('playerList'),
    btnAddPlayer: document.getElementById('btnAddPlayer'),

    imposterLimitHint: document.getElementById('imposterLimitHint'),
    btnImposterMinus: document.getElementById('btnImposterMinus'),
    btnImposterPlus: document.getElementById('btnImposterPlus'),
    imposterCountValue: document.getElementById('imposterCountValue'),
    toggleRandomImposters: document.getElementById('toggleRandomImposters'),
    toggleImposterCategory: document.getElementById('toggleImposterCategory'),
    toggleImposterHint: document.getElementById('toggleImposterHint'),
    timerPills: document.getElementById('timerPills'),

    selectedCatBadge: document.getElementById('selectedCatBadge'),
    btnSelectNormal: document.getElementById('btnSelectNormal'),
    btnSelectAll: document.getElementById('btnSelectAll'),
    btnSelectSpicy: document.getElementById('btnSelectSpicy'),
    normalCategoryGrid: document.getElementById('normalCategoryGrid'),
    spicyCategoryGrid: document.getElementById('spicyCategoryGrid'),
    customCategorySection: document.getElementById('customCategorySection'),
    customCategoryGrid: document.getElementById('customCategoryGrid'),
    btnOpenCustomWords: document.getElementById('btnOpenCustomWords'),
    customWordsCount: document.getElementById('customWordsCount'),
    startHint: document.getElementById('startHint'),
    btnStartGame: document.getElementById('btnStartGame'),

    // Reveal
    btnQuitFromReveal: document.getElementById('btnQuitFromReveal'),
    revealProgressBadge: document.getElementById('revealProgressBadge'),
    revealPlayerName: document.getElementById('revealPlayerName'),
    revealCard: document.getElementById('revealCard'),
    revealCardBack: document.getElementById('revealCardBack'),
    revealRoleLabel: document.getElementById('revealRoleLabel'),
    revealWordText: document.getElementById('revealWordText'),
    revealCategoryPill: document.getElementById('revealCategoryPill'),
    revealHintBox: document.getElementById('revealHintBox'),
    revealRoleNote: document.getElementById('revealRoleNote'),
    revealInstruction: document.getElementById('revealInstruction'),
    btnNextPlayer: document.getElementById('btnNextPlayer'),

    // Discussion
    btnQuitFromDiscussion: document.getElementById('btnQuitFromDiscussion'),
    btnToggleMute: document.getElementById('btnToggleMute'),
    iconSoundOn: document.getElementById('iconSoundOn'),
    iconSoundOff: document.getElementById('iconSoundOff'),
    starterPlayerName: document.getElementById('starterPlayerName'),
    btnRerollStarter: document.getElementById('btnRerollStarter'),
    discussionCategoryBadge: document.getElementById('discussionCategoryBadge'),
    discussionImposterBadge: document.getElementById('discussionImposterBadge'),
    timerCard: document.getElementById('timerCard'),
    timerDisplay: document.getElementById('timerDisplay'),
    timerBarFill: document.getElementById('timerBarFill'),
    btnTimerToggle: document.getElementById('btnTimerToggle'),
    btnTimerPlus30: document.getElementById('btnTimerPlus30'),
    btnGoToVote: document.getElementById('btnGoToVote'),
    btnRevealDirectly: document.getElementById('btnRevealDirectly'),

    // Vote
    btnBackToDiscussion: document.getElementById('btnBackToDiscussion'),
    voteFeedback: document.getElementById('voteFeedback'),
    voteGrid: document.getElementById('voteGrid'),
    btnConfirmVote: document.getElementById('btnConfirmVote'),
    btnRevealFromVote: document.getElementById('btnRevealFromVote'),

    // Summary
    summaryWord: document.getElementById('summaryWord'),
    summaryCategoryBadge: document.getElementById('summaryCategoryBadge'),
    summaryHintBadge: document.getElementById('summaryHintBadge'),
    summaryImposterTitle: document.getElementById('summaryImposterTitle'),
    summaryImposterChips: document.getElementById('summaryImposterChips'),
    scoreCrewValue: document.getElementById('scoreCrewValue'),
    scoreImposterValue: document.getElementById('scoreImposterValue'),
    btnResetScores: document.getElementById('btnResetScores'),
    btnCrewWon: document.getElementById('btnCrewWon'),
    btnImposterWon: document.getElementById('btnImposterWon'),
    btnNextRound: document.getElementById('btnNextRound'),
    btnBackToSetup: document.getElementById('btnBackToSetup'),

    // Modals
    modalRules: document.getElementById('modalRules'),
    modalCustomWords: document.getElementById('modalCustomWords'),
    customWordForm: document.getElementById('customWordForm'),
    customWordInput: document.getElementById('customWordInput'),
    customHintInput: document.getElementById('customHintInput'),
    customWordList: document.getElementById('customWordList'),
    modalInstall: document.getElementById('modalInstall'),
    btnNativeInstall: document.getElementById('btnNativeInstall'),
    iosInstallSteps: document.getElementById('iosInstallSteps')
  };

  // ==================== AUDIO & HAPTICS ====================
  function ensureAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, duration, type = 'sine', volume = 0.08, delay = 0) {
    if (state.settings.muted) return;
    ensureAudio();
    if (!audioCtx) return;

    const now = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playFlipChime() {
    playTone(520, 0.09, 'triangle', 0.045);
  }

  function playTimerEndChime() {
    playTone(660, 0.22, 'sine', 0.1, 0);
    playTone(880, 0.26, 'sine', 0.1, 0.2);
    playTone(660, 0.35, 'sine', 0.1, 0.44);
  }

  function vibrate(ms) {
    if (navigator.vibrate) {
      try { navigator.vibrate(ms); } catch {}
    }
  }

  // ==================== VIEW & THEME MANAGEMENT ====================
  function showView(name) {
    Object.entries(el.views).forEach(([key, node]) => {
      node.classList.toggle('is-active', key === name);
    });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function applyTheme() {
    const isDark = state.theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    el.iconMoon.hidden = isDark;
    el.iconSun.hidden = !isDark;
    el.metaThemeColor.setAttribute('content', isDark ? '#111215' : '#2563EB');
  }

  function applyMuteIcon() {
    const muted = Boolean(state.settings.muted);
    el.iconSoundOn.hidden = muted;
    el.iconSoundOff.hidden = !muted;
  }

  function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.add('is-open');
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.remove('is-open');
  }

  // ==================== RENDER SETUP ====================
  function renderTotalWords() {
    const totalWords = BASE_CATEGORIES.reduce((sum, c) => sum + c.words.length, 0) + state.customWords.length;
    const totalCats = BASE_CATEGORIES.length + (state.customWords.length > 0 ? 1 : 0);
    el.totalWordsLabel.textContent = `${totalWords} Wörter · ${totalCats} Kategorien`;
    el.customWordsCount.textContent = String(state.customWords.length);
  }

  function renderPlayers() {
    el.playerList.innerHTML = '';
    el.playerCountBadge.textContent = `${state.players.length} Spieler`;

    state.players.forEach((name, idx) => {
      const row = document.createElement('div');
      row.className = 'player-row';

      const indexBadge = document.createElement('span');
      indexBadge.className = 'player-index';
      indexBadge.textContent = String(idx + 1);

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'player-input';
      input.value = name;
      input.maxLength = 22;
      input.placeholder = `Spieler ${idx + 1}`;
      input.setAttribute('aria-label', `Name von Spieler ${idx + 1}`);
      input.addEventListener('input', () => {
        state.players[idx] = input.value;
        saveState();
      });
      input.addEventListener('blur', () => {
        const trimmed = input.value.trim();
        state.players[idx] = trimmed || `Spieler ${idx + 1}`;
        input.value = state.players[idx];
        saveState();
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'player-remove';
      removeBtn.disabled = state.players.length <= MIN_PLAYERS;
      removeBtn.setAttribute('aria-label', `${name} entfernen`);
      removeBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`;
      removeBtn.addEventListener('click', () => {
        if (state.players.length <= MIN_PLAYERS) return;
        state.players.splice(idx, 1);
        clampImposterCount();
        saveState();
        renderPlayers();
        renderSettings();
      });

      row.append(indexBadge, input, removeBtn);
      el.playerList.appendChild(row);
    });

    el.btnAddPlayer.disabled = state.players.length >= MAX_PLAYERS;
  }

  function renderSettings() {
    clampImposterCount();
    const max = getMaxImposters(state.players.length);
    el.imposterCountValue.textContent = String(state.settings.imposterCount);
    el.btnImposterMinus.disabled = state.settings.imposterCount <= 1;
    el.btnImposterPlus.disabled = state.settings.imposterCount >= max;
    el.imposterLimitHint.textContent = state.settings.randomImposters
      ? `Zufällig zwischen 0 und ${state.settings.imposterCount}`
      : `Max. ${max} bei ${state.players.length} Spielern`;

    el.toggleRandomImposters.checked = Boolean(state.settings.randomImposters);
    el.toggleImposterCategory.checked = Boolean(state.settings.showCategoryToImposter);
    el.toggleImposterHint.checked = Boolean(state.settings.showHintToImposter);

    el.timerPills.querySelectorAll('[data-timer]').forEach((btn) => {
      const val = Number(btn.dataset.timer);
      btn.classList.toggle('is-active', val === state.settings.timerSeconds);
    });
  }

  function createCategoryCard(cat) {
    const isSelected = state.selectedCategories.includes(cat.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'category-card';
    if (cat.isSpicy) btn.classList.add('category-card--spicy');
    if (isSelected) btn.classList.add('is-selected');
    btn.dataset.categoryId = cat.id;
    btn.setAttribute('aria-pressed', String(isSelected));

    const top = document.createElement('div');
    top.className = 'category-card-top';

    const emoji = document.createElement('span');
    emoji.className = 'category-emoji';
    emoji.textContent = cat.emoji;

    const check = document.createElement('span');
    check.className = 'category-check';
    check.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;

    top.append(emoji, check);

    const name = document.createElement('span');
    name.className = 'category-name';
    name.textContent = cat.name;

    const meta = document.createElement('div');
    meta.className = 'category-meta';

    const count = document.createElement('span');
    count.textContent = `${cat.words.length} Begriffe`;
    meta.appendChild(count);

    if (cat.isSpicy) {
      const badge = document.createElement('span');
      badge.className = 'badge badge--spicy';
      badge.style.padding = '2px 6px';
      badge.style.fontSize = '0.66rem';
      badge.textContent = '18+';
      meta.appendChild(badge);
    }

    btn.append(top, name, meta);
    btn.addEventListener('click', () => {
      const i = state.selectedCategories.indexOf(cat.id);
      if (i >= 0) {
        state.selectedCategories.splice(i, 1);
      } else {
        state.selectedCategories.push(cat.id);
      }
      saveState();
      renderCategories();
    });

    return btn;
  }

  function renderCategories() {
    el.normalCategoryGrid.innerHTML = '';
    el.spicyCategoryGrid.innerHTML = '';
    el.customCategoryGrid.innerHTML = '';

    const normalCats = BASE_CATEGORIES.filter((c) => c.group === 'normal');
    const spicyCats = BASE_CATEGORIES.filter((c) => c.group === 'spicy');

    normalCats.forEach((c) => el.normalCategoryGrid.appendChild(createCategoryCard(c)));
    spicyCats.forEach((c) => el.spicyCategoryGrid.appendChild(createCategoryCard(c)));

    if (state.customWords.length > 0) {
      el.customCategorySection.hidden = false;
      el.customCategoryGrid.appendChild(
        createCategoryCard({
          id: CUSTOM_CAT_ID,
          name: 'Eigene Wörter',
          emoji: '✨',
          group: 'custom',
          isSpicy: false,
          words: state.customWords
        })
      );
    } else {
      el.customCategorySection.hidden = true;
      state.selectedCategories = state.selectedCategories.filter((id) => id !== CUSTOM_CAT_ID);
    }

    const activeCats = getAllCategories().filter((c) => state.selectedCategories.includes(c.id));
    const poolSize = activeCats.reduce((sum, c) => sum + c.words.length, 0);

    el.selectedCatBadge.textContent = `${activeCats.length} gewählt`;

    // Quick filter active states
    const normalIds = normalCats.map((c) => c.id);
    const spicyIds = spicyCats.map((c) => c.id);
    const selectedSet = new Set(state.selectedCategories);

    const isOnlyNormal =
      normalIds.every((id) => selectedSet.has(id)) &&
      spicyIds.every((id) => !selectedSet.has(id));
    const isAllBase =
      normalIds.every((id) => selectedSet.has(id)) &&
      spicyIds.every((id) => selectedSet.has(id));
    const isOnlySpicy =
      spicyIds.every((id) => selectedSet.has(id)) &&
      normalIds.every((id) => !selectedSet.has(id));

    el.btnSelectNormal.classList.toggle('is-active', isOnlyNormal);
    el.btnSelectAll.classList.toggle('is-active', isAllBase);
    el.btnSelectSpicy.classList.toggle('is-active', isOnlySpicy);

    if (poolSize === 0) {
      el.startHint.textContent = 'Wähle mindestens eine Kategorie aus';
      el.startHint.classList.add('is-error');
      el.btnStartGame.disabled = true;
    } else {
      el.startHint.textContent = `${poolSize} Wörter im Pool · ${state.players.length} Spieler`;
      el.startHint.classList.remove('is-error');
      el.btnStartGame.disabled = false;
    }

    renderTotalWords();
  }

  function renderCustomWordsModal() {
    el.customWordList.innerHTML = '';
    if (state.customWords.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'setting-desc text-center';
      empty.style.padding = '12px 0';
      empty.textContent = 'Noch keine eigenen Wörter angelegt.';
      el.customWordList.appendChild(empty);
      return;
    }

    state.customWords.forEach((entry, idx) => {
      const item = document.createElement('div');
      item.className = 'custom-word-item';

      const text = document.createElement('div');
      text.className = 'custom-word-text';
      const strong = document.createElement('strong');
      strong.textContent = entry.word;
      const span = document.createElement('span');
      span.textContent = entry.hint ? `Tipp: ${entry.hint}` : 'Kein Tipp';
      text.append(strong, span);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'player-remove';
      delBtn.style.height = '38px';
      delBtn.setAttribute('aria-label', `${entry.word} löschen`);
      delBtn.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`;
      delBtn.addEventListener('click', () => {
        state.customWords.splice(idx, 1);
        if (state.customWords.length === 0) {
          state.selectedCategories = state.selectedCategories.filter((id) => id !== CUSTOM_CAT_ID);
        }
        saveState();
        renderCustomWordsModal();
        renderCategories();
      });

      item.append(text, delBtn);
      el.customWordList.appendChild(item);
    });
  }

  // ==================== GAME LOGIC ====================
  function pickRandomWord() {
    const activeCats = getAllCategories().filter((c) => state.selectedCategories.includes(c.id));
    const pool = [];
    for (const cat of activeCats) {
      for (const entry of cat.words) {
        pool.push({
          word: entry.word,
          hint: entry.hint || '',
          categoryId: cat.id,
          categoryName: cat.name,
          categoryEmoji: cat.emoji,
          isSpicy: Boolean(cat.isSpicy)
        });
      }
    }
    if (pool.length === 0) return null;

    const usedSet = new Set(state.usedWords.map((w) => w.toLowerCase()));
    let available = pool.filter((item) => !usedSet.has(item.word.toLowerCase()));
    if (available.length === 0) {
      state.usedWords = [];
      available = pool;
    }

    const picked = available[Math.floor(Math.random() * available.length)];
    state.usedWords.push(picked.word);
    if (state.usedWords.length > MAX_HISTORY) {
      state.usedWords = state.usedWords.slice(-MAX_HISTORY);
    }
    saveState();
    return picked;
  }

  function pickImposterIndices(playerCount) {
    clampImposterCount();
    const targetCount = state.settings.randomImposters
      ? Math.floor(Math.random() * (state.settings.imposterCount + 1))
      : state.settings.imposterCount;

    const indices = Array.from({ length: playerCount }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    return indices.slice(0, targetCount).sort((a, b) => a - b);
  }

  function startNewRound() {
    // Normalize blank player names before starting
    state.players = state.players.map((p, i) => (p.trim() ? p.trim() : `Spieler ${i + 1}`));
    saveState();

    const picked = pickRandomWord();
    if (!picked) return;

    stopTimer();
    const imposterIndices = pickImposterIndices(state.players.length);
    const starterIndex = Math.floor(Math.random() * state.players.length);

    round = {
      players: state.players.slice(),
      word: picked.word,
      hint: picked.hint,
      categoryName: picked.categoryName,
      categoryEmoji: picked.categoryEmoji,
      isSpicy: picked.isSpicy,
      imposterIndices,
      starterIndex,
      currentRevealIndex: 0,
      hasRevealedCurrent: false,
      timerTotal: state.settings.timerSeconds,
      timerRemaining: state.settings.timerSeconds,
      timerRunning: false,
      timerFinished: false,
      selectedVoteIndex: null,
      eliminatedIndices: [],
      scoreAwarded: false
    };

    renderRevealStep();
    showView('reveal');
  }

  // ==================== REVEAL SCREEN ====================
  function renderRevealStep() {
    if (!round) return;
    const idx = round.currentRevealIndex;
    const total = round.players.length;
    const playerName = round.players[idx];
    const isImposter = round.imposterIndices.includes(idx);

    round.hasRevealedCurrent = false;
    el.revealCard.classList.remove('is-revealed');
    el.revealProgressBadge.textContent = `Spieler ${idx + 1} von ${total}`;
    el.revealPlayerName.textContent = playerName;

    el.revealCardBack.classList.toggle('is-imposter', isImposter);

    if (isImposter) {
      el.revealRoleLabel.textContent = 'Du bist der Imposter';
      el.revealWordText.textContent = 'IMPOSTER';

      if (state.settings.showCategoryToImposter) {
        el.revealCategoryPill.textContent = `${round.categoryEmoji} ${round.categoryName}`;
        el.revealCategoryPill.hidden = false;
      } else {
        el.revealCategoryPill.hidden = true;
      }

      if (state.settings.showHintToImposter && round.hint) {
        el.revealHintBox.textContent = `Tipp: ${round.hint}`;
        el.revealHintBox.hidden = false;
      } else {
        el.revealHintBox.hidden = true;
      }

      el.revealRoleNote.textContent = 'Bluffe unauffällig & errate das Wort!';
    } else {
      el.revealRoleLabel.textContent = 'Geheimwort';
      el.revealWordText.textContent = round.word;
      el.revealCategoryPill.textContent = `${round.categoryEmoji} ${round.categoryName}`;
      el.revealCategoryPill.hidden = false;
      el.revealHintBox.hidden = true;
      el.revealRoleNote.textContent = 'Loslassen zum Verstecken';
    }

    el.btnNextPlayer.disabled = true;
    el.btnNextPlayer.textContent = idx === total - 1 ? 'Runde starten' : 'Weitergeben';
    el.revealInstruction.textContent = 'Erst die Karte gedrückt halten, dann weitergeben.';
  }

  function revealCardDown() {
    if (!round || !el.views.reveal.classList.contains('is-active')) return;
    if (!el.revealCard.classList.contains('is-revealed')) {
      el.revealCard.classList.add('is-revealed');
      playFlipChime();
      vibrate(15);
    }
    if (!round.hasRevealedCurrent) {
      round.hasRevealedCurrent = true;
      el.btnNextPlayer.disabled = false;
      el.revealInstruction.textContent =
        round.currentRevealIndex === round.players.length - 1
          ? 'Bereit? Startet jetzt die Diskussion!'
          : 'Loslassen & Handy an den nächsten Spieler geben.';
    }
  }

  function revealCardUp() {
    el.revealCard.classList.remove('is-revealed');
  }

  // ==================== DISCUSSION & TIMER ====================
  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function updateTimerUI() {
    if (!round) return;
    if (round.timerTotal <= 0) {
      el.timerCard.hidden = true;
      return;
    }
    el.timerCard.hidden = false;
    el.timerDisplay.textContent = formatTime(round.timerRemaining);

    const ratio = round.timerTotal > 0 ? Math.max(0, Math.min(1, round.timerRemaining / round.timerTotal)) : 0;
    el.timerBarFill.style.width = `${ratio * 100}%`;

    const isWarning = round.timerRemaining > 0 && round.timerRemaining <= 30;
    const isDone = round.timerRemaining <= 0;

    el.timerDisplay.classList.toggle('is-warning', isWarning);
    el.timerDisplay.classList.toggle('is-done', isDone);
    el.timerBarFill.classList.toggle('is-warning', isWarning);
    el.timerBarFill.classList.toggle('is-done', isDone);

    el.btnTimerToggle.textContent = isDone ? 'Fertig' : round.timerRunning ? 'Pause' : 'Start';
    el.btnTimerToggle.disabled = isDone;
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    if (round) round.timerRunning = false;
  }

  function startTimer() {
    if (!round || round.timerTotal <= 0 || round.timerRemaining <= 0) return;
    stopTimer();
    round.timerRunning = true;
    updateTimerUI();

    timerInterval = setInterval(() => {
      if (!round) {
        stopTimer();
        return;
      }
      round.timerRemaining -= 1;
      if (round.timerRemaining <= 0) {
        round.timerRemaining = 0;
        round.timerFinished = true;
        stopTimer();
        playTimerEndChime();
        vibrate([120, 80, 120]);
      }
      updateTimerUI();
    }, 1000);
  }

  function renderDiscussion() {
    if (!round) return;
    el.starterPlayerName.textContent = round.players[round.starterIndex];
    el.discussionCategoryBadge.textContent = `${round.categoryEmoji} ${round.categoryName}`;

    if (state.settings.randomImposters) {
      el.discussionImposterBadge.textContent = `0–${state.settings.imposterCount} Imposter`;
    } else {
      const n = round.imposterIndices.length;
      el.discussionImposterBadge.textContent = n === 1 ? '1 Imposter' : `${n} Imposter`;
    }

    updateTimerUI();
    applyMuteIcon();
  }

  // ==================== VOTING ====================
  function renderVote() {
    if (!round) return;
    el.voteGrid.innerHTML = '';

    round.players.forEach((name, idx) => {
      const isEliminated = round.eliminatedIndices.includes(idx);
      const isImposter = round.imposterIndices.includes(idx);
      const isSelected = round.selectedVoteIndex === idx;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vote-item';
      if (isSelected && !isEliminated) btn.classList.add('is-selected');
      if (isEliminated) {
        btn.disabled = true;
        btn.classList.add(isImposter ? 'is-eliminated-imposter' : 'is-eliminated-crew');
      }

      const nameSpan = document.createElement('span');
      nameSpan.className = 'vote-name';
      nameSpan.textContent = name;

      const statusSpan = document.createElement('span');
      statusSpan.className = 'badge';
      if (isEliminated) {
        statusSpan.textContent = isImposter ? 'Imposter!' : 'Unschuldig';
        statusSpan.classList.add(isImposter ? 'badge--emerald' : 'badge--spicy');
      } else if (isSelected) {
        statusSpan.textContent = 'Ausgewählt';
        statusSpan.classList.add('badge--primary');
      } else {
        statusSpan.textContent = 'Wählen';
      }

      btn.append(nameSpan, statusSpan);
      btn.addEventListener('click', () => {
        if (isEliminated) return;
        round.selectedVoteIndex = idx;
        renderVote();
      });

      el.voteGrid.appendChild(btn);
    });

    const foundImposters = round.eliminatedIndices.filter((i) => round.imposterIndices.includes(i)).length;
    const allFound =
      round.imposterIndices.length > 0 && foundImposters >= round.imposterIndices.length;

    el.btnConfirmVote.disabled = round.selectedVoteIndex === null || allFound;
    el.btnRevealFromVote.textContent = allFound ? 'Zur Auflösung' : 'Alle auflösen';
    el.btnRevealFromVote.className = allFound ? 'btn btn--primary' : 'btn btn--secondary';
  }

  // ==================== SUMMARY ====================
  function updateScoreUI() {
    el.scoreCrewValue.textContent = String(state.scores.crew);
    el.scoreImposterValue.textContent = String(state.scores.imposter);
  }

  function renderSummary() {
    if (!round) return;
    stopTimer();
    el.summaryWord.textContent = round.word;
    el.summaryCategoryBadge.textContent = `${round.categoryEmoji} ${round.categoryName}`;
    el.summaryHintBadge.textContent = round.hint ? `Tipp: ${round.hint}` : 'Kein Tipp';

    el.summaryImposterChips.innerHTML = '';
    if (round.imposterIndices.length === 0) {
      el.summaryImposterTitle.textContent = 'Plot-Twist!';
      const chip = document.createElement('span');
      chip.className = 'imposter-chip';
      chip.style.background = 'var(--emerald-soft)';
      chip.style.color = 'var(--emerald)';
      chip.textContent = 'Niemand war Imposter!';
      el.summaryImposterChips.appendChild(chip);
    } else {
      el.summaryImposterTitle.textContent =
        round.imposterIndices.length === 1 ? 'Der Imposter war' : 'Die Imposter waren';
      round.imposterIndices.forEach((idx) => {
        const chip = document.createElement('span');
        chip.className = 'imposter-chip';
        chip.textContent = round.players[idx];
        el.summaryImposterChips.appendChild(chip);
      });
    }

    el.btnCrewWon.disabled = round.scoreAwarded;
    el.btnImposterWon.disabled = round.scoreAwarded;
    updateScoreUI();
  }

  // ==================== EVENT LISTENERS ====================
  function bindEvents() {
    // Theme
    el.btnToggleTheme.addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      saveState();
      applyTheme();
    });

    // Modals
    el.btnOpenRules.addEventListener('click', () => openModal('modalRules'));
    el.btnOpenCustomWords.addEventListener('click', () => {
      renderCustomWordsModal();
      openModal('modalCustomWords');
    });
    el.btnOpenInstall.addEventListener('click', () => openModal('modalInstall'));

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.remove('is-open');
      });
    });

    // Players
    el.btnAddPlayer.addEventListener('click', () => {
      if (state.players.length >= MAX_PLAYERS) return;
      state.players.push(`Spieler ${state.players.length + 1}`);
      saveState();
      renderPlayers();
      renderSettings();
      renderCategories();
      const inputs = el.playerList.querySelectorAll('.player-input');
      const last = inputs[inputs.length - 1];
      if (last) {
        last.focus();
        last.select();
      }
    });

    // Settings
    el.btnImposterMinus.addEventListener('click', () => {
      state.settings.imposterCount = Math.max(1, state.settings.imposterCount - 1);
      saveState();
      renderSettings();
    });

    el.btnImposterPlus.addEventListener('click', () => {
      const max = getMaxImposters(state.players.length);
      state.settings.imposterCount = Math.min(max, state.settings.imposterCount + 1);
      saveState();
      renderSettings();
    });

    el.toggleRandomImposters.addEventListener('change', () => {
      state.settings.randomImposters = el.toggleRandomImposters.checked;
      saveState();
      renderSettings();
    });

    el.toggleImposterCategory.addEventListener('change', () => {
      state.settings.showCategoryToImposter = el.toggleImposterCategory.checked;
      saveState();
    });

    el.toggleImposterHint.addEventListener('change', () => {
      state.settings.showHintToImposter = el.toggleImposterHint.checked;
      saveState();
    });

    el.timerPills.querySelectorAll('[data-timer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.timerSeconds = Number(btn.dataset.timer);
        saveState();
        renderSettings();
      });
    });

    // Quick category filters
    el.btnSelectNormal.addEventListener('click', () => {
      state.selectedCategories = BASE_CATEGORIES.filter((c) => c.group === 'normal').map((c) => c.id);
      saveState();
      renderCategories();
    });

    el.btnSelectAll.addEventListener('click', () => {
      state.selectedCategories = BASE_CATEGORIES.map((c) => c.id);
      if (state.customWords.length > 0) state.selectedCategories.push(CUSTOM_CAT_ID);
      saveState();
      renderCategories();
    });

    el.btnSelectSpicy.addEventListener('click', () => {
      state.selectedCategories = BASE_CATEGORIES.filter((c) => c.group === 'spicy').map((c) => c.id);
      saveState();
      renderCategories();
    });

    // Custom words form
    el.customWordForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const word = el.customWordInput.value.trim();
      const hint = el.customHintInput.value.trim();
      if (!word) return;
      state.customWords.unshift({ word: word.slice(0, 40), hint: hint.slice(0, 24) });
      if (!state.selectedCategories.includes(CUSTOM_CAT_ID)) {
        state.selectedCategories.push(CUSTOM_CAT_ID);
      }
      el.customWordInput.value = '';
      el.customHintInput.value = '';
      saveState();
      renderCustomWordsModal();
      renderCategories();
    });

    // Start Game
    el.btnStartGame.addEventListener('click', () => {
      ensureAudio();
      startNewRound();
    });

    // Reveal Card hold interactions
    el.revealCard.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (el.revealCard.setPointerCapture) {
        try { el.revealCard.setPointerCapture(e.pointerId); } catch {}
      }
      revealCardDown();
    });
    el.revealCard.addEventListener('pointerup', revealCardUp);
    el.revealCard.addEventListener('pointercancel', revealCardUp);
    el.revealCard.addEventListener('lostpointercapture', revealCardUp);
    el.revealCard.addEventListener('contextmenu', (e) => e.preventDefault());

    el.revealCard.addEventListener('keydown', (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        revealCardDown();
      }
    });
    el.revealCard.addEventListener('keyup', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        revealCardUp();
      }
    });

    el.btnNextPlayer.addEventListener('click', () => {
      if (!round || !round.hasRevealedCurrent) return;
      revealCardUp();
      if (round.currentRevealIndex < round.players.length - 1) {
        round.currentRevealIndex += 1;
        renderRevealStep();
      } else {
        renderDiscussion();
        showView('discussion');
        if (round.timerTotal > 0) startTimer();
      }
    });

    el.btnQuitFromReveal.addEventListener('click', () => {
      stopTimer();
      showView('setup');
    });

    // Discussion
    el.btnQuitFromDiscussion.addEventListener('click', () => {
      stopTimer();
      showView('setup');
    });

    el.btnToggleMute.addEventListener('click', () => {
      state.settings.muted = !state.settings.muted;
      saveState();
      applyMuteIcon();
    });

    el.btnRerollStarter.addEventListener('click', () => {
      if (!round || round.players.length < 2) return;
      let next = round.starterIndex;
      while (next === round.starterIndex) {
        next = Math.floor(Math.random() * round.players.length);
      }
      round.starterIndex = next;
      el.starterPlayerName.textContent = round.players[next];
      vibrate(10);
    });

    el.btnTimerToggle.addEventListener('click', () => {
      if (!round) return;
      if (round.timerRunning) {
        stopTimer();
        updateTimerUI();
      } else {
        startTimer();
      }
    });

    el.btnTimerPlus30.addEventListener('click', () => {
      if (!round) return;
      round.timerRemaining += 30;
      if (round.timerRemaining > round.timerTotal) {
        round.timerTotal = round.timerRemaining;
      }
      round.timerFinished = false;
      updateTimerUI();
    });

    el.btnGoToVote.addEventListener('click', () => {
      if (!round) return;
      round.selectedVoteIndex = null;
      el.voteFeedback.hidden = true;
      renderVote();
      showView('vote');
    });

    el.btnRevealDirectly.addEventListener('click', () => {
      renderSummary();
      showView('summary');
    });

    // Voting
    el.btnBackToDiscussion.addEventListener('click', () => {
      showView('discussion');
    });

    el.btnConfirmVote.addEventListener('click', () => {
      if (!round || round.selectedVoteIndex === null) return;
      const pickedIdx = round.selectedVoteIndex;
      if (round.eliminatedIndices.includes(pickedIdx)) return;

      round.eliminatedIndices.push(pickedIdx);
      round.selectedVoteIndex = null;

      const isImposter = round.imposterIndices.includes(pickedIdx);
      const name = round.players[pickedIdx];

      el.voteFeedback.hidden = false;
      if (isImposter) {
        el.voteFeedback.className = 'vote-feedback vote-feedback--hit';
        el.voteFeedback.textContent = `Treffer! ${name} war ein Imposter!`;
        playTone(660, 0.14, 'triangle', 0.08, 0);
        playTone(880, 0.2, 'triangle', 0.08, 0.1);
        vibrate([40, 40, 40]);
      } else {
        el.voteFeedback.className = 'vote-feedback vote-feedback--miss';
        el.voteFeedback.textContent = `Daneben! ${name} gehört zur Crew.`;
        playTone(220, 0.22, 'sawtooth', 0.05, 0);
        vibrate(90);
      }

      renderVote();
    });

    el.btnRevealFromVote.addEventListener('click', () => {
      renderSummary();
      showView('summary');
    });

    // Summary
    el.btnCrewWon.addEventListener('click', () => {
      if (!round || round.scoreAwarded) return;
      state.scores.crew += 1;
      round.scoreAwarded = true;
      saveState();
      el.btnCrewWon.disabled = true;
      el.btnImposterWon.disabled = true;
      updateScoreUI();
    });

    el.btnImposterWon.addEventListener('click', () => {
      if (!round || round.scoreAwarded) return;
      state.scores.imposter += 1;
      round.scoreAwarded = true;
      saveState();
      el.btnCrewWon.disabled = true;
      el.btnImposterWon.disabled = true;
      updateScoreUI();
    });

    el.btnResetScores.addEventListener('click', () => {
      state.scores = { crew: 0, imposter: 0 };
      saveState();
      updateScoreUI();
    });

    el.btnNextRound.addEventListener('click', () => {
      ensureAudio();
      startNewRound();
    });

    el.btnBackToSetup.addEventListener('click', () => {
      stopTimer();
      showView('setup');
    });

    // PWA Native Install
    el.btnNativeInstall.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      try {
        await deferredInstallPrompt.userChoice;
      } catch {}
      deferredInstallPrompt = null;
      el.btnNativeInstall.hidden = true;
      closeModal('modalInstall');
    });
  }

  // ==================== PWA SETUP ====================
  function setupPWA() {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;

    if (isStandalone) {
      el.btnOpenInstall.classList.add('is-hidden');
    }

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      el.btnNativeInstall.hidden = false;
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      el.btnNativeInstall.hidden = true;
      el.btnOpenInstall.classList.add('is-hidden');
    });

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }

  // ==================== INIT ====================
  applyTheme();
  applyMuteIcon();
  renderPlayers();
  renderSettings();
  renderCategories();
  bindEvents();
  setupPWA();
})();
