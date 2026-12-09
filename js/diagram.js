/**
 * diagram.js — 轻量嵌套细线 + 符号化速记词块拆解引擎
 */

const GrammarDiagram = (function () {
  const ROLE_META = {
    topic:  { label: '话题 · 主语', short: '话题/主语' },
    target: { label: '对象 · 时空', short: '对象/时空' },
    link:   { label: '连接 · 修饰', short: '连接/修饰' },
    pred:   { label: '谓语 · 语气', short: '谓语/语气' },
    none:   { label: '句中成分',    short: '词块' }
  };

  const COLOR_TO_ROLE = {
    blue: 'topic',
    red: 'topic',
    pink: 'topic',
    orange: 'target',
    purple: 'target',
    magenta: 'target',
    indigo: 'target',
    brown: 'target',
    teal: 'link',
    cyan: 'link',
    yellow: 'link',
    green: 'pred',
    slate: 'pred'
  };

  /** 全站 26 个助词的符号化记忆锚点：符号 + 2~4字标签 + 一句话口诀 */
  const PARTICLE_SYMBOLS = {
    'は':   { sym: '◎', label: '话题',     gloss: '至于… · 读 wa' },
    'が':   { sym: '▸', label: '主语',     gloss: '谁 / 什么' },
    'を':   { sym: '→', label: '对象',     gloss: '动作作用目标' },
    'に':   { sym: '◉', label: '落点',     gloss: '时间点 / 地点 / 对象' },
    'で':   { sym: '◇', label: '场所/手段', gloss: '在哪做 / 用什么' },
    'へ':   { sym: '↗', label: '方向',     gloss: '朝向… · 读 e' },
    'の':   { sym: '─', label: '修饰',     gloss: '…的…（名词连接）' },
    'も':   { sym: '＋', label: '也',       gloss: '同类追加' },
    'と':   { sym: '＆', label: '和/同伴',  gloss: '完全列举 / 一起' },
    'から': { sym: '⊢', label: '起点/原因', gloss: '从… / 因为…' },
    'まで': { sym: '⊣', label: '终点',     gloss: '直到…' },
    'までに': { sym: '⊣', label: '期限',   gloss: '在…之前' },
    'か':   { sym: '?', label: '疑问/选择', gloss: '…吗 / A 或 B' },
    'では': { sym: '≠', label: '否定',     gloss: '不是…（书面）' },
    'じゃ': { sym: '≠', label: '否定',     gloss: '不是…（口语）' },
    'な':   { sym: '─', label: '连体',     gloss: 'な形容词 + 名词' },
    'や':   { sym: '…', label: '列举',     gloss: '…和…等' },
    'でも': { sym: '≈', label: '示例/即使', gloss: '…什么的 / 即使' },
    'より': { sym: '＞', label: '基准',    gloss: '比…' },
    'ほど': { sym: '≤', label: '程度',     gloss: '不如…（多配否定）' },
    'とか': { sym: '…', label: '口语列举', gloss: '…啦…啦' },
    'ながら': { sym: '∥', label: '同时',   gloss: '一边…一边…' },
    'ので': { sym: '∵', label: '原因',     gloss: '客观因为…' },
    'だけ': { sym: '⌈', label: '仅限',     gloss: '只…（客观数量）' },
    'しか': { sym: '⌈≠', label: '只有',    gloss: '只…（必配否定）' },
    'ばかり': { sym: '↻', label: '反复/刚', gloss: '光是 / 刚做完' }
  };

  const SUBORDINATE_PARTICLES = new Set(['から', 'ので', 'のに', 'けど', 'けれど', 'ながら']);
  const SUBORDINATE_ENDINGS = ['たら', 'ても', 'でも', '前に', '後で', '時'];

  function roleForColor(color) {
    return COLOR_TO_ROLE[color] || 'none';
  }

  function roleForChunk(chunk) {
    if (!chunk) return 'none';
    const c = (chunk.particle_color && chunk.particle_color !== 'none')
      ? chunk.particle_color
      : chunk.underline_color;
    return roleForColor(c);
  }

  function symbolForParticle(p, role) {
    if (p === 'か') {
      return role === 'link'
        ? { sym: '∨', label: '或/是否', gloss: 'A 或 B / 是否…' }
        : { sym: '?', label: '疑问', gloss: '…吗？' };
    }
    return PARTICLE_SYMBOLS[p] || null;
  }

  function particleSymbol(p, role) {
    return symbolForParticle(p, role);
  }

  function particleBrief(p, role) {
    const info = symbolForParticle(p, role);
    if (!info) return p ? `「${p}」` : '';
    return `${info.sym} ${info.label} · ${info.gloss}`;
  }

  /** 把长句精炼成 1 句核心摘要，保留完整原文用于按需展开。 */
  function briefText(str, minLen = 18, maxLen = 48) {
    const raw = String(str || '').trim()
      .replace(/^【[^】]+】\s*/, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1');
    if (!raw) return { short: '', truncated: false, full: '' };
    if (raw.length <= maxLen) return { short: raw, truncated: false, full: raw };

    const parts = raw.split(/(?<=[。！？])/).map(s => s.trim()).filter(Boolean);
    let out = '';
    for (const part of parts) {
      if (!out) {
        out = part;
      } else if (out.length < minLen || (out.length + part.length <= maxLen)) {
        out += part;
      } else {
        break;
      }
      if (out.length >= minLen && out.length >= maxLen) break;
    }

    if (out.length > maxLen + 14) {
      const cutSeps = ['——', '；', '：', '，'];
      for (const sep of cutSeps) {
        const idx = out.indexOf(sep);
        if (idx >= minLen && idx <= maxLen + 4) {
          out = out.slice(0, idx) + (sep === '，' ? '…' : '');
          break;
        }
      }
      if (out.length > maxLen + 14) {
        out = out.slice(0, maxLen).replace(/[，、；：]+$/, '') + '…';
      }
    }

    return {
      short: out,
      truncated: out !== raw && out.length < raw.length,
      full: raw
    };
  }

  /** 把学术化词性标签转成学习者一眼能懂的白话标签。 */
  function humanizePos(sub) {
    const s = String(sub || '').trim();
    if (!s) return '';
    const exact = {
      '断定助动词': '断定',
      '存在・无意志・否定': '否定',
      '动词・礼貌体': '礼貌体',
      '疑问终助词': '疑问',
      '终助词': '语气',
      '补助动词・命令形': '请求',
      '补助动词：て いる＝动作正在进行': '正在进行',
      '补助动词：て いる＝结果状态': '状态'
    };
    if (exact[s]) return exact[s];
    if (s.includes('て形词干')) return 'て形';
    if (s.includes('て形（浊音便）')) return 'て形';
    if (s.includes('ます形')) return 'ます形';
    if (s.includes('补助动词：て いる')) return '正在进行/状态';
    if (s.includes('推量（でしょう）')) return '推测';
    if (s.startsWith('固定搭配（') && s.endsWith('）')) {
      return s.slice(5, -1);
    }
    return s;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatInlineNote(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/^【核心语法心法】\s*/, '')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\n/g, '<br>');
  }

  function renderLegendChips() {
    return `
      <div class="role-legend" aria-label="句子成分符号说明">
        <span class="role-legend-item"><i class="role-dot role-topic"></i>◎ 话题/主语</span>
        <span class="role-legend-item"><i class="role-dot role-target"></i>→ 对象/时空</span>
        <span class="role-legend-item"><i class="role-dot role-link"></i>─ 连接/修饰</span>
        <span class="role-legend-item"><i class="role-dot role-pred"></i>✓ 谓语/语气</span>
      </div>
    `;
  }

  /**
   * 提炼本课实际出现的助词符号速记条（从本课完整例句提取去重）。
   */
  function renderLessonSymbols(lessonNum) {
    const list = (window.exemplarsData || []).filter(e => !e.simple && e.lesson === lessonNum);
    if (!list.length) return '';
    const seen = new Map(); // key(p:role) -> { p, role }
    for (const ex of list) {
      for (const ch of (ex.chunks || [])) {
        if (ch.particle && PARTICLE_SYMBOLS[ch.particle]) {
          const r = ch.particle_color && ch.particle_color !== 'none'
            ? roleForColor(ch.particle_color)
            : roleForChunk(ch);
          const key = ch.particle === 'か' ? `${ch.particle}:${r}` : ch.particle;
          if (!seen.has(key)) seen.set(key, { p: ch.particle, role: r });
        }
        for (const u of (ch.jp_units || [])) {
          if (u.type === 'box' && u.particle && PARTICLE_SYMBOLS[u.particle]) {
            if (!seen.has(u.particle)) seen.set(u.particle, { p: u.particle, role: roleForColor(u.color) });
          }
        }
      }
    }
    if (!seen.size) return '';
    const items = [...seen.values()].slice(0, 8).map(({ p, role }) => {
      const info = symbolForParticle(p, role);
      return `
        <span class="sym-item">
          <span class="p-box role-${role}">${esc(p)}</span>
          <span class="p-sym">${esc(info.sym)}</span>
          <strong class="sym-label">${esc(info.label)}</strong>
          <span class="sym-gloss">${esc(info.gloss)}</span>
        </span>
      `;
    }).join('');
    return `
      <div class="lesson-sym-strip" aria-label="本课助词符号速记">
        <div class="sym-strip-head">本课符号速记</div>
        <div class="sym-strip-grid">${items}</div>
      </div>
    `;
  }

  function renderUnitItem(u) {
    if (u.type === 'box') {
      const innerRole = roleForColor(u.color);
      return `<span class="p-box role-${innerRole} is-inner">${esc(u.particle)}</span>`;
    }
    return u.kana ? `<ruby>${esc(u.kanji)}<rt>${esc(u.kana)}</rt></ruby>` : esc(u.kanji);
  }

  function buildChunkJpHtml(chunk, plainInspectorMode) {
    if (chunk.jp_units && chunk.jp_units.length) {
      let lastBoxIdx = -1;
      for (let i = chunk.jp_units.length - 1; i >= 0; i--) {
        if (chunk.jp_units[i].type === 'box') {
          lastBoxIdx = i;
          break;
        }
      }
      if (!plainInspectorMode && lastBoxIdx >= 0 && lastBoxIdx < chunk.jp_units.length - 1) {
        const innerRole = roleForColor(chunk.jp_units[lastBoxIdx].color) || 'link';
        const modHtml = chunk.jp_units.slice(0, lastBoxIdx + 1).map(renderUnitItem).join('');
        const headHtml = chunk.jp_units.slice(lastBoxIdx + 1).map(renderUnitItem).join('');
        return `<span class="u-inner-mod role-${innerRole}">${modHtml}</span>${headHtml}`;
      }
      return chunk.jp_units.map(renderUnitItem).join('');
    }
    if (chunk.ruby_parts && chunk.ruby_parts.length) {
      return chunk.ruby_parts.map(p =>
        p.kana ? `<ruby>${esc(p.kanji)}<rt>${esc(p.kana)}</rt></ruby>` : esc(p.kanji)
      ).join('');
    }
    if (chunk.ruby) {
      return `<ruby>${esc(chunk.text)}<rt>${esc(chunk.ruby)}</rt></ruby>`;
    }
    return esc(chunk.text);
  }

  function chunkHasNestedMod(chunk) {
    if (!chunk.jp_units || !chunk.jp_units.length) return false;
    const idx = chunk.jp_units.findIndex(u => u.type === 'box');
    return idx >= 0 && idx < chunk.jp_units.length - 1;
  }

  function renderChunkChip(chunk, containerId) {
    const role = roleForChunk(chunk);
    const hasNested = chunkHasNestedMod(chunk);
    const jpHtml = buildChunkJpHtml(chunk, false);
    const hasParticle = !!chunk.particle;
    const pRole = chunk.particle_color && chunk.particle_color !== 'none'
      ? roleForColor(chunk.particle_color)
      : role;
    const particleHtml = hasParticle
      ? `<span class="p-box role-${pRole}">${esc(chunk.particle)}</span>`
      : '';
    const suffixHtml = chunk.suffix
      ? `<span class="chunk-suffix">${esc(chunk.suffix)}</span>`
      : '';

    const hasInnerBox = !!(chunk.jp_units && chunk.jp_units.some(u => u.type === 'box'));
    const inspectable = !!(chunk.gloss_main || chunk.particle_desc || chunk.gloss_sub || hasInnerBox);
    const effectiveRole = (role === 'none' && hasNested) ? 'link' : role;
    const roleClass = effectiveRole !== 'none' ? `has-role role-${effectiveRole}` : 'role-none';
    const nestedClass = hasNested ? 'has-nested-mod' : '';

    if (!inspectable) {
      return `<span class="u-chunk is-static ${roleClass} ${nestedClass}" lang="ja">${jpHtml}${particleHtml}${suffixHtml}</span>`;
    }

    return `
      <button type="button"
              class="u-chunk ${roleClass} ${nestedClass}"
              data-chunk-id="${esc(chunk.id)}"
              aria-expanded="false"
              onclick="GrammarDiagram.inspectChunk('${esc(containerId)}', '${esc(chunk.id)}', this)">
        <span class="u-chunk-jp" lang="ja">${jpHtml}${particleHtml}${suffixHtml}</span>
      </button>
    `;
  }

  function isSubordinateCloser(chunk) {
    if (!chunk) return false;
    if (SUBORDINATE_PARTICLES.has(chunk.particle)) return true;
    const full = String(chunk.text || '') + String(chunk.particle || '');
    return SUBORDINATE_ENDINGS.some(end => full.endsWith(end));
  }

  const COORD_PARTICLES = new Set(['か', 'と', 'や', 'とか']);

  function groupClauses(chunks) {
    const groups = [];
    let buf = [];
    let i = 0;
    while (i < chunks.length) {
      const ch = chunks[i];
      const chRole = roleForChunk(ch);

      // 并列名词组嵌套：如 パン[か] + お粥[を] -> 外层托起 [を] 的底线
      if (COORD_PARTICLES.has(ch.particle) && chRole === 'link' && i + 1 < chunks.length) {
        let j = i;
        while (
          j + 1 < chunks.length &&
          COORD_PARTICLES.has(chunks[j].particle) &&
          roleForChunk(chunks[j]) === 'link'
        ) {
          j++;
        }
        const headRole = roleForChunk(chunks[j]);
        if (j > i && headRole !== 'pred') {
          if (buf.length) {
            groups.push({ isClause: false, chunks: buf });
            buf = [];
          }
          groups.push({
            isClause: true,
            role: headRole !== 'none' ? headRole : 'link',
            chunks: chunks.slice(i, j + 1)
          });
          i = j + 1;
          continue;
        }
      }

      buf.push(ch);
      const hasMore = i < chunks.length - 1;
      if (hasMore && buf.length >= 2 && isSubordinateCloser(ch)) {
        groups.push({
          isClause: true,
          role: chRole !== 'none' ? chRole : 'link',
          chunks: buf
        });
        buf = [];
      }
      i++;
    }
    if (buf.length) {
      groups.push({ isClause: false, chunks: buf });
    }
    return groups;
  }

  function renderLiteralTokens(structure) {
    if (!structure || !structure.length) return '';
    return structure.map((clauseObj, idx) => {
      const tokens = (clauseObj.tokens || []).map(tok => {
        const role = tok.underline ? roleForColor(tok.color) : 'none';
        const cls = role !== 'none' ? `lit-tok role-u-${role}` : 'lit-tok';
        return `<span class="${cls}">${esc(tok.text)}</span>`;
      }).join(' ');
      return `<span class="lit-clause ${idx > 0 ? 'has-sep' : ''}">${tokens}</span>`;
    }).join('');
  }

  function renderInline(data, options = {}) {
    if (!data || !Array.isArray(data.chunks)) return '';
    const containerId = options.id || `dg_${data.id}`;
    const isSimple = !!(options.simple || data.simple);
    const hasZero = !!(data.zero_subject && (data.zero_subject.short_hint || data.zero_subject.tooltip));
    const hasLiteral = !isSimple && Array.isArray(data.literal_structure) && data.literal_structure.length > 0;
    const hasNote = !isSimple && !!data.cognitive_note;
    const noteSummary = hasNote ? briefText(data.cognitive_note, 20, 54) : null;

    const groups = groupClauses(data.chunks);
    const flowHtml = groups.map(g => {
      const inner = g.chunks.map(ch => renderChunkChip(ch, containerId)).join('');
      if (g.isClause) {
        return `<span class="u-clause-group role-${g.role}">${inner}</span>`;
      }
      return inner;
    }).join('');

    return `
      <div class="inline-diagram ${isSimple ? 'is-simple' : ''}" id="${esc(containerId)}" data-diagram-id="${esc(data.id)}">
        <div class="chunk-flow" lang="ja">${flowHtml}</div>

        <div class="chunk-inspector" id="${esc(containerId)}_inspector" hidden></div>

        ${(hasZero || hasLiteral || hasNote) ? `
          <div class="diagram-tools-row">
            ${hasZero ? `
              <button type="button" class="diagram-pill-btn" aria-expanded="false"
                      onclick="GrammarDiagram.togglePanel('${esc(containerId)}', 'zero', this)">
                Ø 省主语
              </button>
            ` : ''}
            ${hasLiteral ? `
              <button type="button" class="diagram-pill-btn" aria-expanded="false"
                      onclick="GrammarDiagram.togglePanel('${esc(containerId)}', 'literal', this)">
                语序
              </button>
            ` : ''}
            ${hasNote ? `
              <button type="button" class="diagram-pill-btn" aria-expanded="false"
                      onclick="GrammarDiagram.togglePanel('${esc(containerId)}', 'note', this)">
                要点
              </button>
            ` : ''}
          </div>
          ${hasZero ? `
            <div class="diagram-subpanel is-zero" id="${esc(containerId)}_panel_zero" hidden>
              ${esc(data.zero_subject.short_hint || '句中省略了主语，需结合上下文补全。')}
            </div>
          ` : ''}
          ${hasLiteral ? `
            <div class="diagram-subpanel is-literal" id="${esc(containerId)}_panel_literal" hidden>
              <span class="subpanel-tag">语序</span>
              <span class="literal-inline-flow">${renderLiteralTokens(data.literal_structure)}</span>
            </div>
          ` : ''}
          ${hasNote ? `
            <div class="diagram-subpanel is-note" id="${esc(containerId)}_panel_note" hidden>
              <span class="brief-copy">${esc(noteSummary.short)}</span>
              ${noteSummary.truncated ? `
                <button type="button" class="inline-more-btn" data-label="全文" onclick="GrammarDiagram.toggleFull(this)">全文</button>
                <div class="detail-full-text" hidden>${formatInlineNote(data.cognitive_note)}</div>
              ` : ''}
            </div>
          ` : ''}
        ` : ''}
      </div>
    `;
  }

  function findExemplar(diagramId) {
    return (window.exemplarsData || []).find(d => d.id === diagramId) || null;
  }

  function renderParticleRow(particle, pRole, fallbackName, rawDesc) {
    const symInfo = symbolForParticle(particle, pRole);
    const cleanDesc = String(rawDesc || '').replace(/^【[^】]+】\s*/, '').trim();
    const symHtml = symInfo
      ? `<span class="p-sym">${esc(symInfo.sym)}</span>
         <strong class="inspector-p-name">${esc(symInfo.label)}</strong>
         <span class="inspector-p-gloss">${esc(symInfo.gloss)}</span>`
      : `<strong class="inspector-p-name">${esc(fallbackName)}</strong>`;
    const needMore = cleanDesc && (!symInfo || cleanDesc.length > 22);
    return `
      <div class="inspector-particle">
        <span class="p-box role-${pRole}">${esc(particle)}</span>
        ${symHtml}
        ${needMore ? `
          <button type="button" class="inline-more-btn" data-label="详注" onclick="GrammarDiagram.toggleFull(this)">详注</button>
          <div class="detail-full-text" hidden>${esc(cleanDesc)}</div>
        ` : ''}
      </div>
    `;
  }

  function inspectChunk(containerId, chunkId, btn) {
    const container = document.getElementById(containerId);
    const inspector = document.getElementById(`${containerId}_inspector`);
    if (!container || !inspector) return;

    const prevActiveBtn = container.querySelector('.u-chunk.is-active');
    const alreadyActive = btn && btn.classList.contains('is-active');
    const wasOpen = !inspector.hidden && inspector.dataset.open === '1';

    let dir = 1;
    if (prevActiveBtn && btn && prevActiveBtn !== btn) {
      const allBtns = Array.from(container.querySelectorAll('button.u-chunk'));
      const prevIdx = allBtns.indexOf(prevActiveBtn);
      const nextIdx = allBtns.indexOf(btn);
      if (prevIdx !== -1 && nextIdx !== -1) dir = nextIdx >= prevIdx ? 1 : -1;
    }

    container.querySelectorAll('.u-chunk.is-active').forEach(el => {
      el.classList.remove('is-active');
      el.setAttribute('aria-expanded', 'false');
    });

    if (alreadyActive) {
      inspector.dataset.open = '0';
      if (window.AppMotion) {
        window.AppMotion.collapse(inspector, {
          duration: 480,
          onDone: () => {
            if (inspector.dataset.open === '0') {
              inspector.innerHTML = '';
              inspector.className = 'chunk-inspector';
            }
          }
        });
      } else {
        inspector.hidden = true;
        inspector.innerHTML = '';
        inspector.className = 'chunk-inspector';
      }
      return;
    }

    const data = findExemplar(container.getAttribute('data-diagram-id'));
    if (!data) return;
    const chunk = (data.chunks || []).find(c => c.id === chunkId);
    if (!chunk) return;

    if (btn) {
      btn.classList.add('is-active');
      btn.setAttribute('aria-expanded', 'true');
    }

    const role = roleForChunk(chunk);
    const effectiveRole = (role === 'none' && chunkHasNestedMod(chunk)) ? 'link' : role;
    const roleInfo = ROLE_META[effectiveRole] || ROLE_META.none;
    const posLabel = humanizePos(chunk.gloss_sub);
    const innerBoxes = (chunk.jp_units || []).filter(u => u.type === 'box');

    let particleHtml = '';
    if (chunk.particle) {
      const pRole = chunk.particle_color && chunk.particle_color !== 'none'
        ? roleForColor(chunk.particle_color)
        : effectiveRole;
      particleHtml = renderParticleRow(chunk.particle, pRole, chunk.particle_name || roleInfo.label, chunk.particle_desc);
    } else if (innerBoxes.length) {
      particleHtml = innerBoxes.map(u =>
        renderParticleRow(u.particle, roleForColor(u.color), u.name || '修饰', u.desc)
      ).join('');
    }

    const chunkSpeech = String(chunk.text || '') + String(chunk.particle || '');
    const nextClass = `chunk-inspector role-${effectiveRole}`;
    const nextHtml = `
      <div class="inspector-head">
        <span class="inspector-word" lang="ja">${buildChunkJpHtml(chunk, true)}${chunk.particle ? `<span class="inspector-join">+</span><span class="p-box role-${effectiveRole}">${esc(chunk.particle)}</span>` : ''}</span>
        ${chunkSpeech ? `<button type="button" class="icon-btn inspector-speak-btn" title="朗读词块" aria-label="朗读词块" onclick="JapaneseTTS.speak('${esc(chunkSpeech)}', this)"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg></button>` : ''}
        ${chunk.gloss_main ? `<span class="inspector-gloss">${esc(chunk.gloss_main)}</span>` : ''}
        ${posLabel ? `<span class="inspector-pos">${esc(posLabel)}</span>` : ''}
      </div>
      ${particleHtml}
    `;

    inspector.dataset.open = '1';
    if (wasOpen && window.AppMotion) {
      window.AppMotion.morphHeight(inspector, () => {
        inspector.className = nextClass;
        inspector.innerHTML = nextHtml;
      }, { duration: 560, dir, slideX: 22 });
    } else {
      inspector.className = nextClass;
      inspector.innerHTML = nextHtml;
      if (window.AppMotion) {
        window.AppMotion.expand(inspector, { duration: 560, offsetY: -14 });
      } else {
        inspector.hidden = false;
      }
    }
  }

  function toggleFull(btn) {
    if (!btn) return;
    const parent = btn.parentElement;
    const detail = parent ? parent.querySelector('.detail-full-text') : null;
    if (!detail) return;
    const willOpen = !btn.classList.contains('is-open');
    btn.classList.toggle('is-open', willOpen);
    btn.textContent = willOpen ? '收起' : (btn.dataset.label || '详注');
    if (window.AppMotion) {
      if (willOpen) window.AppMotion.expand(detail, { duration: 540, offsetY: -10 });
      else window.AppMotion.collapse(detail, { duration: 480 });
    } else {
      detail.hidden = !willOpen;
    }
  }

  function togglePanel(containerId, panelKey, btn) {
    const panel = document.getElementById(`${containerId}_panel_${panelKey}`);
    if (!panel) return;
    const willOpen = btn ? !btn.classList.contains('is-open') : panel.hidden;
    if (btn) {
      btn.classList.toggle('is-open', willOpen);
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    }
    if (window.AppMotion) {
      if (willOpen) window.AppMotion.expand(panel, { duration: 560, offsetY: -12 });
      else window.AppMotion.collapse(panel, { duration: 500 });
    } else {
      panel.hidden = !willOpen;
    }
  }

  function render(data, options = {}) {
    return renderInline(data, options);
  }

  function updateArrows() {}
  function updateAllArrows() {}

  return {
    render,
    renderInline,
    renderLegendChips,
    renderLessonSymbols,
    inspectChunk,
    togglePanel,
    toggleFull,
    particleSymbol,
    particleBrief,
    briefText,
    roleForColor,
    roleForChunk,
    humanizePos,
    updateArrows,
    updateAllArrows
  };
})();

if (typeof window !== 'undefined') {
  window.GrammarDiagram = GrammarDiagram;
}
