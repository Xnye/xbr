/**
 * app.js — 新标日 · 日语精学读本主逻辑
 * 4 步学习闭环：1. 词汇预热 -> 2. 句型精讲 -> 3. 场景对话 -> 4. 闯关小测
 */

(function () {
  // ---------------- 全局数据 ----------------
  let lessonsData = [];
  let exemplarsData = [];
  let grammarDeep = null;
  let grammarDeepIndex = {};
  let lessonOpeners = {};
  let translationDrills = null;
  let romajiData = null;

  // ---------------- 会话状态 ----------------
  let currentLessonNum = 1;
  let renderedLessonNum = null;
  let activeStage = 'vocab'; // 'vocab' | 'patterns' | 'dialogue' | 'practice'
  let paceMode = localStorage.getItem('xbr_pace_mode') === 'full' ? 'full' : 'paced';
  let activeFilter = '';
  let toastTimer = null;
  let resumeSaveTimer = null;
  let lastDrawerFocus = null;
  let stageResizeRaf = null;
  let isFlashcardAnimating = false;
  const lessonSearchIndex = new Map();
  const sentenceZhMap = new Map(); // lessonNum -> Map(normalizedJp -> zh)

  // 阶段局部交互状态（切换课号时重置）
  let vocabFilterPos = 'ALL';
  let vocabBlindMode = false;
  let vocabUnlearnedOnly = false;
  let dialogueTab = 'basic'; // 'basic' | 'applied'
  let practiceMode = 'particle'; // 'particle' | 'order' | 'flashcard'
  let flashcardListView = false;
  let particleQuizState = null;
  let orderQuizState = null;
  let flashcardState = null;

  const RESUME_KEY = 'xbr_resume';
  const COMPLETED_KEY = 'xbr_completed';
  const STAGE_DONE_KEY = 'xbr_stage_done';
  const KNOWN_WORDS_KEY = 'xbr_known_words';

  const STAGES = [
    { key: 'vocab',    num: '01', label: '词汇预热', short: '词汇' },
    { key: 'patterns', num: '02', label: '句型精讲', short: '句型' },
    { key: 'dialogue', num: '03', label: '场景对话', short: '对话' },
    { key: 'practice', num: '04', label: '闯关小测', short: '小测' }
  ];

  // ---------------- 基础工具 ----------------
  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escapeQuotes(str) {
    if (!str) return '';
    return String(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function md(str) {
    return esc(str || '')
      .replace(/"([^"\n]*)"/g, '“$1”')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }

  function stripLeadStar(text) {
    return String(text || '').replace(/^\*\s*/, '');
  }

  function cleanDialogueZh(zh) {
    return String(zh || '')
      .replace(/^[Ａ-ＤA-D]\s*[甲乙丙丁]\s*[：:]\s*/, '')
      .replace(/^[甲乙丙丁]\s*[：:]\s*/, '');
  }

  function normalizeSentence(s) {
    return String(s || '').replace(/[。．！？，、,.\s　]/g, '');
  }

  function normalizeSearchText(value) {
    return String(value || '')
      .replace(/<[^>]*>/g, '')
      .replace(/[\s　]+/g, '')
      .toLowerCase();
  }

  function chevDown() {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
                 stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9"></polyline>
            </svg>`;
  }

  function speakerIcon(size = 15) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
    </svg>`;
  }

  function showToast(msg) {
    let toast = document.getElementById('app_toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'app_toast';
      toast.className = 'app-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
    }, 2000);
  }

  // ---------------- 数据读取封装 ----------------
  function romajiForSentence(s) {
    if (!s) return '';
    const entry = romajiData && romajiData.sentences && romajiData.sentences[s.jp_raw];
    return (entry && entry.romaji) || s.romaji || '';
  }

  function rubyForSentence(s) {
    if (!s) return '';
    const entry = romajiData && romajiData.sentences && romajiData.sentences[s.jp_raw];
    return (entry && entry.ruby) || s.jp_ruby || s.jp_clean || '';
  }

  function cleanForSentence(s) {
    if (!s) return '';
    const entry = romajiData && romajiData.sentences && romajiData.sentences[s.jp_raw];
    return ((entry && entry.clean) || s.jp_clean || '').replace(/^\*\s*/, '');
  }

  function romajiForWord(w) {
    if (!w) return '';
    const hit = romajiData && romajiData.words && romajiData.words[w.word_clean];
    return hit || w.romaji || '';
  }

  function romajiForLessonTitle(lesson) {
    if (!lesson) return '';
    const hit = romajiData && romajiData.titles && romajiData.titles[lesson.title_clean];
    return hit || lesson.title_romaji || '';
  }

  function speechForWord(w) {
    const word = String((w && w.word_clean) || '');
    const kana = String((w && w.kana) || '').trim();
    if (!kana) return word;
    if (word.length === 1 && /[\u4e00-\u9fff々]/.test(word) && !/[\u4e00-\u9fff々]/.test(kana)) {
      return kana;
    }
    return word;
  }

  function formatPitch(pitch) {
    const m = String(pitch == null ? '' : pitch).match(/^\d+/);
    if (!m) return '';
    const n = parseInt(m[0], 10);
    if (n === 0) return '⓪';
    if (n >= 1 && n <= 20) return String.fromCodePoint(0x2460 + n - 1);
    return '';
  }

  // ---------------- 进度与存储 ----------------
  function readJsonStorage(key, fallback) {
    try {
      const val = JSON.parse(localStorage.getItem(key) || 'null');
      return val !== null ? val : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJsonStorage(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { /* 隐私模式忽略 */ }
  }

  function readResume() {
    return readJsonStorage(RESUME_KEY, null);
  }

  function saveResume(overrides) {
    const data = Object.assign({
      lesson: currentLessonNum,
      stage: activeStage,
      y: Math.round(window.scrollY),
      ts: Date.now()
    }, overrides || {});
    writeJsonStorage(RESUME_KEY, data);
  }

  function scheduleSaveResume() {
    clearTimeout(resumeSaveTimer);
    resumeSaveTimer = setTimeout(() => saveResume(), 250);
  }

  function getCompletedLessons() {
    const arr = readJsonStorage(COMPLETED_KEY, []);
    return Array.isArray(arr) ? arr.map(Number).filter(n => n >= 1 && n <= 48) : [];
  }

  function isLessonDone(n) {
    return getCompletedLessons().includes(n);
  }

  function getDoneStages(lessonNum) {
    const map = readJsonStorage(STAGE_DONE_KEY, {});
    return Array.isArray(map[String(lessonNum)]) ? map[String(lessonNum)] : [];
  }

  function markStageDone(lessonNum, stageKey) {
    const map = readJsonStorage(STAGE_DONE_KEY, {});
    const k = String(lessonNum);
    const list = Array.isArray(map[k]) ? map[k] : [];
    if (!list.includes(stageKey)) {
      list.push(stageKey);
      map[k] = list;
      writeJsonStorage(STAGE_DONE_KEY, map);
    }
  }

  function getKnownWords(lessonNum) {
    const map = readJsonStorage(KNOWN_WORDS_KEY, {});
    return new Set(Array.isArray(map[String(lessonNum)]) ? map[String(lessonNum)] : []);
  }

  function setWordKnown(lessonNum, wordClean, known) {
    const map = readJsonStorage(KNOWN_WORDS_KEY, {});
    const k = String(lessonNum);
    const set = new Set(Array.isArray(map[k]) ? map[k] : []);
    if (known) set.add(wordClean);
    else set.delete(wordClean);
    map[k] = [...set];
    writeJsonStorage(KNOWN_WORDS_KEY, map);
    return set;
  }

  function updateCourseProgressUI() {
    const done = getCompletedLessons().length;
    const textEl = document.getElementById('course_progress_text');
    if (textEl) textEl.textContent = `已学 ${done}/48`;
    const lessonPill = document.getElementById('header_lesson_pill');
    if (lessonPill) lessonPill.textContent = `L${String(currentLessonNum).padStart(2, '0')}`;

    const drawerProg = document.getElementById('drawer_progress');
    if (drawerProg) {
      const pct = Math.round((done / 48) * 100);
      drawerProg.innerHTML = `
        <div class="drawer-prog-top">
          <span>学习总进度</span>
          <strong>${done} / 48 课 (${pct}%)</strong>
        </div>
        <div class="drawer-prog-track"><div class="drawer-prog-fill" style="width:${pct}%"></div></div>
      `;
    }
  }

  // ---------------- 主题与显示设置 ----------------
  const UI_REV = '2026-12-08-modern';
  if (localStorage.getItem('xbr_ui_rev') !== UI_REV) {
    localStorage.setItem('xbr_theme', 'paper');
    localStorage.setItem('xbr_ui_rev', UI_REV);
  }

  const STATE = {
    theme: localStorage.getItem('xbr_theme') || 'paper',
    furigana: localStorage.getItem('xbr_furigana') !== 'false',
    romaji: localStorage.getItem('xbr_romaji') === 'true',
    translation: localStorage.getItem('xbr_trans') !== 'false',
    xray: localStorage.getItem('xbr_xray') !== 'false'
  };

  function applyStateToDOM() {
    document.body.classList.toggle('theme-paper', STATE.theme === 'paper');
    document.body.classList.toggle('theme-dark', STATE.theme === 'dark');
    document.querySelectorAll('.seg-btn[data-theme]').forEach(btn => {
      const selected = btn.dataset.theme === STATE.theme;
      btn.classList.toggle('selected', selected);
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');
      btn.tabIndex = selected ? 0 : -1;
    });

    document.body.classList.toggle('hide-furigana', !STATE.furigana);
    updateToggleBtn('furi_toggle', STATE.furigana);
    updateToggleBtn('quick_furi_btn', STATE.furigana);

    document.body.classList.toggle('hide-romaji', !STATE.romaji);
    updateToggleBtn('romaji_toggle', STATE.romaji);

    document.body.classList.toggle('hide-translation', !STATE.translation);
    updateToggleBtn('trans_toggle', STATE.translation);
    updateToggleBtn('quick_trans_btn', STATE.translation);

    document.body.classList.toggle('hide-xray', !STATE.xray);
    updateToggleBtn('xray_toggle', STATE.xray);

    const settingsBtn = document.getElementById('settings_btn');
    if (settingsBtn) {
      const modified = !STATE.furigana || STATE.romaji || !STATE.translation
        || STATE.theme !== 'paper' || !STATE.xray;
      settingsBtn.classList.toggle('is-modified', modified);
    }
  }

  function updateToggleBtn(id, isActive) {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  }

  // ---------------- 初始化 ----------------
  function parseLocationHash() {
    const m = String(window.location.hash || '').match(/^#lesson-(\d+)(?:\/([a-z]+))?$/);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    if (n < 1 || n > 48) return null;
    const st = m[2] && STAGES.some(s => s.key === m[2]) ? m[2] : null;
    return { lesson: n, stage: st };
  }

  function handleHashChange() {
    const parsed = parseLocationHash();
    if (!parsed && window.location.hash) return;
    const targetLesson = parsed ? parsed.lesson : 1;
    const targetStage = parsed && parsed.stage ? parsed.stage : activeStage;
    if (targetLesson === currentLessonNum && targetStage === activeStage) return;
    if (targetLesson !== currentLessonNum) {
      activeStage = targetStage;
      selectLesson(targetLesson, { skipHash: true, keepStage: true });
    } else if (targetStage !== activeStage) {
      switchStage(targetStage, { skipHash: true });
    }
  }

  function buildIndexes() {
    lessonSearchIndex.clear();
    sentenceZhMap.clear();
    lessonsData.forEach(l => {
      const parts = [l.title_clean, l.contitle, l.contitlet, `第${l.number}课`];
      const zhMap = new Map();
      (l.basic4 || []).forEach(s => {
        parts.push(s.jp_clean, s.zh);
        zhMap.set(normalizeSentence(s.jp_clean), stripLeadStar(s.zh));
      });
      (l.basicc || []).forEach(s => {
        parts.push(s.speaker, s.jp_clean, s.zh);
        zhMap.set(normalizeSentence(s.jp_clean), cleanDialogueZh(s.zh));
      });
      (l.context_sections || []).forEach(sec => (sec || []).forEach(item => {
        parts.push(item.speaker, item.jp_clean, item.zh);
        if (item.jp_clean) zhMap.set(normalizeSentence(item.jp_clean), cleanDialogueZh(item.zh));
      }));
      sentenceZhMap.set(l.number, zhMap);
      (l.words || []).forEach(w => parts.push(w.word_clean, w.desc));
      (l.grammar || []).forEach(g => parts.push(g.expression, g.shortexplain, g.explanation));
      if (grammarDeep && Array.isArray(grammarDeep.entries)) {
        grammarDeep.entries.filter(e => e.lesson === l.number).forEach(e => {
          parts.push(e.pattern, e.category, e.essence);
        });
      }
      lessonSearchIndex.set(l.number, normalizeSearchText(parts.filter(Boolean).join(' ')));
    });
  }

  async function init() {
    history.scrollRestoration = 'manual';
    setupEventListeners();
    applyStateToDOM();

    JapaneseTTS.probeBackend()
      .then(applyTtsBackendState)
      .catch(() => applyTtsBackendState(false));
    document.addEventListener('xbr:tts-status', (e) => {
      applyTtsBackendState(!!(e.detail && e.detail.available));
    });

    try {
      const [resLessons, resExemplars, resGrammar, resRomaji, resOpeners, resDrills] = await Promise.all([
        fetch('data/lessons.json'),
        fetch('data/exemplars.json', { cache: 'no-store' }),
        fetch('data/grammar_deep.json', { cache: 'no-store' }).catch(() => null),
        fetch('data/romaji.json', { cache: 'no-store' }).catch(() => null),
        fetch('data/lesson_openers.json', { cache: 'no-store' }).catch(() => null),
        fetch('data/translation_drills.json', { cache: 'no-store' }).catch(() => null)
      ]);

      lessonsData = await resLessons.json();
      exemplarsData = await resExemplars.json();
      window.exemplarsData = exemplarsData;

      if (resRomaji && resRomaji.ok) {
        try { romajiData = await resRomaji.json(); } catch (e) { romajiData = null; }
      }
      if (resGrammar && resGrammar.ok) {
        try {
          grammarDeep = await resGrammar.json();
          grammarDeepIndex = {};
          (grammarDeep.entries || []).forEach(e => { grammarDeepIndex[e.id] = e; });
        } catch (e) { grammarDeep = null; }
      }
      if (resOpeners && resOpeners.ok) {
        try { lessonOpeners = await resOpeners.json() || {}; } catch (e) { lessonOpeners = {}; }
      }
      if (resDrills && resDrills.ok) {
        try { translationDrills = await resDrills.json(); } catch (e) { translationDrills = null; }
      }

      buildIndexes();

      const parsedHash = parseLocationHash();
      const resume = readResume();
      if (parsedHash) {
        currentLessonNum = parsedHash.lesson;
      } else if (resume && resume.lesson >= 1 && resume.lesson <= 48) {
        currentLessonNum = resume.lesson;
      }
      if (parsedHash && parsedHash.stage) {
        activeStage = parsedHash.stage;
      } else if (resume && resume.lesson === currentLessonNum && STAGES.some(s => s.key === resume.stage)) {
        activeStage = resume.stage;
      } else {
        activeStage = 'vocab';
      }

      updateCourseProgressUI();
      renderDrawerList();
      renderLesson(currentLessonNum);

      if (resume && resume.lesson === currentLessonNum) {
        const y = Number(resume.y);
        if (Number.isFinite(y) && y > 0) {
          setTimeout(() => window.scrollTo({ top: y, behavior: 'auto' }), 100);
        }
      }
    } catch (err) {
      console.error('Failed to load lesson data:', err);
      document.getElementById('lesson_content_root').innerHTML = `
        <div class="empty-state-card">
          <p>加载数据失败，请确保本地服务器正常运行或刷新页面重试。</p>
          <p class="empty-sub">${esc(err.message)}</p>
        </div>
      `;
    }
  }

  // ---------------- TTS 状态与事件绑定 ----------------
  const NEURAL_VOICE_LABELS = {
    'ja-JP-NanamiNeural': '七海（女声）',
    'ja-JP-KeitaNeural': '庆太（男声）'
  };

  function applyTtsBackendState(available) {
    const select = document.getElementById('voice_select');
    const status = document.getElementById('tts_status');
    if (!select || !status) return;
    select.disabled = !available;
    status.hidden = !!available;
    status.textContent = available ? '' : '未连接本地语音服务，当前使用系统语音朗读';
    const names = available ? [] : JapaneseTTS.getSystemVoiceNames();
    for (const opt of select.options) {
      const neural = NEURAL_VOICE_LABELS[opt.value] || opt.value;
      if (available) {
        opt.textContent = neural;
      } else {
        const isMale = opt.value.includes('Keita');
        opt.textContent = names.length
          ? `系统语音：${names[isMale ? Math.min(1, names.length - 1) : 0]}`
          : '系统语音';
      }
    }
  }

  function setupEventListeners() {
    const toggleFuri = () => {
      STATE.furigana = !STATE.furigana;
      localStorage.setItem('xbr_furigana', STATE.furigana);
      applyStateToDOM();
    };
    const toggleTrans = () => {
      STATE.translation = !STATE.translation;
      localStorage.setItem('xbr_trans', STATE.translation);
      applyStateToDOM();
    };

    document.getElementById('furi_toggle')?.addEventListener('click', toggleFuri);
    document.getElementById('quick_furi_btn')?.addEventListener('click', toggleFuri);

    document.getElementById('romaji_toggle')?.addEventListener('click', () => {
      STATE.romaji = !STATE.romaji;
      localStorage.setItem('xbr_romaji', STATE.romaji);
      applyStateToDOM();
    });

    document.getElementById('trans_toggle')?.addEventListener('click', toggleTrans);
    document.getElementById('quick_trans_btn')?.addEventListener('click', toggleTrans);

    document.getElementById('xray_toggle')?.addEventListener('click', () => {
      STATE.xray = !STATE.xray;
      localStorage.setItem('xbr_xray', STATE.xray);
      applyStateToDOM();
      // 重新渲染句型精讲区，让基本句立即在纯文本 / 词块高亮间切换
      const y = window.scrollY;
      renderLesson(currentLessonNum, { preserveQuiz: true, stagesOnly: true });
      window.scrollTo({ top: y, behavior: 'auto' });
    });

    document.querySelectorAll('.seg-btn[data-theme]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const next = btn.dataset.theme;
        if (next === STATE.theme) return;
        const applyTheme = () => {
          STATE.theme = next;
          localStorage.setItem('xbr_theme', STATE.theme);
          applyStateToDOM();
        };
        if (window.AppMotion) {
          window.AppMotion.revealTheme(applyTheme, (e && (e.clientX || e.clientY)) ? e : btn);
        } else {
          applyTheme();
        }
      });
    });

    const settingsBtn = document.getElementById('settings_btn');
    const settingsPanel = document.getElementById('settings_panel');
    const speedBtn = document.getElementById('speed_btn');
    const speedMenu = document.getElementById('speed_menu');
    const speedValueEl = document.getElementById('speed_value');

    const isPanelOpen = (el) => !!el && el.classList.contains('is-open');

    const setSettingsOpen = (open) => {
      if (!settingsBtn || !settingsPanel) return;
      if (open && isPanelOpen(speedMenu)) setSpeedOpen(false);
      settingsPanel.classList.toggle('is-open', open);
      settingsPanel.setAttribute('aria-hidden', open ? 'false' : 'true');
      settingsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    const setSpeedOpen = (open) => {
      if (!speedBtn || !speedMenu) return;
      if (open && isPanelOpen(settingsPanel)) setSettingsOpen(false);
      speedMenu.classList.toggle('is-open', open);
      speedMenu.setAttribute('aria-hidden', open ? 'false' : 'true');
      speedBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    if (settingsBtn && settingsPanel) {
      settingsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setSettingsOpen(!isPanelOpen(settingsPanel));
      });
      document.addEventListener('click', (e) => {
        if (isPanelOpen(settingsPanel) && !settingsPanel.contains(e.target)) setSettingsOpen(false);
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isPanelOpen(settingsPanel)) {
          setSettingsOpen(false);
          settingsBtn.focus();
        }
      });
    }

    const voiceSelect = document.getElementById('voice_select');
    if (voiceSelect) {
      const curVoice = JapaneseTTS.getVoice();
      for (const opt of voiceSelect.options) {
        if (opt.value === curVoice) opt.selected = true;
      }
      voiceSelect.addEventListener('change', (e) => {
        JapaneseTTS.setVoice(e.target.value);
        const who = e.target.value.includes('Keita') ? '庆太（男声）' : '七海（女声）';
        showToast(JapaneseTTS.isBackendAvailable()
          ? `已切换为${who}`
          : `系统语音暂不支持切换男女声，已记为${who}`);
      });
    }

    if (speedBtn && speedMenu) {
      const steps = JapaneseTTS.getRateSteps();
      const renderSpeedMenu = () => {
        const curRate = JapaneseTTS.getRate();
        const activeStep = steps.find(s => Math.abs(s.value - curRate) < 0.01) || steps.find(s => s.value === 1.0) || steps[0];
        if (speedValueEl && activeStep) speedValueEl.textContent = activeStep.label;
        speedMenu.innerHTML = steps.map(step => {
          const selected = activeStep && Math.abs(step.value - activeStep.value) < 0.01;
          return `
            <button type="button" class="speed-option ${selected ? 'is-selected' : ''}"
                    role="option" aria-selected="${selected ? 'true' : 'false'}"
                    data-rate="${step.value}">
              <span class="speed-opt-rate">${esc(step.label)}</span>
              <span class="speed-opt-note">${esc(step.note)}</span>
            </button>`;
        }).join('');
      };
      renderSpeedMenu();

      speedBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setSpeedOpen(!isPanelOpen(speedMenu));
      });
      speedMenu.addEventListener('click', (e) => {
        const opt = e.target.closest('.speed-option');
        if (!opt) return;
        const rate = parseFloat(opt.dataset.rate);
        const step = steps.find(s => Math.abs(s.value - rate) < 0.01);
        JapaneseTTS.setRate(rate);
        renderSpeedMenu();
        setSpeedOpen(false);
        showToast(`语速已调至 ${step ? `${step.label} ${step.note}` : `${rate}x`}`);
      });
      document.addEventListener('click', (e) => {
        if (isPanelOpen(speedMenu) && !speedMenu.contains(e.target)) setSpeedOpen(false);
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isPanelOpen(speedMenu)) {
          setSpeedOpen(false);
          speedBtn.focus();
        }
      });
    }

    window.addEventListener('resize', () => {
      if (stageResizeRaf) cancelAnimationFrame(stageResizeRaf);
      stageResizeRaf = requestAnimationFrame(() => syncStageIndicator(true));
    }, { passive: true });

    document.getElementById('open_drawer_btn')?.addEventListener('click', openDrawer);
    document.getElementById('close_drawer_btn')?.addEventListener('click', closeDrawer);
    document.getElementById('drawer_backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'drawer_backdrop') closeDrawer();
    });

    document.getElementById('drawer_search_input')?.addEventListener('input', (e) => {
      activeFilter = normalizeSearchText(e.target.value);
      renderDrawerList();
      const list = document.getElementById('drawer_list');
      if (list) list.scrollTop = 0;
    });

    window.addEventListener('scroll', scheduleSaveResume, { passive: true });
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('beforeunload', () => saveResume());

    document.addEventListener('keydown', (e) => {
      const backdrop = document.getElementById('drawer_backdrop');
      const drawerOpen = !!backdrop && backdrop.classList.contains('open');
      if (drawerOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeDrawer();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element) {
        const kbdTarget = e.target.closest('[data-kbd-click]');
        if (kbdTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          kbdTarget.click();
          return;
        }
      }
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
      if (e.key === 'f' || e.key === 'F') { toggleFuri(); return; }
      if (e.key === 'r' || e.key === 'R') { document.getElementById('romaji_toggle')?.click(); return; }
      if (e.key === 't' || e.key === 'T') { toggleTrans(); return; }
      if (e.key === 'x' || e.key === 'X') { document.getElementById('xray_toggle')?.click(); return; }
      if (e.key === 'm' || e.key === 'M') {
        document.querySelector('.seg-btn[data-theme]:not(.selected)')?.click();
        return;
      }
      if (e.key === '[' && currentLessonNum > 1) {
        e.preventDefault();
        selectLesson(currentLessonNum - 1, { keepStage: true });
        return;
      }
      if (e.key === ']' && currentLessonNum < 48) {
        e.preventDefault();
        selectLesson(currentLessonNum + 1, { keepStage: true });
        return;
      }

      // 闯关小测键盘快捷键（零鼠刷题）
      if (activeStage === 'practice' && paceMode === 'paced') {
        if (practiceMode === 'particle' && particleQuizState && particleQuizState.questions.length) {
          const q = particleQuizState.questions[particleQuizState.currentIdx];
          if (q && q.selected === null && ['1', '2', '3', '4'].includes(e.key)) {
            const opt = q.options[parseInt(e.key, 10) - 1];
            if (opt) { e.preventDefault(); answerParticleQuiz(opt); }
            return;
          }
          if (q && q.selected !== null && (e.key === 'Enter' || e.key === 'ArrowRight')) {
            if (particleQuizState.currentIdx < particleQuizState.questions.length - 1) {
              e.preventDefault();
              stepParticleQuiz(1);
            }
            return;
          }
          if (e.key === 'ArrowLeft' && particleQuizState.currentIdx > 0) {
            e.preventDefault();
            stepParticleQuiz(-1);
            return;
          }
        } else if (practiceMode === 'flashcard' && !flashcardListView && flashcardState && flashcardState.deck.length) {
          if (!flashcardState.revealed && e.key === ' ') {
            e.preventDefault();
            revealFlashcard();
            return;
          }
          if (flashcardState.revealed) {
            if (e.key === '1' || e.key === 'ArrowLeft') {
              e.preventDefault();
              judgeFlashcard(false);
              return;
            }
            if (e.key === '2' || e.key === 'Enter' || e.key === 'ArrowRight') {
              e.preventDefault();
              judgeFlashcard(true);
              return;
            }
          }
        }
      }
    });
  }

  // ---------------- 目录抽屉 ----------------
  function openDrawer() {
    const backdrop = document.getElementById('drawer_backdrop');
    if (!backdrop) return;
    lastDrawerFocus = document.activeElement;
    updateCourseProgressUI();
    backdrop.classList.add('open');
    document.body.classList.add('drawer-open');
    document.getElementById('close_drawer_btn')?.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      document.querySelector('.drawer-item.active')?.scrollIntoView({ block: 'center' });
      if (window.AppMotion) {
        const items = document.querySelectorAll('#drawer_list .drawer-item');
        window.AppMotion.staggerVisible(items, {
          x: 28,
          y: 0,
          step: 22,
          maxItems: 14,
          duration: 640,
          viewportOnly: true
        });
      }
    });
  }

  function closeDrawer() {
    const backdrop = document.getElementById('drawer_backdrop');
    if (!backdrop) return;
    const wasOpen = backdrop.classList.contains('open');
    backdrop.classList.remove('open');
    document.body.classList.remove('drawer-open');
    if (!wasOpen) return;
    const input = document.getElementById('drawer_search_input');
    if (input) input.value = '';
    activeFilter = '';
    renderDrawerList();
    if (lastDrawerFocus && typeof lastDrawerFocus.focus === 'function') {
      lastDrawerFocus.focus({ preventScroll: true });
    }
    lastDrawerFocus = null;
  }

  function clearDrawerSearch() {
    const input = document.getElementById('drawer_search_input');
    if (input) input.value = '';
    activeFilter = '';
    renderDrawerList();
    input?.focus({ preventScroll: true });
  }

  function renderDrawerList() {
    const listEl = document.getElementById('drawer_list');
    if (!listEl) return;

    const filtered = lessonsData.filter(l => {
      if (!activeFilter) return true;
      const haystack = lessonSearchIndex.get(l.number) || '';
      return haystack.includes(activeFilter);
    }).sort((a, b) => a.number - b.number);

    if (!filtered.length) {
      listEl.innerHTML = `
        <div class="drawer-empty">
          <p>没有找到匹配的课文。</p>
          <button type="button" class="pill-btn" onclick="App.clearDrawerSearch()">清空搜索</button>
        </div>`;
      return;
    }

    const completed = new Set(getCompletedLessons());
    listEl.innerHTML = filtered.map(l => {
      const active = l.number === currentLessonNum;
      const done = completed.has(l.number);
      const goal = (lessonOpeners[String(l.number)] || {}).takeaway || '';
      return `
        <button type="button" class="drawer-item ${active ? 'active' : ''}"
                data-lesson="${l.number}" ${active ? 'aria-current="page"' : ''}
                onclick="App.selectLesson(${l.number})">
          <span class="drawer-num">${String(l.number).padStart(2, '0')}</span>
          <span class="drawer-item-main">
            <span class="drawer-item-title" lang="ja">${esc(l.title_clean)}</span>
            <span class="drawer-item-sub">${esc(goal || l.contitlet || l.contitle || '')}</span>
          </span>
          <span class="drawer-item-meta">
            ${done ? '<span class="drawer-done-badge">✓ 已学</span>' : ''}
          </span>
        </button>`;
    }).join('');
  }

  // ---------------- 切课与主渲染 ----------------
  function syncLocationHash() {
    const desired = activeStage === 'vocab'
      ? `#lesson-${currentLessonNum}`
      : `#lesson-${currentLessonNum}/${activeStage}`;
    if (window.location.hash !== desired) {
      history.replaceState(null, '', desired);
    }
  }

  function selectLesson(num, opts) {
    JapaneseTTS.stop();
    const prevNum = currentLessonNum;
    const dir = num >= prevNum ? 1 : -1;
    currentLessonNum = num;
    vocabFilterPos = 'ALL';
    vocabBlindMode = false;
    vocabUnlearnedOnly = false;
    dialogueTab = 'basic';
    if (!opts || !opts.keepStage) {
      activeStage = (opts && opts.stage) ? opts.stage : 'vocab';
    }
    particleQuizState = null;
    orderQuizState = null;
    flashcardState = null;

    if (!opts || !opts.skipHash) {
      window.location.hash = activeStage === 'vocab'
        ? `#lesson-${num}`
        : `#lesson-${num}/${activeStage}`;
    }
    closeDrawer();
    updateCourseProgressUI();
    renderDrawerList();
    renderLesson(num);
    if (window.AppMotion && prevNum !== num) {
      const root = document.getElementById('lesson_content_root');
      if (root) {
        window.AppMotion.enterDirectional(root, dir, { distance: 64, scale: 0.982, duration: 760 });
      }
    }
    saveResume({ lesson: num, stage: activeStage, y: 0 });
    if (!opts || opts.scrollTop !== false) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function syncStageIndicator(instant) {
    const nav = document.querySelector('.stage-nav');
    const indicator = document.getElementById('stage_indicator');
    const activeTab = nav?.querySelector('.stage-tab.is-active');
    if (!nav || !indicator || !activeTab) return;

    const navRect = nav.getBoundingClientRect();
    const tabRect = activeTab.getBoundingClientRect();
    if (tabRect.width <= 0) return;

    if (instant) indicator.classList.add('no-anim');
    indicator.style.width = `${tabRect.width}px`;
    indicator.style.transform = `translateX(${tabRect.left - navRect.left}px)`;
    indicator.classList.add('is-ready');
    if (instant) {
      // 强制回流以保证下次切换时平滑滑行
      void indicator.offsetWidth;
      indicator.classList.remove('no-anim');
    }
  }

  function syncStageBarDOM(num) {
    const doneStages = new Set(getDoneStages(num));
    document.querySelectorAll('.stage-nav .stage-tab').forEach(tab => {
      const key = tab.getAttribute('data-stage');
      const st = STAGES.find(s => s.key === key);
      const isActive = activeStage === key;
      const isVisited = doneStages.has(key);
      tab.classList.toggle('is-active', isActive);
      tab.classList.toggle('is-visited', isVisited);
      const numEl = tab.querySelector('.stage-num');
      if (numEl && st) numEl.textContent = (isVisited && !isActive) ? '✓' : st.num;
    });

    const paceBtn = document.querySelector('.pace-mode-btn');
    if (paceBtn) {
      paceBtn.setAttribute('aria-pressed', paceMode === 'full' ? 'true' : 'false');
      paceBtn.title = paceMode === 'full' ? '切换单步专注' : '展开全课';
      paceBtn.textContent = paceMode === 'full' ? '单步' : '全课';
    }
    syncStageIndicator(false);
  }

  function renderLesson(num, opts) {
    const lesson = lessonsData.find(l => l.number === num);
    const root = document.getElementById('lesson_content_root');
    if (!lesson || !root) return;

    document.body.classList.remove('basic-selftest');
    const selftestExit = document.getElementById('selftest_exit');
    if (selftestExit) selftestExit.hidden = true;

    if (!opts || !opts.preserveQuiz) {
      particleQuizState = buildParticleQuizState(num);
      orderQuizState = buildOrderQuizState(num);
      flashcardState = buildFlashcardState(num);
    }

    const hasBasicc = !!(lesson.basicc && lesson.basicc.length);
    const hasApplied = !!(lesson.context_sections && lesson.context_sections.length);
    if (dialogueTab === 'basic' && !hasBasicc && hasApplied) dialogueTab = 'applied';

    const buildStagesHtml = () => STAGES.map(st => {
      const visible = paceMode === 'full' || activeStage === st.key;
      if (!visible) return '';
      let body = '';
      if (st.key === 'vocab') body = renderVocabStage(lesson, num);
      else if (st.key === 'patterns') body = renderPatternsStage(lesson, num);
      else if (st.key === 'dialogue') body = renderDialogueStage(lesson, num);
      else if (st.key === 'practice') body = renderPracticeStage(lesson, num);

      return `<section class="stage-panel" id="stage_${st.key}" data-stage="${st.key}">${body}</section>`;
    }).join('');

    const stagesHost = document.getElementById('lesson_stages_host');
    if (opts && opts.stagesOnly && renderedLessonNum === num && stagesHost) {
      stagesHost.innerHTML = buildStagesHtml();
      syncStageBarDOM(num);
      updateCourseProgressUI();
      return;
    }

    const opener = lessonOpeners[String(num)] || {};
    const done = isLessonDone(num);
    const doneStages = new Set(getDoneStages(num));

    const checkIcon = done
      ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>`
      : `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle></svg>`;
    const prevChev = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"></polyline></svg>`;
    const nextChev = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>`;

    const heroHtml = `
      <section class="lesson-hero">
        <div class="hero-top-row">
          <div class="hero-badges">
            <span class="lesson-num-pill">第 <strong>${String(lesson.number).padStart(2, '0')}</strong> 课</span>
            <button type="button" class="done-toggle-pill ${done ? 'is-done' : ''}"
                    onclick="App.toggleLessonDone(${num}, this)">
              ${checkIcon}
              <span>${done ? '已学' : '标记已学'}</span>
            </button>
          </div>
          <div class="hero-nav-btns">
            ${num > 1 ? `<button type="button" class="hero-nav-btn" title="快捷键 [" onclick="App.selectLesson(${num - 1}, { keepStage: true })">${prevChev}<span>上一课</span></button>` : ''}
            ${num > 1 && num < 48 ? `<span class="hero-nav-sep" aria-hidden="true"></span>` : ''}
            ${num < 48 ? `<button type="button" class="hero-nav-btn" title="快捷键 ]" onclick="App.selectLesson(${num + 1}, { keepStage: true })"><span>下一课</span>${nextChev}</button>` : ''}
          </div>
        </div>
        <h1 class="chapter-title jp-text" lang="ja">${lesson.title_ruby || esc(lesson.title_clean)}</h1>
        <div class="chapter-romaji">${esc(romajiForLessonTitle(lesson))}</div>
        ${opener.takeaway ? `
          <div class="lesson-goal">
            <span class="goal-badge">目标</span>
            <p class="goal-text">${esc(opener.takeaway)}</p>
          </div>
        ` : ''}
      </section>
    `;

    const stepperHtml = `
      <div class="stage-bar-wrap">
        <nav class="stage-nav has-indicator" aria-label="学习步骤">
          ${STAGES.map(st => {
            const isActive = activeStage === st.key;
            const isVisited = doneStages.has(st.key);
            return `
              <button type="button"
                      class="stage-tab ${isActive ? 'is-active' : ''} ${isVisited ? 'is-visited' : ''}"
                      data-stage="${st.key}"
                      onclick="App.switchStage('${st.key}')">
                <span class="stage-num">${isVisited && !isActive ? '✓' : st.num}</span>
                <span class="stage-label-full">${st.label}</span>
                <span class="stage-label-short">${st.short}</span>
              </button>
            `;
          }).join('')}
          <span class="stage-indicator" id="stage_indicator" aria-hidden="true"></span>
        </nav>
        <button type="button" class="pace-mode-btn" onclick="App.togglePaceMode()"
                aria-pressed="${paceMode === 'full' ? 'true' : 'false'}"
                title="${paceMode === 'full' ? '切换单步专注' : '展开全课'}">
          ${paceMode === 'full' ? '单步' : '全课'}
        </button>
      </div>
    `;

    root.innerHTML = heroHtml + stepperHtml + `<div id="lesson_stages_host">${buildStagesHtml()}</div>`;
    renderedLessonNum = num;
    document.title = `第 ${num} 课 ${lesson.title_clean} · 新标日日语精学读本`;
    updateCourseProgressUI();
    requestAnimationFrame(() => syncStageIndicator(true));
  }

  function switchStage(stageKey, opts) {
    JapaneseTTS.stop();
    const prevStage = activeStage;
    const prevIdx = STAGES.findIndex(s => s.key === prevStage);
    const nextIdx = STAGES.findIndex(s => s.key === stageKey);
    const dir = (prevIdx !== -1 && nextIdx !== -1 && nextIdx < prevIdx) ? -1 : 1;

    markStageDone(currentLessonNum, activeStage);
    activeStage = stageKey;
    if (!opts || !opts.skipHash) syncLocationHash();
    saveResume({ lesson: currentLessonNum, stage: stageKey, y: 0 });
    renderLesson(currentLessonNum, { preserveQuiz: true, stagesOnly: true });

    if (paceMode === 'full') {
      const el = document.getElementById(`stage_${stageKey}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      const panel = document.getElementById(`stage_${stageKey}`);
      if (panel && window.AppMotion && prevStage !== stageKey) {
        window.AppMotion.enterDirectional(panel, dir, { distance: 58, scale: 0.984, duration: 680 });
      }
      if (!opts || opts.scrollTop !== false) {
        const bar = document.querySelector('.stage-bar-wrap');
        if (bar) {
          const top = bar.getBoundingClientRect().top + window.scrollY - 72;
          if (window.scrollY > top) window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        }
      }
    }
  }

  function togglePaceMode() {
    paceMode = paceMode === 'paced' ? 'full' : 'paced';
    localStorage.setItem('xbr_pace_mode', paceMode);
    renderLesson(currentLessonNum, { preserveQuiz: true, stagesOnly: true });
    const host = document.getElementById('lesson_stages_host');
    if (host && window.AppMotion) {
      window.AppMotion.enterDirectional(host, 1, { axis: 'Y', distance: 26, scale: 0.99, duration: 620 });
    }
  }

  // ---------------- Stage 1: 词汇预热 ----------------
  function posCategoryFor(pos) {
    if (pos === '名' || pos === '专' || pos === '数') return { key: 'noun', label: '名词/数词' };
    if (pos === '动') return { key: 'verb', label: '动词' };
    if (pos === '形') return { key: 'adj', label: '形容词' };
    if (pos === '代' || pos === '副') return { key: 'adv', label: '代词/副词' };
    return { key: 'other', label: '寒暄/其他' };
  }

  function renderVocabStage(lesson, num) {
    const words = lesson.words || [];
    const knownSet = getKnownWords(num);
    const knownCount = words.filter(w => knownSet.has(w.word_clean)).length;

    const availableCats = new Map();
    words.forEach(w => {
      const c = posCategoryFor(w.pos);
      availableCats.set(c.key, c.label);
    });

    const byPos = vocabFilterPos === 'ALL'
      ? words
      : words.filter(w => posCategoryFor(w.pos).key === vocabFilterPos);
    const filtered = vocabUnlearnedOnly
      ? byPos.filter(w => !knownSet.has(w.word_clean))
      : byPos;

    const catPills = [
      { key: 'ALL', label: `全部 (${words.length})` },
      ...[...availableCats.entries()].map(([key, label]) => ({
        key,
        label: `${label} (${words.filter(w => posCategoryFor(w.pos).key === key).length})`
      }))
    ];

    return `
      <div class="stage-card">
        <div class="stage-head">
          <h2 class="stage-title">核心词汇</h2>
          <div class="vocab-mastery-pill">
            已认识 <strong>${knownCount}</strong> / ${words.length} 词
          </div>
        </div>

        <div class="vocab-toolbar">
          <div class="filter-pills" role="tablist" aria-label="词性筛选">
            ${catPills.map(p => `
              <button type="button" class="filter-pill ${vocabFilterPos === p.key ? 'is-active' : ''}"
                      onclick="App.setVocabFilter('${p.key}')">${esc(p.label)}</button>
            `).join('')}
          </div>
          <div class="toolbar-actions">
            <button type="button" id="vocab_unlearned_btn"
                    class="action-chip ${vocabUnlearnedOnly ? 'is-active' : ''}"
                    ${knownCount === 0 && !vocabUnlearnedOnly ? 'hidden' : ''}
                    onclick="App.toggleVocabUnlearned()">
              只看未熟 (${words.length - knownCount})
            </button>
            <button type="button" class="action-chip ${vocabBlindMode ? 'is-active' : ''}"
                    onclick="App.toggleVocabBlind()">
              ${vocabBlindMode ? '显示中文' : '遮住中文'}
            </button>
            <button type="button" class="action-chip is-primary" id="vocab_play_all_btn"
                    onclick="App.playVocabSequence()">
              ▶ 连播
            </button>
          </div>
        </div>

        ${!filtered.length && vocabUnlearnedOnly ? `
          <div class="empty-inline-note">
            当前筛选下已全部掌握 · <button type="button" class="inline-more-btn" onclick="App.toggleVocabUnlearned()">显示全部</button>
          </div>
        ` : ''}

        <div class="vocab-grid ${vocabBlindMode ? 'is-blind' : ''}" id="vocab_grid">
          ${filtered.map((w, idx) => {
            const isKnown = knownSet.has(w.word_clean);
            const pitch = formatPitch(w.pitch);
            return `
              <article class="word-card ${isKnown ? 'is-known' : ''}"
                       data-word-speech="${escapeQuotes(speechForWord(w))}"
                       onclick="App.onWordCardClick(this, event)">
                <div class="word-card-top">
                  <div class="word-jp-wrap">
                    <span class="word-jp jp-text" lang="ja">${w.word_ruby || esc(w.word_clean)}</span>
                    ${pitch ? `<span class="word-pitch" title="声调">${pitch}</span>` : ''}
                  </div>
                  <div class="word-card-btns">
                    <button type="button" class="icon-btn word-speak-btn" title="朗读" aria-label="朗读 ${esc(w.word_clean)}"
                            onclick="event.stopPropagation(); JapaneseTTS.speak('${escapeQuotes(speechForWord(w))}', this.closest('.word-card'))">
                      ${speakerIcon(14)}
                    </button>
                    <button type="button" class="word-check-btn ${isKnown ? 'is-known' : ''}"
                            title="${isKnown ? '取消已认识' : '标记为已认识'}"
                            aria-label="标记 ${esc(w.word_clean)} 已认识"
                            onclick="event.stopPropagation(); App.toggleWordKnown('${escapeQuotes(w.word_clean)}', this)">
                      ✓
                    </button>
                  </div>
                </div>
                <div class="word-zh">${esc(w.desc)}</div>
                <div class="word-meta-row">
                  <span class="word-pos-tag">${esc(w.pos || '词')}</span>
                  <span class="word-romaji">${esc(romajiForWord(w))}</span>
                </div>
              </article>
            `;
          }).join('')}
        </div>

        <div class="stage-footer-cta">
          <button type="button" class="next-stage-btn" onclick="App.completeStageAndNext('vocab', 'patterns')">
            句型精讲 →
          </button>
        </div>
      </div>
    `;
  }

  function toggleVocabUnlearned() {
    JapaneseTTS.stop();
    vocabUnlearnedOnly = !vocabUnlearnedOnly;
    renderLesson(currentLessonNum, { preserveQuiz: true, stagesOnly: true });
    if (window.AppMotion) {
      window.AppMotion.staggerVisible(document.querySelectorAll('#vocab_grid .word-card'), {
        y: 18, step: 18, maxItems: 12, duration: 580, viewportOnly: true
      });
    }
  }

  function setVocabFilter(posKey) {
    JapaneseTTS.stop();
    vocabFilterPos = posKey;
    renderLesson(currentLessonNum, { preserveQuiz: true, stagesOnly: true });
    if (window.AppMotion) {
      window.AppMotion.staggerVisible(document.querySelectorAll('#vocab_grid .word-card'), {
        y: 20, step: 18, maxItems: 12, duration: 600, viewportOnly: true
      });
    }
  }

  function toggleVocabBlind() {
    vocabBlindMode = !vocabBlindMode;
    const grid = document.getElementById('vocab_grid');
    if (grid) {
      grid.classList.toggle('is-blind', vocabBlindMode);
      grid.querySelectorAll('.word-card.is-peeked').forEach(el => el.classList.remove('is-peeked'));
    }
    renderLesson(currentLessonNum, { preserveQuiz: true, stagesOnly: true });
  }

  function onWordCardClick(card, event) {
    if (vocabBlindMode) {
      card.classList.toggle('is-peeked');
    }
    const speech = card.getAttribute('data-word-speech');
    if (speech) JapaneseTTS.speak(speech, card);
  }

  function toggleWordKnown(wordClean, btn) {
    const set = setWordKnown(currentLessonNum, wordClean, !btn.classList.contains('is-known'));
    const card = btn.closest('.word-card');
    const isKnown = set.has(wordClean);
    btn.classList.toggle('is-known', isKnown);
    if (card) card.classList.toggle('is-known', isKnown);

    const lesson = lessonsData.find(l => l.number === currentLessonNum);
    const total = (lesson && lesson.words) ? lesson.words.length : 0;
    const knownCount = lesson ? lesson.words.filter(w => set.has(w.word_clean)).length : 0;
    const pill = document.querySelector('.vocab-mastery-pill strong');
    if (pill) pill.textContent = String(knownCount);
    const unlearnedBtn = document.getElementById('vocab_unlearned_btn');
    if (unlearnedBtn) {
      unlearnedBtn.hidden = knownCount === 0 && !vocabUnlearnedOnly;
      unlearnedBtn.textContent = `只看未熟 (${total - knownCount})`;
    }
    if (vocabUnlearnedOnly && isKnown) {
      renderLesson(currentLessonNum, { preserveQuiz: true, stagesOnly: true });
    }
    if (knownCount === total && total > 0) {
      showToast('本课单词全部掌握！');
    }
  }

  function playVocabSequence() {
    const btn = document.getElementById('vocab_play_all_btn');
    if (JapaneseTTS.isSequencePlaying()) {
      JapaneseTTS.stopSequence();
      return;
    }
    const cards = Array.from(document.querySelectorAll('#vocab_grid .word-card'));
    const items = cards.map(el => ({
      text: el.getAttribute('data-word-speech'),
      el: el
    })).filter(it => it.text);
    if (!items.length) return;

    if (btn) {
      btn.textContent = '⏹ 停止连播';
      btn.classList.add('is-playing');
    }
    JapaneseTTS.speakSequence(items, {
      onStart: (idx, item) => {
        item.el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      },
      onComplete: () => {
        const b = document.getElementById('vocab_play_all_btn');
        if (b) {
          b.textContent = '▶ 连播单词';
          b.classList.remove('is-playing');
        }
      }
    });
  }

  // ---------------- Stage 2: 句型精讲 ----------------
  function findBasicExemplar(b4, idx, lessonNum) {
    const cleanJp = normalizeSentence(b4.jp_clean);
    return exemplarsData.find(e => {
      if (e.simple || e.lesson !== lessonNum) return false;
      return normalizeSentence(e.sentence_raw) === cleanJp || e.id === `l${lessonNum}_b${idx + 1}`;
    }) || null;
  }

  function renderPatternsStage(lesson, num) {
    const basicHtml = (lesson.basic4 || []).map((b4, idx) => {
      const matched = findBasicExemplar(b4, idx, num);
      const jpText = stripLeadStar(rubyForSentence(b4));
      const zhText = stripLeadStar(b4.zh);
      const romaji = stripLeadStar(romajiForSentence(b4));
      const useInline = STATE.xray && matched;

      return `
        <article class="sentence-card">
          <div class="sentence-main-row">
            <span class="sentence-idx">${idx + 1}</span>
            <div class="sentence-body">
              ${useInline
                ? GrammarDiagram.renderInline(matched, { id: `b4_inline_${num}_${idx + 1}` })
                : `<div class="sentence-jp-plain jp-text" lang="ja">${jpText}</div>`}
              <div class="sentence-romaji">${esc(romaji)}</div>
              <div class="sentence-zh" onclick="this.classList.toggle('is-peeked')">${esc(zhText)}</div>
            </div>
            <button type="button" class="icon-btn sentence-play-btn" title="朗读这句" aria-label="朗读第 ${idx + 1} 句"
                    onclick="JapaneseTTS.speak('${escapeQuotes(cleanForSentence(b4))}', this.closest('.sentence-card'))">
              ${speakerIcon(16)}
            </button>
          </div>
        </article>
      `;
    }).join('');

    const grammarHtml = renderGrammarSection(lesson, num);

    return `
      <div class="stage-card">
        <div class="stage-head">
          <h2 class="stage-title">核心例句</h2>
          <div class="toolbar-actions">
            <button type="button" class="action-chip" onclick="App.startBasicSelfTest()">
              遮住中文
            </button>
            <button type="button" class="action-chip is-primary" id="basic_play_all_btn"
                    onclick="App.playBasicSequence()">
              ▶ 连播 4 句
            </button>
          </div>
        </div>

        ${STATE.xray ? GrammarDiagram.renderLessonSymbols(num) : ''}
        ${STATE.xray ? GrammarDiagram.renderLegendChips() : ''}

        <div class="sentences-list" id="basic_sentences_list">
          ${basicHtml}
        </div>
      </div>

      ${grammarHtml}

      <div class="stage-footer-cta">
        <button type="button" class="next-stage-btn" onclick="App.completeStageAndNext('patterns', 'dialogue')">
          场景对话 →
        </button>
      </div>
    `;
  }

  function playBasicSequence() {
    const btn = document.getElementById('basic_play_all_btn');
    if (JapaneseTTS.isSequencePlaying()) {
      JapaneseTTS.stopSequence();
      return;
    }
    const lesson = lessonsData.find(l => l.number === currentLessonNum);
    if (!lesson || !lesson.basic4) return;
    const cards = Array.from(document.querySelectorAll('#basic_sentences_list .sentence-card'));
    const items = lesson.basic4.map((b4, i) => ({
      text: cleanForSentence(b4),
      el: cards[i] || null
    }));
    if (btn) {
      btn.textContent = '⏹ 停止连播';
      btn.classList.add('is-playing');
    }
    JapaneseTTS.speakSequence(items, {
      onComplete: () => {
        const b = document.getElementById('basic_play_all_btn');
        if (b) {
          b.textContent = '▶ 连播 4 句';
          b.classList.remove('is-playing');
        }
      }
    });
  }

  function startBasicSelfTest() {
    const on = !document.body.classList.contains('basic-selftest');
    document.body.classList.toggle('basic-selftest', on);
    const exit = document.getElementById('selftest_exit');
    if (exit) exit.hidden = !on;
    showToast(on ? '已遮住中文，点击任一句中文区域可偷看' : '已恢复显示中文');
  }

  function exitBasicSelfTest() {
    document.body.classList.remove('basic-selftest');
    const exit = document.getElementById('selftest_exit');
    if (exit) exit.hidden = true;
  }

  // ---------------- 2 层渐进式语法卡片 ----------------
  function deepEntriesFor(lessonNum) {
    if (!grammarDeep || !Array.isArray(grammarDeep.entries)) return [];
    return grammarDeep.entries
      .filter(e => e.lesson === lessonNum)
      .sort((a, b) => (a.order === undefined ? 99 : a.order) - (b.order === undefined ? 99 : b.order));
  }

  function renderGrammarSection(lesson, num) {
    const allDeep = deepEntriesFor(num);
    if (!allDeep.length) {
      if (!lesson.grammar || !lesson.grammar.length) return '';
      return `
        <div class="stage-card grammar-section-card">
          <div class="stage-head">
            <div>
              <h2 class="stage-title">语法要点</h2>
              <p class="stage-subtitle">共 ${lesson.grammar.length} 条 · 教材原注</p>
            </div>
          </div>
          <div class="grammar-list">
            ${lesson.grammar.map(gn => `
              <div class="grammar-legacy-item">
                <div class="gn-header">
                  <span class="gn-exp jp-text" lang="ja">${esc(gn.expression)}</span>
                  ${gn.shortexplain ? `<span class="gn-short">${esc(gn.shortexplain)}</span>` : ''}
                </div>
                <div class="gn-body">${esc(gn.explanation)}</div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }

    // 把实用语法放前面，把「认知地基」类（concept: true，如 Ø が）放到底部延伸思考，不再抢第1顺位
    const mainEntries = allDeep.filter(e => !e.concept);
    const conceptEntries = allDeep.filter(e => e.concept);

    return `
      <div class="stage-card grammar-section-card">
        <div class="stage-head">
          <h2 class="stage-title">本课语法</h2>
          <button type="button" class="action-chip" onclick="App.toggleAllGrammarCards(${num}, this)">
            展开全部
          </button>
        </div>

        <div class="grammar-list" id="gdeep_list_${num}">
          ${mainEntries.map((e, i) => renderDeepCard(e, num, i === 0)).join('')}
        </div>

        ${conceptEntries.length ? `
          <div class="concept-divider"><span>延伸思考 · 语言思维</span></div>
          <div class="grammar-list">
            ${conceptEntries.map(e => renderDeepCard(e, num, false)).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderDeepCard(e, lessonNum, openByDefault) {
    const cardId = `gdc_${e.id}`;
    const tpl = e.formula && e.formula.template ? esc(e.formula.template) : '';
    const examples = (e.examples || []).slice(0, 3);
    const essSummary = GrammarDiagram.briefText(e.essence, 18, 44);
    const hasDeepLayer = !!(
      essSummary.truncated ||
      (e.formula && e.formula.slots && e.formula.slots.length) ||
      (e.why && e.why.length) ||
      (e.key_points && e.key_points.length) ||
      (e.related_resolved && e.related_resolved.length) ||
      e.legacy
    );

    return `
      <article class="gdeep-card ${openByDefault ? 'open' : ''}" id="${cardId}" data-lesson="${lessonNum}">
        <div class="gdeep-head" role="button" tabindex="0" data-kbd-click
             aria-expanded="${openByDefault ? 'true' : 'false'}"
             onclick="App.toggleGrammarCard('${e.id}')">
          <div class="gdeep-head-main">
            <div class="gdeep-title-row">
              ${e.category ? `<span class="gdeep-cat">${esc(e.category)}</span>` : ''}
              <h3 class="gdeep-pattern jp-text" lang="ja">${esc(e.pattern)}</h3>
              ${tpl ? `<code class="gdeep-tpl-chip jp-text" lang="ja">${tpl}</code>` : ''}
            </div>
            <p class="gdeep-essence">${esc(essSummary.short)}</p>
          </div>
          <span class="gdeep-chevron" aria-hidden="true">${chevDown()}</span>
        </div>

        <div class="gdeep-body">
          ${examples.length ? renderGrammarExamples(examples, cardId) : ''}
          ${e.conjugation ? renderGrammarTableBlock(e.conjugation, '变形速查') : ''}
          ${e.contrast ? renderGrammarTableBlock(e.contrast, '对比辨析') : ''}
          ${e.pitfalls && e.pitfalls.length ? renderPitfalls(e.pitfalls) : ''}
          ${e.self_check && e.self_check.length ? renderQuiz(e) : ''}

          ${hasDeepLayer ? `
            <details class="gd-deep-drawer">
              <summary class="gd-deep-summary">原理与详注</summary>
              <div class="gd-deep-content">
                ${essSummary.truncated ? `<p class="gd-prose"><strong>核心：</strong>${md(e.essence)}</p>` : ''}
                ${e.formula && e.formula.slots && e.formula.slots.length ? renderFormulaSlots(e.formula) : ''}
                ${e.why && e.why.length ? `
                  <div class="gd-sec">
                    <div class="gd-sec-title">为什么日语这样想</div>
                    ${e.why.map(p => `<p class="gd-prose">${md(p)}</p>`).join('')}
                  </div>` : ''}
                ${e.key_points && e.key_points.length ? `
                  <div class="gd-sec">
                    <div class="gd-sec-title">注意细节</div>
                    <ul class="gd-list">${e.key_points.map(p => `<li>${md(p)}</li>`).join('')}</ul>
                  </div>` : ''}
                ${renderRelated(e)}
                ${renderLegacy(e)}
              </div>
            </details>
          ` : ''}
        </div>
      </article>
    `;
  }

  function renderGrammarExamples(examples, cardId) {
    return `
      <div class="gd-sec">
        <div class="gd-sec-title">课文例句</div>
        <div class="gd-examples-stack">
          ${examples.map((x, i) => {
            const slotId = `${cardId}_ex${i}_xray`;
            const hasXray = !!x.xid && exemplarsData.some(ex => ex.id === x.xid);
            return `
              <div class="gd-example">
                <div class="gd-ex-top">
                  <span class="gd-ex-jp jp-text" lang="ja" role="button" tabindex="0" data-kbd-click
                        onclick="JapaneseTTS.speak('${escapeQuotes(x.jp)}', this.closest('.gd-example'))">${x.jp_ruby || esc(x.jp)}</span>
                  <div class="gd-ex-tools">
                    <button type="button" class="icon-btn" title="朗读" aria-label="朗读例句"
                            onclick="JapaneseTTS.speak('${escapeQuotes(x.jp)}', this.closest('.gd-example'))">${speakerIcon(14)}</button>
                    ${hasXray ? `
                      <button type="button" class="mini-pill-btn" aria-expanded="false" aria-controls="${slotId}"
                              onclick="App.toggleInlineSlot('${slotId}', '${esc(x.xid)}', false, this)">词块</button>
                    ` : ''}
                  </div>
                </div>
                <div class="gd-ex-sub">
                  <span class="gd-ex-zh">${esc(x.zh)}</span>
                  ${x.src ? `<span class="gd-ex-src">${esc(x.src)}</span>` : ''}
                </div>
                ${x.romaji ? `<div class="gd-ex-rm">${esc(x.romaji)}</div>` : ''}
                ${hasXray ? `<div class="inline-xray-slot" id="${slotId}" hidden></div>` : ''}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function renderGrammarTableBlock(spec, fallbackTitle) {
    if (!spec || !spec.rows || !spec.rows.length) return '';
    const cols = spec.cols || [];
    return `
      <div class="gd-sec">
        <div class="gd-sec-title">${esc(spec.title || fallbackTitle)}</div>
        <div class="gd-table-wrap">
          <table class="gd-table">
            ${cols.length ? `<thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>` : ''}
            <tbody>
              ${spec.rows.map(r => `<tr>${r.map((cell, ci) =>
                `<${ci === 0 ? 'th scope="row"' : 'td'}>${md(cell)}</${ci === 0 ? 'th' : 'td'}>`
              ).join('')}</tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${spec.note ? `<div class="gd-note">${md(spec.note)}</div>` : ''}
      </div>
    `;
  }

  function renderFormulaSlots(f) {
    return `
      <div class="gd-sec">
        <div class="gd-sec-title">成分拆解</div>
        <div class="gd-table-wrap">
          <table class="gd-table">
            <thead><tr><th>成分</th><th>角色</th><th>说明</th></tr></thead>
            <tbody>
              ${f.slots.map(s => `
                <tr>
                  <th scope="row" class="jp-text">${esc(s.t)}</th>
                  <td>${esc(s.r)}</td>
                  <td>${md(s.n)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /** 剥离例句首尾的括号语境备注（如“（想说‘面包或粥’）”），避免备注也被红绿染色和画删除线。 */
  function extractPitfallNotes(raw) {
    let s = String(raw || '').trim();
    let lead = '';
    let trail = '';
    const mLead = s.match(/^([（(][^）)]+[）)])\s*(.+)$/);
    if (mLead) {
      lead = mLead[1];
      s = mLead[2].trim();
    }
    const mTrail = s.match(/^(.+?)\s*([（(][^）)]+[）)])[。.]?$/);
    if (mTrail && mTrail[1].trim()) {
      trail = mTrail[2];
      s = mTrail[1].trim();
    }
    return { lead, core: s, trail };
  }

  /** 字符级最长公共子序列（LCS）最小差异对比：只高亮红/绿差异片段，相同部分保持原色。 */
  function renderPitfallDiffPair(wrongRaw, rightRaw) {
    let wParts = extractPitfallNotes(wrongRaw);
    let rParts = extractPitfallNotes(rightRaw);
    // 若剥掉括号后两句完全一样（差异本身就在括号读音里，如 なに vs なん），保留原串对比
    if (wParts.core === rParts.core && (wParts.trail || rParts.trail)) {
      wParts = { lead: '', core: String(wrongRaw || '').trim(), trail: '' };
      rParts = { lead: '', core: String(rightRaw || '').trim(), trail: '' };
    }

    const a = Array.from(wParts.core);
    const b = Array.from(rParts.core);
    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

    const lcsLen = dp[0][0];
    const minLen = Math.min(m, n) || 1;
    // 若两句几乎不是同一句式的最小对比（如解释性文字），不做碎字符高亮，保持正文原色
    if (lcsLen / minLen < 0.35) {
      return {
        wrongHtml: `${wParts.lead ? `<span class="pit-ctx">${esc(wParts.lead)}</span>` : ''}${esc(wParts.core)}${wParts.trail ? `<span class="pit-ctx">${esc(wParts.trail)}</span>` : ''}`,
        rightHtml: `${rParts.lead ? `<span class="pit-ctx">${esc(rParts.lead)}</span>` : ''}${esc(rParts.core)}${rParts.trail ? `<span class="pit-ctx">${esc(rParts.trail)}</span>` : ''}`
      };
    }

    const wOps = [];
    const rOps = [];
    const pushOp = (list, type, ch) => {
      if (list.length && list[list.length - 1].type === type) {
        list[list.length - 1].text += ch;
      } else {
        list.push({ type, text: ch });
      }
    };

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        pushOp(wOps, 'eq', a[i]);
        pushOp(rOps, 'eq', b[j]);
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        pushOp(wOps, 'del', a[i++]);
      } else {
        pushOp(rOps, 'ins', b[j++]);
      }
    }
    while (i < m) pushOp(wOps, 'del', a[i++]);
    while (j < n) pushOp(rOps, 'ins', b[j++]);

    const wCoreHtml = wOps.map(op =>
      op.type === 'del' ? `<del class="pit-del">${esc(op.text)}</del>` : esc(op.text)
    ).join('');
    const rCoreHtml = rOps.map(op =>
      op.type === 'ins' ? `<ins class="pit-ins">${esc(op.text)}</ins>` : esc(op.text)
    ).join('');

    return {
      wrongHtml: `${wParts.lead ? `<span class="pit-ctx">${esc(wParts.lead)}</span>` : ''}${wCoreHtml}${wParts.trail ? `<span class="pit-ctx">${esc(wParts.trail)}</span>` : ''}`,
      rightHtml: `${rParts.lead ? `<span class="pit-ctx">${esc(rParts.lead)}</span>` : ''}${rCoreHtml}${rParts.trail ? `<span class="pit-ctx">${esc(rParts.trail)}</span>` : ''}`
    };
  }

  function renderPitfalls(pitfalls) {
    return `
      <div class="gd-sec">
        <div class="gd-sec-title">避坑</div>
        <div class="gd-pitfalls-grid">
          ${pitfalls.map(p => {
            const whyBrief = p.why ? GrammarDiagram.briefText(p.why, 12, 36) : null;
            const diff = renderPitfallDiffPair(p.wrong, p.right);
            return `
              <div class="gd-pitfall">
                <div class="gd-pit-compare">
                  <span class="gd-pit-line jp-text" lang="ja"><span class="pit-mark is-wrong" aria-hidden="true">✗</span>${diff.wrongHtml}</span>
                  <span class="gd-pit-line jp-text" lang="ja"><span class="pit-mark is-right" aria-hidden="true">✓</span>${diff.rightHtml}</span>
                </div>
                ${whyBrief ? `
                  <div class="gd-pit-why">
                    <span>${esc(whyBrief.short)}</span>
                    ${whyBrief.truncated ? `
                      <button type="button" class="inline-more-btn" data-label="详注" onclick="GrammarDiagram.toggleFull(this)">详注</button>
                      <div class="detail-full-text" hidden>${md(p.why)}</div>
                    ` : ''}
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function renderQuiz(e) {
    const qs = e.self_check || [];
    const as = e.answers || [];
    return `
      <div class="gd-sec">
        <div class="gd-sec-title">快速自检</div>
        ${qs.map((q, i) => `
          <div class="gd-quiz" id="${e.id}_q${i}">
            <button type="button" class="gd-q" aria-expanded="false" onclick="App.toggleQuiz('${e.id}_q${i}')">
              <span class="gd-q-num">Q${i + 1}</span>
              <span>${md(q)}</span>
            </button>
            ${as[i] ? `<div class="gd-a">${md(as[i])}</div>` : ''}
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderRelated(e) {
    const rel = e.related_resolved || [];
    if (!rel.length) return '';
    return `
      <div class="gd-related">
        <span class="gd-related-label">关联语法</span>
        ${rel.map(r => r.pending
          ? `<span class="gd-rel-chip pending">${esc(r.label)}</span>`
          : `<button type="button" class="gd-rel-chip" onclick="App.gotoGrammar('${esc(r.id)}')">${esc(r.label)} · 第${r.lesson}课</button>`
        ).join('')}
      </div>
    `;
  }

  function renderLegacy(e) {
    if (!e.legacy) return '';
    return `<div class="gd-legacy-box"><strong>教材原注：</strong>${esc(e.legacy)}</div>`;
  }

  function toggleGrammarCard(id, forceOpen) {
    const card = document.getElementById('gdc_' + id);
    if (!card) return false;
    const wasOpen = card.classList.contains('open');
    const open = (forceOpen === undefined) ? !wasOpen : !!forceOpen;
    if (open === wasOpen) return open;
    card.classList.toggle('open', open);
    card.querySelector('.gdeep-head')?.setAttribute('aria-expanded', open ? 'true' : 'false');
    const body = card.querySelector('.gdeep-body');
    if (body && window.AppMotion) {
      if (open) window.AppMotion.expand(body, { useHidden: false, duration: 640, offsetY: -18 });
      else window.AppMotion.collapse(body, { useHidden: false, duration: 420, offsetY: -12 });
    }
    return open;
  }

  function toggleAllGrammarCards(lessonNum, btn) {
    const list = document.getElementById('gdeep_list_' + lessonNum);
    if (!list) return;
    const cards = Array.from(list.querySelectorAll('.gdeep-card'));
    const allOpen = cards.length && cards.every(c => c.classList.contains('open'));
    const targetOpen = !allOpen;
    cards.forEach((c, idx) => {
      const already = c.classList.contains('open');
      if (already === targetOpen) return;
      c.classList.toggle('open', targetOpen);
      c.querySelector('.gdeep-head')?.setAttribute('aria-expanded', targetOpen ? 'true' : 'false');
      const body = c.querySelector('.gdeep-body');
      if (body && window.AppMotion) {
        if (targetOpen) window.AppMotion.expand(body, { useHidden: false, duration: Math.min(720, 560 + idx * 35), offsetY: -16 });
        else window.AppMotion.collapse(body, { useHidden: false, duration: 400, offsetY: -10 });
      }
    });
    if (btn) btn.textContent = allOpen ? '展开全部' : '收起全部';
  }

  function toggleQuiz(qid) {
    const el = document.getElementById(qid);
    if (!el) return;
    const open = el.classList.toggle('open');
    el.querySelector('.gd-q')?.setAttribute('aria-expanded', open ? 'true' : 'false');
    const ans = el.querySelector('.gd-a');
    if (ans && window.AppMotion) {
      if (open) window.AppMotion.expand(ans, { useHidden: false, duration: 540, offsetY: -12 });
      else window.AppMotion.collapse(ans, { useHidden: false, duration: 360, offsetY: -8 });
    }
  }

  function gotoGrammar(id) {
    const entry = grammarDeepIndex[id];
    if (!entry) {
      showToast('该条目暂未收录');
      return;
    }
    const reveal = () => {
      activeStage = 'patterns';
      renderLesson(currentLessonNum, { preserveQuiz: true });
      toggleGrammarCard(id, true);
      const el = document.getElementById('gdc_' + id);
      if (el) {
        setTimeout(() => {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.classList.add('flash');
          setTimeout(() => el.classList.remove('flash'), 1400);
        }, 60);
      }
    };
    if (entry.lesson !== currentLessonNum) {
      selectLesson(entry.lesson, { scrollTop: false });
      setTimeout(reveal, 80);
    } else {
      reveal();
    }
  }

  function toggleInlineSlot(slotId, xid, simple, btn) {
    const slot = document.getElementById(slotId);
    if (!slot) return;
    const willOpen = btn ? !btn.classList.contains('is-active') : slot.hidden;
    if (btn) {
      btn.classList.toggle('is-active', willOpen);
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    }
    if (willOpen && !slot.firstElementChild) {
      const ex = exemplarsData.find(e => e.id === xid);
      if (ex) {
        slot.innerHTML = GrammarDiagram.renderInline(ex, { id: `${slotId}_dg`, simple: !!simple });
      }
    }
    if (window.AppMotion) {
      if (willOpen) window.AppMotion.expand(slot, { duration: 580, offsetY: -14 });
      else window.AppMotion.collapse(slot, { duration: 400, offsetY: -10 });
    } else {
      slot.hidden = !willOpen;
    }
  }

  // ---------------- Stage 3: 场景对话 ----------------
  function findSimpleExemplar(lessonNum, id, jpClean) {
    if (!exemplarsData.length) return null;
    const byId = exemplarsData.find(e => e.simple && e.id === id);
    if (byId) return byId;
    const target = normalizeSentence(jpClean);
    if (!target) return null;
    return exemplarsData.find(e => e.simple && e.lesson === lessonNum && normalizeSentence(e.sentence_raw) === target) || null;
  }

  function renderDialogueStage(lesson, num) {
    const hasBasicc = !!(lesson.basicc && lesson.basicc.length);
    const hasApplied = !!(lesson.context_sections && lesson.context_sections.length);
    const sceneTitle = [lesson.contitle, lesson.contitlet].filter(Boolean).join(' · ');

    if (!hasBasicc && !hasApplied) {
      return `
        <div class="stage-card">
          <p class="empty-sub">本课暂无对话文本。</p>
          <div class="stage-footer-cta">
            <button type="button" class="next-stage-btn" onclick="App.completeStageAndNext('dialogue', 'practice')">
              前往「闯关小测」 →
            </button>
          </div>
        </div>
      `;
    }

    const tabsHtml = (hasBasicc && hasApplied) ? `
      <div class="sub-tabs" role="tablist">
        <button type="button" class="sub-tab ${dialogueTab === 'basic' ? 'is-active' : ''}"
                onclick="App.setDialogueTab('basic')">
          基础会话（${lesson.basicc.length} 句）
        </button>
        <button type="button" class="sub-tab ${dialogueTab === 'applied' ? 'is-active' : ''}"
                onclick="App.setDialogueTab('applied')">
          应用课文${sceneTitle ? ` · ${esc(lesson.contitlet || lesson.contitle)}` : ''}
        </button>
      </div>
    ` : '';

    const contentHtml = dialogueTab === 'basic' && hasBasicc
      ? renderBasicDialogues(lesson.basicc, num)
      : renderAppliedStory(lesson.context_sections || [], num, sceneTitle);

    return `
      <div class="stage-card">
        <div class="stage-head">
          <h2 class="stage-title">场景对话</h2>
        </div>
        ${tabsHtml}
        <div class="dialogue-stage-body">${contentHtml}</div>
        <div class="stage-footer-cta">
          <button type="button" class="next-stage-btn" onclick="App.completeStageAndNext('dialogue', 'practice')">
            闯关小测 →
          </button>
        </div>
      </div>
    `;
  }

  function setDialogueTab(tab) {
    if (dialogueTab === tab) return;
    JapaneseTTS.stop();
    const dir = tab === 'applied' ? 1 : -1;
    dialogueTab = tab;
    renderLesson(currentLessonNum, { preserveQuiz: true, stagesOnly: true });
    const body = document.querySelector('#stage_dialogue .dialogue-stage-body');
    if (body && window.AppMotion) {
      window.AppMotion.enterDirectional(body, dir, { distance: 46, scale: 0.988, duration: 640 });
    }
  }

  function renderDialogueRow(item, simpleEx, slotId, numKey) {
    const cleanSpeech = cleanForSentence(item);
    const speaker = item.speaker || '•';
    const zh = cleanDialogueZh(item.zh);
    return `
      <div class="dialogue-row" data-speech="${escapeQuotes(cleanSpeech)}">
        <div class="speaker-avatar" lang="ja">${esc(speaker)}</div>
        <div class="dialogue-bubble">
          <div class="dlg-top-line">
            <span class="dlg-jp jp-text" lang="ja" role="button" tabindex="0" data-kbd-click
                  onclick="JapaneseTTS.speak('${escapeQuotes(cleanSpeech)}', this.closest('.dialogue-row'))">
              ${rubyForSentence(item)}
            </span>
            <div class="dlg-row-tools">
              <button type="button" class="icon-btn" title="朗读" aria-label="朗读这句"
                      onclick="JapaneseTTS.speak('${escapeQuotes(cleanSpeech)}', this.closest('.dialogue-row'))">
                ${speakerIcon(14)}
              </button>
              ${simpleEx ? `
                <button type="button" class="mini-pill-btn" aria-expanded="false" aria-controls="${slotId}"
                        onclick="App.toggleInlineSlot('${slotId}', '${esc(simpleEx.id)}', true, this)">
                  词块
                </button>
              ` : ''}
            </div>
          </div>
          <div class="dlg-romaji">${esc(romajiForSentence(item))}</div>
          <div class="dlg-zh">${esc(zh)}</div>
          ${simpleEx ? `<div class="inline-xray-slot" id="${slotId}" hidden></div>` : ''}
        </div>
      </div>
    `;
  }

  function renderBasicDialogues(basiccList, lessonNum) {
    const groups = [];
    let cur = null;
    basiccList.forEach((line, idx) => {
      const gName = line.group || '对话';
      if (!cur || cur.name !== gName) {
        cur = { name: gName, items: [] };
        groups.push(cur);
      }
      cur.items.push({ line, idx });
    });

    return groups.map((g, gi) => {
      const blockId = `dlg_basic_${lessonNum}_${gi}`;
      return `
        <div class="dialogue-section-block" id="${blockId}">
          <div class="dialogue-block-head">
            <span class="dialogue-block-title">对话 ${esc(g.name)}</span>
            <button type="button" class="action-chip is-primary play-block-btn"
                    onclick="App.playDialogueBlock('${blockId}', this)">
              ▶ 连播本段
            </button>
          </div>
          <div class="dialogue-rows">
            ${g.items.map(({ line, idx }) => {
              const simpleEx = findSimpleExemplar(lessonNum, `l${lessonNum}_c${idx + 1}`, line.jp_clean);
              const slotId = `c_slot_${lessonNum}_${idx + 1}`;
              return renderDialogueRow(line, simpleEx, slotId, idx);
            }).join('')}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderAppliedStory(sections, lessonNum, sceneTitle) {
    return sections.map((sec, secIdx) => {
      const blockId = `dlg_applied_${lessonNum}_${secIdx}`;
      let dlgNo = 0;
      const rowsHtml = sec.map(item => {
        if (item.type === 'narration') {
          return `<div class="narration-banner">${esc(item.zh)}</div>`;
        }
        dlgNo += 1;
        const simpleEx = findSimpleExemplar(lessonNum, `l${lessonNum}_x${secIdx}_${dlgNo}`, item.jp_clean);
        const slotId = `x_slot_${lessonNum}_${secIdx}_${dlgNo}`;
        return renderDialogueRow(item, simpleEx, slotId, dlgNo);
      }).join('');

      return `
        <div class="dialogue-section-block" id="${blockId}">
          <div class="dialogue-block-head">
            <span class="dialogue-block-title">场景 ${secIdx + 1}${secIdx === 0 && sceneTitle ? ` · ${esc(sceneTitle)}` : ''}</span>
            <button type="button" class="action-chip is-primary play-block-btn"
                    onclick="App.playDialogueBlock('${blockId}', this)">
              ▶ 连播本段
            </button>
          </div>
          <div class="dialogue-rows">${rowsHtml}</div>
        </div>
      `;
    }).join('');
  }

  function playDialogueBlock(blockId, btn) {
    if (JapaneseTTS.isSequencePlaying()) {
      JapaneseTTS.stopSequence();
      return;
    }
    const block = document.getElementById(blockId);
    if (!block) return;
    const rows = Array.from(block.querySelectorAll('.dialogue-row'));
    const items = rows.map(r => ({
      text: r.getAttribute('data-speech'),
      el: r
    })).filter(it => it.text);
    if (!items.length) return;

    document.querySelectorAll('.play-block-btn').forEach(b => {
      b.textContent = '▶ 连播本段';
      b.classList.remove('is-playing');
    });
    if (btn) {
      btn.textContent = '⏹ 停止连播';
      btn.classList.add('is-playing');
    }
    JapaneseTTS.speakSequence(items, {
      onStart: (idx, item) => {
        item.el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      },
      onComplete: () => {
        if (btn) {
          btn.textContent = '▶ 连播本段';
          btn.classList.remove('is-playing');
        }
      }
    });
  }

  // ---------------- Stage 4: 闯关小测（助词填空 / 语序拼句 / 中译日翻卡） ----------------
  const COMMON_PARTICLES = ['は', 'が', 'を', 'に', 'で', 'へ', 'の', 'と', 'も', 'から', 'まで', 'ので'];

  function shuffleArray(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function stripRubyForQuiz(chunk) {
    return esc(chunk.text || '');
  }

  function lookupZhForExemplar(ex, lessonNum) {
    if (ex.natural_translation) return ex.natural_translation;
    const map = sentenceZhMap.get(lessonNum);
    if (map) {
      const hit = map.get(normalizeSentence(ex.sentence_raw));
      if (hit) return hit;
    }
    return '';
  }

  function buildParticleQuizState(lessonNum) {
    const candidates = exemplarsData.filter(e => e.lesson === lessonNum && Array.isArray(e.chunks) && e.chunks.length >= 2);
    // 优先完整解析例句，再补充 simple 例句，保证最多 8 题且助词尽量多样
    const sorted = [
      ...candidates.filter(e => !e.simple),
      ...candidates.filter(e => e.simple)
    ];

    const questions = [];
    const seenRaw = new Set();
    const usedParticles = new Set();

    for (const ex of sorted) {
      if (questions.length >= 8) break;
      const key = normalizeSentence(ex.sentence_raw);
      if (seenRaw.has(key)) continue;

      const zh = lookupZhForExemplar(ex, lessonNum);
      if (!zh) continue;

      const pChunks = ex.chunks
        .map((c, idx) => ({ c, idx }))
        .filter(({ c }) => c.particle && COMMON_PARTICLES.includes(c.particle));
      if (!pChunks.length) continue;

      // 优先挑选还没考过的助词，增加题型覆盖度
      let picked = pChunks.find(({ c }) => !usedParticles.has(c.particle)) || pChunks[0];
      usedParticles.add(picked.c.particle);
      seenRaw.add(key);

      const answer = picked.c.particle;
      const distractors = shuffleArray(COMMON_PARTICLES.filter(p => p !== answer)).slice(0, 3);
      const options = shuffleArray([answer, ...distractors]);

      const beforeParts = [];
      const afterParts = [];
      ex.chunks.forEach((c, idx) => {
        if (idx < picked.idx) {
          beforeParts.push((c.text || '') + (c.particle || '') + (c.suffix || ''));
        } else if (idx === picked.idx) {
          beforeParts.push(c.text || '');
          afterParts.push(c.suffix || '');
        } else {
          afterParts.push((c.text || '') + (c.particle || '') + (c.suffix || ''));
        }
      });

      questions.push({
        id: ex.id,
        before: beforeParts.join(' '),
        after: afterParts.join(' '),
        fullJp: ex.sentence_raw,
        zh,
        answer,
        options,
        hint: GrammarDiagram.particleBrief(answer) || `此处需要助词「${answer}」。`,
        selected: null
      });
    }

    return {
      questions,
      currentIdx: 0
    };
  }

  function buildOrderQuizState(lessonNum) {
    const candidates = exemplarsData.filter(e => {
      if (e.lesson !== lessonNum || !Array.isArray(e.chunks)) return false;
      if (e.chunks.length < 3 || e.chunks.length > 6) return false;
      const body = String(e.sentence_raw || '').replace(/[。！？]\s*$/, '');
      return !body.includes('。'); // 排除两句拼在一起的长段落，单句末尾句号保留
    });
    const sorted = [
      ...candidates.filter(e => !e.simple),
      ...candidates.filter(e => e.simple)
    ];

    const questions = [];
    const seen = new Set();
    for (const ex of sorted) {
      if (questions.length >= 5) break;
      const key = normalizeSentence(ex.sentence_raw);
      if (seen.has(key)) continue;
      const zh = lookupZhForExemplar(ex, lessonNum);
      if (!zh) continue;
      seen.add(key);

      const tokens = ex.chunks.map((c, idx) => ({
        uid: idx,
        label: (c.text || '') + (c.particle || '')
      })).filter(t => t.label);
      if (tokens.length < 3) continue;

      let shuffled = shuffleArray(tokens);
      if (shuffled.map(t => t.uid).join(',') === tokens.map(t => t.uid).join(',')) {
        shuffled = tokens.slice().reverse();
      }

      questions.push({
        id: ex.id,
        zh,
        fullJp: ex.sentence_raw,
        expected: tokens.map(t => t.label).join(''),
        tokens: shuffled,
        picked: [],
        checked: null // null | true | false
      });
    }

    return {
      questions,
      currentIdx: 0
    };
  }

  function buildFlashcardState(lessonNum) {
    const les = (translationDrills && translationDrills.lessons)
      ? translationDrills.lessons[String(lessonNum)]
      : null;
    const items = (les && Array.isArray(les.items)) ? les.items.slice() : [];
    return {
      deck: items.map(it => it.id),
      itemsById: Object.fromEntries(items.map(it => [it.id, it])),
      total: items.length,
      mastered: new Set(),
      revealed: false
    };
  }

  function renderPracticeStage(lesson, num) {
    const pCount = particleQuizState ? particleQuizState.questions.length : 0;
    const oCount = orderQuizState ? orderQuizState.questions.length : 0;
    const dLes = (translationDrills && translationDrills.lessons) ? translationDrills.lessons[String(num)] : null;
    const fCount = dLes ? dLes.item_count : 0;

    if (practiceMode === 'particle' && !pCount && fCount) practiceMode = 'flashcard';

    const done = isLessonDone(num);
    const tabs = [
      { key: 'particle', label: `助词填空 (${pCount})` },
      { key: 'order', label: `语序拼句 (${oCount})` },
      { key: 'flashcard', label: `中译日翻卡 (${fCount})` }
    ];

    let bodyHtml = '';
    if (practiceMode === 'particle') bodyHtml = renderParticleQuiz();
    else if (practiceMode === 'order') bodyHtml = renderOrderQuiz();
    else bodyHtml = renderFlashcardPractice(num, dLes);

    return `
      <div class="stage-card">
        <div class="stage-head">
          <h2 class="stage-title">闯关小测</h2>
        </div>

        <div class="sub-tabs" role="tablist">
          ${tabs.map(t => `
            <button type="button" class="sub-tab ${practiceMode === t.key ? 'is-active' : ''}"
                    onclick="App.setPracticeMode('${t.key}')">${esc(t.label)}</button>
          `).join('')}
        </div>

        <div class="practice-body">${bodyHtml}</div>
      </div>

      <section class="lesson-complete-card">
        <span class="complete-label">L${String(num).padStart(2, '0')} 学习打卡</span>
        <div class="complete-actions">
          <button type="button" class="action-chip ${done ? 'is-active' : ''}"
                  onclick="App.toggleLessonDone(${num}, this)">
            ${done ? '✓ 已学' : '标记已学'}
          </button>
          ${num < 48 ? `
            <button type="button" class="next-stage-btn" onclick="App.finishAndNextLesson(${num})">
              第 ${num + 1} 课 →
            </button>
          ` : ''}
        </div>
      </section>
    `;
  }

  function refreshPracticeBody() {
    const bodyEl = document.querySelector('#stage_practice .practice-body');
    if (!bodyEl) {
      renderLesson(currentLessonNum, { preserveQuiz: true, stagesOnly: true });
      return document.querySelector('#stage_practice .practice-body');
    }
    const dLes = (translationDrills && translationDrills.lessons) ? translationDrills.lessons[String(currentLessonNum)] : null;
    if (practiceMode === 'particle') bodyEl.innerHTML = renderParticleQuiz();
    else if (practiceMode === 'order') bodyEl.innerHTML = renderOrderQuiz();
    else bodyEl.innerHTML = renderFlashcardPractice(currentLessonNum, dLes);
    return bodyEl;
  }

  function setPracticeMode(mode) {
    if (practiceMode === mode) return;
    JapaneseTTS.stop();
    const order = ['particle', 'order', 'flashcard'];
    const dir = order.indexOf(mode) >= order.indexOf(practiceMode) ? 1 : -1;
    practiceMode = mode;

    const stage = document.getElementById('stage_practice');
    const subTabs = stage ? Array.from(stage.querySelectorAll('.sub-tab')) : [];
    if (subTabs.length === 3) {
      subTabs.forEach((btn, idx) => btn.classList.toggle('is-active', order[idx] === mode));
      const bodyEl = refreshPracticeBody();
      if (bodyEl && window.AppMotion) {
        window.AppMotion.enterDirectional(bodyEl, dir, { distance: 50, scale: 0.986, duration: 640 });
      }
    } else {
      renderLesson(currentLessonNum, { preserveQuiz: true, stagesOnly: true });
    }
  }

  // ---- 模式 1：助词填空 ----
  function renderParticleQuiz() {
    if (!particleQuizState || !particleQuizState.questions.length) {
      return `<p class="empty-sub">本课暂未提取到可填空的助词题，请切换「中译日翻卡」。</p>`;
    }
    const qs = particleQuizState.questions;
    const answered = qs.filter(q => q.selected !== null).length;
    const correct = qs.filter(q => q.selected === q.answer).length;
    const q = qs[particleQuizState.currentIdx];
    const isAnswered = q.selected !== null;
    const isRight = q.selected === q.answer;

    return `
      <div class="quiz-box">
        <div class="quiz-progress-row">
          <span>第 ${particleQuizState.currentIdx + 1} / ${qs.length} 题</span>
          <span>已答 ${answered} · 答对 <strong>${correct}</strong></span>
        </div>
        <div class="quiz-prog-track">
          <div class="quiz-prog-fill" style="width:${Math.round(((particleQuizState.currentIdx + 1) / qs.length) * 100)}%"></div>
        </div>

        <div class="quiz-prompt-card">
          <div class="quiz-zh">${esc(q.zh)}</div>
          <div class="quiz-jp-blank jp-text" lang="ja">
            <span>${esc(q.before)}</span>
            <span class="blank-slot ${isAnswered ? (isRight ? 'is-right' : 'is-wrong') : ''}">
              ${isAnswered ? esc(q.answer) : '？'}
            </span>
            <span>${esc(q.after)}</span>
          </div>
        </div>

        <div class="quiz-options-grid">
          ${q.options.map((opt, oi) => {
            let cls = 'quiz-opt-btn jp-text';
            if (isAnswered) {
              if (opt === q.answer) cls += ' is-correct';
              else if (opt === q.selected) cls += ' is-wrong';
            }
            return `
              <button type="button" class="${cls}" ${isAnswered ? 'disabled' : ''}
                      onclick="App.answerParticleQuiz('${escapeQuotes(opt)}')">
                <span class="opt-key" aria-hidden="true">${oi + 1}</span>
                <span>${esc(opt)}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${isAnswered ? `
          <div class="quiz-feedback ${isRight ? 'is-right' : 'is-wrong'}">
            <div class="feedback-head">
              <strong>${isRight ? '✓ 正确' : `✗ 应填「${esc(q.answer)}」`}</strong>
              <button type="button" class="action-chip" onclick="JapaneseTTS.speak('${escapeQuotes(q.fullJp)}', this)">
                ${speakerIcon(14)} 朗读
              </button>
            </div>
            <p class="feedback-hint">${esc(q.hint)}</p>
          </div>
        ` : ''}

        ${answered === qs.length && answered > correct ? `
          <div class="quiz-round-bar">
            <span>本组完成：答对 ${correct} / ${qs.length}</span>
            <button type="button" class="pill-btn is-primary" onclick="App.retryWrongParticleQuiz()">
              只重练错题 (${qs.length - correct})
            </button>
          </div>
        ` : ''}

        <div class="quiz-nav-row">
          <button type="button" class="pill-btn" ${particleQuizState.currentIdx === 0 ? 'disabled' : ''}
                  onclick="App.stepParticleQuiz(-1)">← 上一题</button>
          <button type="button" class="pill-btn" onclick="App.resetParticleQuiz()">重新出题</button>
          ${particleQuizState.currentIdx < qs.length - 1 ? `
            <button type="button" class="pill-btn is-primary" onclick="App.stepParticleQuiz(1)">下一题 →</button>
          ` : `
            <button type="button" class="pill-btn is-primary" onclick="App.setPracticeMode('order')">试试语序拼句 →</button>
          `}
        </div>
      </div>
    `;
  }

  function answerParticleQuiz(opt) {
    const q = particleQuizState?.questions[particleQuizState.currentIdx];
    if (!q || q.selected !== null) return;
    q.selected = opt;
    const isRight = opt === q.answer;
    const bodyEl = refreshPracticeBody();
    if (bodyEl && window.AppMotion && !window.AppMotion.isReduced()) {
      const slot = bodyEl.querySelector('.blank-slot');
      const card = bodyEl.querySelector('.quiz-prompt-card');
      const feedback = bodyEl.querySelector('.quiz-feedback');
      if (isRight && slot) slot.classList.add('anim-right-settle');
      if (!isRight && card) card.classList.add('anim-wrong-shake');
      if (feedback) window.AppMotion.expand(feedback, { useHidden: false, duration: 580, offsetY: -14 });
    }
    if (isRight) JapaneseTTS.speak(q.fullJp);
  }

  function stepParticleQuiz(delta) {
    if (!particleQuizState) return;
    const next = particleQuizState.currentIdx + delta;
    if (next >= 0 && next < particleQuizState.questions.length) {
      particleQuizState.currentIdx = next;
      const bodyEl = refreshPracticeBody();
      if (bodyEl && window.AppMotion) {
        const card = bodyEl.querySelector('.quiz-prompt-card');
        const opts = bodyEl.querySelector('.quiz-options-grid');
        if (card) window.AppMotion.enterDirectional(card, delta, { distance: 46, scale: 0.988, duration: 620 });
        if (opts) window.AppMotion.enterDirectional(opts, delta, { distance: 32, scale: 0.992, duration: 660 });
      }
    }
  }

  function resetParticleQuiz() {
    particleQuizState = buildParticleQuizState(currentLessonNum);
    const bodyEl = refreshPracticeBody();
    if (bodyEl && window.AppMotion) {
      window.AppMotion.enterDirectional(bodyEl, 1, { axis: 'Y', distance: 24, scale: 0.988, duration: 600 });
    }
  }

  function retryWrongParticleQuiz() {
    if (!particleQuizState) return;
    const wrong = particleQuizState.questions
      .filter(q => q.selected !== null && q.selected !== q.answer)
      .map(q => Object.assign({}, q, {
        selected: null,
        options: shuffleArray(q.options)
      }));
    if (!wrong.length) return;
    particleQuizState = { questions: wrong, currentIdx: 0 };
    const bodyEl = refreshPracticeBody();
    if (bodyEl && window.AppMotion) {
      window.AppMotion.enterDirectional(bodyEl, 1, { axis: 'Y', distance: 24, scale: 0.988, duration: 600 });
    }
  }

  // ---- 模式 2：语序拼句 ----
  function renderOrderQuiz() {
    if (!orderQuizState || !orderQuizState.questions.length) {
      return `<p class="empty-sub">本课暂未提取到合适的拼句题，请切换「中译日翻卡」。</p>`;
    }
    const qs = orderQuizState.questions;
    const q = qs[orderQuizState.currentIdx];
    const pickedSet = new Set(q.picked);
    const pickedTokens = q.picked.map(uid => q.tokens.find(t => t.uid === uid)).filter(Boolean);
    const availableTokens = q.tokens.filter(t => !pickedSet.has(t.uid));

    return `
      <div class="quiz-box">
        <div class="quiz-progress-row">
          <span>第 ${orderQuizState.currentIdx + 1} / ${qs.length} 题</span>
        </div>
        <div class="quiz-prog-track">
          <div class="quiz-prog-fill" style="width:${Math.round(((orderQuizState.currentIdx + 1) / qs.length) * 100)}%"></div>
        </div>

        <div class="quiz-prompt-card">
          <div class="quiz-zh">${esc(q.zh)}</div>
          <div class="order-answer-tray ${q.checked === true ? 'is-right' : (q.checked === false ? 'is-wrong' : '')}">
            ${pickedTokens.length
              ? pickedTokens.map((t, i) => `
                  <button type="button" class="order-tile is-placed jp-text" lang="ja"
                          data-token-uid="${t.uid}"
                          onclick="App.unpickOrderToken(${i})">${esc(t.label)}</button>
                `).join('')
              : `<span class="tray-placeholder">…</span>`
            }
          </div>
        </div>

        <div class="order-bank">
          ${availableTokens.map(t => `
            <button type="button" class="order-tile jp-text" lang="ja"
                    data-token-uid="${t.uid}"
                    onclick="App.pickOrderToken(${t.uid})">${esc(t.label)}</button>
          `).join('')}
        </div>

        <div class="order-actions-row">
          <button type="button" class="pill-btn" onclick="App.clearOrderTokens()">清空重排</button>
          <button type="button" class="pill-btn is-primary"
                  ${pickedTokens.length !== q.tokens.length ? 'disabled' : ''}
                  onclick="App.checkOrderQuiz()">检查答案</button>
        </div>

        ${q.checked !== null ? `
          <div class="quiz-feedback ${q.checked ? 'is-right' : 'is-wrong'}">
            <div class="feedback-head">
              <strong>${q.checked ? '✓ 语序完全正确！' : '✗ 语序不太对，再看看参考句：'}</strong>
              <button type="button" class="action-chip" onclick="JapaneseTTS.speak('${escapeQuotes(q.fullJp)}', this)">
                ${speakerIcon(14)} 听标准音
              </button>
            </div>
            <p class="feedback-jp jp-text" lang="ja">${esc(q.fullJp)}</p>
          </div>
        ` : ''}

        <div class="quiz-nav-row">
          <button type="button" class="pill-btn" ${orderQuizState.currentIdx === 0 ? 'disabled' : ''}
                  onclick="App.stepOrderQuiz(-1)">← 上一题</button>
          <button type="button" class="pill-btn" onclick="App.resetOrderQuiz()">重新洗牌</button>
          ${orderQuizState.currentIdx < qs.length - 1 ? `
            <button type="button" class="pill-btn is-primary" onclick="App.stepOrderQuiz(1)">下一题 →</button>
          ` : `
            <button type="button" class="pill-btn is-primary" onclick="App.setPracticeMode('flashcard')">去中译日翻卡 →</button>
          `}
        </div>
      </div>
    `;
  }

  function pickOrderToken(uid) {
    const q = orderQuizState?.questions[orderQuizState.currentIdx];
    if (!q || q.picked.includes(uid)) return;
    const prevBody = document.querySelector('#stage_practice .practice-body');
    const firstMap = (prevBody && window.AppMotion)
      ? window.AppMotion.flipCapture(prevBody, '.order-tile[data-token-uid]', 'data-token-uid')
      : null;
    q.picked.push(uid);
    q.checked = null;
    const nextBody = refreshPracticeBody();
    if (nextBody && firstMap && window.AppMotion) {
      window.AppMotion.flipPlay(nextBody, '.order-tile[data-token-uid]', 'data-token-uid', firstMap, {
        duration: 680,
        focusKey: uid
      });
    }
  }

  function unpickOrderToken(posIdx) {
    const q = orderQuizState?.questions[orderQuizState.currentIdx];
    if (!q) return;
    const uid = q.picked[posIdx];
    const prevBody = document.querySelector('#stage_practice .practice-body');
    const firstMap = (prevBody && window.AppMotion)
      ? window.AppMotion.flipCapture(prevBody, '.order-tile[data-token-uid]', 'data-token-uid')
      : null;
    q.picked.splice(posIdx, 1);
    q.checked = null;
    const nextBody = refreshPracticeBody();
    if (nextBody && firstMap && window.AppMotion) {
      window.AppMotion.flipPlay(nextBody, '.order-tile[data-token-uid]', 'data-token-uid', firstMap, {
        duration: 680,
        focusKey: uid
      });
    }
  }

  function clearOrderTokens() {
    const q = orderQuizState?.questions[orderQuizState.currentIdx];
    if (!q) return;
    const prevBody = document.querySelector('#stage_practice .practice-body');
    const firstMap = (prevBody && window.AppMotion)
      ? window.AppMotion.flipCapture(prevBody, '.order-tile[data-token-uid]', 'data-token-uid')
      : null;
    q.picked = [];
    q.checked = null;
    const nextBody = refreshPracticeBody();
    if (nextBody && firstMap && window.AppMotion) {
      window.AppMotion.flipPlay(nextBody, '.order-tile[data-token-uid]', 'data-token-uid', firstMap, {
        duration: 660
      });
    }
  }

  function checkOrderQuiz() {
    const q = orderQuizState?.questions[orderQuizState.currentIdx];
    if (!q) return;
    const built = q.picked.map(uid => q.tokens.find(t => t.uid === uid)?.label || '').join('');
    q.checked = built === q.expected;
    const bodyEl = refreshPracticeBody();
    if (bodyEl && window.AppMotion && !window.AppMotion.isReduced()) {
      const tray = bodyEl.querySelector('.order-answer-tray');
      const feedback = bodyEl.querySelector('.quiz-feedback');
      if (tray) tray.classList.add(q.checked ? 'anim-right-settle' : 'anim-wrong-shake');
      if (feedback) window.AppMotion.expand(feedback, { useHidden: false, duration: 580, offsetY: -14 });
    }
    if (q.checked) JapaneseTTS.speak(q.fullJp);
  }

  function stepOrderQuiz(delta) {
    if (!orderQuizState) return;
    const next = orderQuizState.currentIdx + delta;
    if (next >= 0 && next < orderQuizState.questions.length) {
      orderQuizState.currentIdx = next;
      const bodyEl = refreshPracticeBody();
      if (bodyEl && window.AppMotion) {
        const card = bodyEl.querySelector('.quiz-prompt-card');
        const bank = bodyEl.querySelector('.order-bank');
        if (card) window.AppMotion.enterDirectional(card, delta, { distance: 46, scale: 0.988, duration: 620 });
        if (bank) window.AppMotion.enterDirectional(bank, delta, { distance: 32, scale: 0.992, duration: 660 });
      }
    }
  }

  function resetOrderQuiz() {
    orderQuizState = buildOrderQuizState(currentLessonNum);
    const bodyEl = refreshPracticeBody();
    if (bodyEl && window.AppMotion) {
      window.AppMotion.enterDirectional(bodyEl, 1, { axis: 'Y', distance: 24, scale: 0.988, duration: 600 });
    }
  }

  // ---- 模式 3：中译日翻卡（聚焦翻卡 + 列表视图切换） ----
  function renderFlashcardPractice(lessonNum, dLes) {
    if (!dLes || !dLes.items || !dLes.items.length) {
      return `<p class="empty-sub">本课暂无中译日练习。</p>`;
    }
    const modeSwitch = `
      <div class="flashcard-topbar">
        <span class="fc-stats">已掌握 <strong>${flashcardState.mastered.size}</strong> / ${flashcardState.total} 句</span>
        <button type="button" class="pill-btn" onclick="App.toggleFlashcardListView()">
          ${flashcardListView ? '切换翻卡模式' : '切换全部列表'}
        </button>
      </div>
    `;

    if (flashcardListView) {
      return modeSwitch + renderDrillList(dLes, lessonNum);
    }

    if (!flashcardState.deck.length) {
      return modeSwitch + `
        <div class="quiz-finish-card">
          <div class="finish-emoji" aria-hidden="true">🎉</div>
          <h3>本课 ${flashcardState.total} 句中译日全部过关！</h3>
          <p>你已经能把本课的核心中文表达全部说成地道日语。</p>
          <button type="button" class="pill-btn is-primary" onclick="App.resetFlashcards()">再刷一轮</button>
        </div>
      `;
    }

    const curId = flashcardState.deck[0];
    const item = flashcardState.itemsById[curId];
    const tierLabel = item.tier === 1 ? '热身' : (item.tier === 2 ? '进阶' : '挑战');
    const hasXray = !!item.xid && exemplarsData.some(e => e.id === item.xid);
    const slotId = `fc_slot_${lessonNum}_${item.id}`;

    return modeSwitch + `
      <div class="flashcard-deck">
        <div class="quiz-prog-track">
          <div class="quiz-prog-fill" style="width:${Math.round((flashcardState.mastered.size / flashcardState.total) * 100)}%"></div>
        </div>

        <div class="flashcard-card">
          <div class="fc-card-meta">
            <span class="fc-tier-pill tier-${item.tier}">${tierLabel}</span>
            <span class="fc-point-pill">${esc(item.point)}</span>
            <span class="fc-remain">待练 ${flashcardState.deck.length} 句</span>
          </div>

          <div class="fc-zh-prompt">${esc(item.zh)}</div>

          ${!flashcardState.revealed ? `
            <div class="fc-reveal-area">
              <button type="button" class="pill-btn is-primary fc-reveal-btn" onclick="App.revealFlashcard()">
                显示答案
              </button>
            </div>
          ` : `
            <div class="fc-answer-area">
              <div class="fc-jp-row">
                <span class="fc-jp jp-text" lang="ja" role="button" tabindex="0" data-kbd-click
                      onclick="JapaneseTTS.speak('${escapeQuotes(item.jp)}', this)">${item.jp_ruby}</span>
                <button type="button" class="icon-btn" title="朗读" aria-label="朗读答案"
                        onclick="JapaneseTTS.speak('${escapeQuotes(item.jp)}', this)">${speakerIcon(16)}</button>
                ${hasXray ? `
                  <button type="button" class="mini-pill-btn" aria-expanded="false" aria-controls="${slotId}"
                          onclick="App.toggleInlineSlot('${slotId}', '${esc(item.xid)}', true, this)">词块</button>
                ` : ''}
              </div>
              <div class="fc-romaji">${esc(item.romaji)}</div>
              ${hasXray ? `<div class="inline-xray-slot" id="${slotId}" hidden></div>` : ''}

              <div class="fc-judge-row">
                <button type="button" class="pill-btn fc-again-btn" onclick="App.judgeFlashcard(false)">
                  ↻ 没熟，稍后再练
                </button>
                <button type="button" class="pill-btn is-primary fc-good-btn" onclick="App.judgeFlashcard(true)">
                  ✓ 记住了
                </button>
              </div>
            </div>
          `}
        </div>
      </div>
    `;
  }

  function revealFlashcard() {
    if (!flashcardState) return;
    flashcardState.revealed = true;
    const curId = flashcardState.deck[0];
    const item = flashcardState.itemsById[curId];
    const bodyEl = refreshPracticeBody();
    if (bodyEl && window.AppMotion && !window.AppMotion.isReduced()) {
      const card = bodyEl.querySelector('.flashcard-card');
      const ans = bodyEl.querySelector('.fc-answer-area');
      if (card && typeof card.animate === 'function') {
        card.animate([
          { transform: 'rotateX(-5deg) translateY(5px)' },
          { transform: 'rotateX(0deg) translateY(0)' }
        ], {
          duration: 640,
          easing: window.AppMotion.EASE_VISCOUS
        });
      }
      if (ans) {
        window.AppMotion.expand(ans, { useHidden: false, duration: 600, offsetY: -18 });
      }
    }
    if (item && item.jp) JapaneseTTS.speak(item.jp);
  }

  function judgeFlashcard(known) {
    if (!flashcardState || !flashcardState.deck.length || isFlashcardAnimating) return;

    const commitAdvance = () => {
      isFlashcardAnimating = false;
      const curId = flashcardState.deck.shift();
      if (known) {
        flashcardState.mastered.add(curId);
      } else {
        // 放到队列后面，过两题再出现
        const insertAt = Math.min(2, flashcardState.deck.length);
        flashcardState.deck.splice(insertAt, 0, curId);
      }
      flashcardState.revealed = false;
      const bodyEl = refreshPracticeBody();
      if (bodyEl && window.AppMotion && !window.AppMotion.isReduced()) {
        const nextCard = bodyEl.querySelector('.flashcard-card, .quiz-finish-card');
        if (nextCard && typeof nextCard.animate === 'function') {
          nextCard.animate([
            { opacity: 0, transform: 'translateY(30px) scale(0.945) rotateX(4deg)' },
            { opacity: 1, transform: 'translateY(0) scale(1) rotateX(0deg)' }
          ], {
            duration: 680,
            easing: window.AppMotion.EASE_VISCOUS
          });
        }
      }
    };

    const curCard = document.querySelector('#stage_practice .flashcard-card');
    if (curCard && window.AppMotion && !window.AppMotion.isReduced() && typeof curCard.animate === 'function') {
      isFlashcardAnimating = true;
      const exitX = known ? 86 : -86;
      const exitRot = known ? 2.6 : -2.6;
      const anim = curCard.animate([
        { opacity: 1, transform: 'translateX(0) rotate(0deg) scale(1)' },
        { opacity: 0, transform: `translateX(${exitX}px) rotate(${exitRot}deg) scale(0.945)` }
      ], {
        duration: 280,
        easing: window.AppMotion.EASE_CLOSE,
        fill: 'forwards'
      });
      anim.onfinish = commitAdvance;
      anim.oncancel = commitAdvance;
    } else {
      commitAdvance();
    }
  }

  function resetFlashcards() {
    flashcardState = buildFlashcardState(currentLessonNum);
    const bodyEl = refreshPracticeBody();
    if (bodyEl && window.AppMotion) {
      window.AppMotion.enterDirectional(bodyEl, 1, { axis: 'Y', distance: 26, scale: 0.986, duration: 640 });
    }
  }

  function toggleFlashcardListView() {
    flashcardListView = !flashcardListView;
    const bodyEl = refreshPracticeBody();
    if (bodyEl && window.AppMotion) {
      window.AppMotion.enterDirectional(bodyEl, flashcardListView ? 1 : -1, { distance: 42, scale: 0.988, duration: 620 });
    }
  }

  function renderDrillList(les, lessonNum) {
    return `
      <div class="tdrill-list">
        ${les.items.map((item, idx) => {
          const cardId = `drill_${lessonNum}_${item.id}`;
          const slotId = `drill_slot_${lessonNum}_${idx}`;
          const hasXray = !!item.xid && exemplarsData.some(e => e.id === item.xid);
          return `
            <article class="tdrill-card" id="${cardId}">
              <div class="tdrill-q-row">
                <span class="tdrill-idx">${String(idx + 1).padStart(2, '0')}</span>
                <div class="tdrill-zh">${esc(item.zh)}</div>
                <button type="button" class="mini-pill-btn" onclick="App.toggleDrillRow('${cardId}', this)">看答案</button>
              </div>
              <div class="tdrill-answer" hidden>
                <div class="tdrill-jp-row">
                  <span class="tdrill-jp jp-text" lang="ja" onclick="JapaneseTTS.speak('${escapeQuotes(item.jp)}', this)">${item.jp_ruby}</span>
                  <button type="button" class="icon-btn" onclick="JapaneseTTS.speak('${escapeQuotes(item.jp)}', this)">${speakerIcon(14)}</button>
                  ${hasXray ? `
                    <button type="button" class="mini-pill-btn" onclick="App.toggleInlineSlot('${slotId}', '${esc(item.xid)}', true, this)">词块</button>
                  ` : ''}
                </div>
                <div class="tdrill-romaji">${esc(item.romaji)}</div>
                <div class="tdrill-meta">
                  <span class="fc-point-pill">${esc(item.point)}</span>
                  ${item.src ? `<span class="tdrill-src">${esc(item.src)}</span>` : ''}
                </div>
                ${hasXray ? `<div class="inline-xray-slot" id="${slotId}" hidden></div>` : ''}
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  function toggleDrillRow(cardId, btn) {
    const card = document.getElementById(cardId);
    const ans = card?.querySelector('.tdrill-answer');
    if (!ans) return;
    const willOpen = !card.classList.contains('is-open');
    card.classList.toggle('is-open', willOpen);
    if (btn) btn.textContent = willOpen ? '收起' : '看答案';
    if (window.AppMotion) {
      if (willOpen) window.AppMotion.expand(ans, { duration: 560, offsetY: -14 });
      else window.AppMotion.collapse(ans, { duration: 380, offsetY: -10 });
    } else {
      ans.hidden = !willOpen;
    }
  }

  // ---------------- 完成与课间切换 ----------------
  function completeStageAndNext(curStage, nextStage) {
    markStageDone(currentLessonNum, curStage);
    switchStage(nextStage);
  }

  function toggleLessonDone(num, btn) {
    const set = new Set(getCompletedLessons());
    const done = !set.has(num);
    if (done) set.add(num);
    else set.delete(num);
    writeJsonStorage(COMPLETED_KEY, [...set].sort((a, b) => a - b));
    updateCourseProgressUI();
    renderDrawerList();
    renderLesson(currentLessonNum, { preserveQuiz: true });
    showToast(done ? `第 ${num} 课已标记为已掌握` : `已取消第 ${num} 课已学标记`);
  }

  function finishAndNextLesson(num) {
    const set = new Set(getCompletedLessons());
    set.add(num);
    writeJsonStorage(COMPLETED_KEY, [...set].sort((a, b) => a - b));
    markStageDone(num, 'practice');
    if (num < 48) {
      selectLesson(num + 1);
      showToast(`第 ${num} 课已打卡，开始第 ${num + 1} 课！`);
    }
  }

  window.App = {
    init,
    showToast,
    openDrawer,
    closeDrawer,
    clearDrawerSearch,
    selectLesson,
    switchStage,
    togglePaceMode,
    setVocabFilter,
    toggleVocabBlind,
    toggleVocabUnlearned,
    onWordCardClick,
    toggleWordKnown,
    playVocabSequence,
    playBasicSequence,
    startBasicSelfTest,
    exitBasicSelfTest,
    toggleGrammarCard,
    toggleAllGrammarCards,
    toggleQuiz,
    gotoGrammar,
    toggleInlineSlot,
    setDialogueTab,
    playDialogueBlock,
    setPracticeMode,
    answerParticleQuiz,
    stepParticleQuiz,
    resetParticleQuiz,
    retryWrongParticleQuiz,
    pickOrderToken,
    unpickOrderToken,
    clearOrderTokens,
    checkOrderQuiz,
    stepOrderQuiz,
    resetOrderQuiz,
    revealFlashcard,
    judgeFlashcard,
    resetFlashcards,
    toggleFlashcardListView,
    toggleDrillRow,
    completeStageAndNext,
    toggleLessonDone,
    finishAndNextLesson
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
