/**
 * diagram.js — 轻量嵌套细线词块拆解引擎
 *
 * 设计原则：
 * 1. 用「多层错位细底线 + 细框助词」表达句子嵌套，而不是用圆角盒子套盒子：
 *    - 内层细线：贴在词块或修饰短语（如 駅[の]）正下方
 *    - 外层细线：在从句（如 今日[は] 雨だ[から]）或完整短语（如 駅[の]外[に]）下方托起一条连贯细线
 * 2. 4 类克制语义角色：topic（话题/主语）、target（对象/时空）、link（连接/修饰）、pred（谓语/语气）。
 * 3. 点击任意词块，在句下用「左细竖线」展开白话解释，不占用左右边距。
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

  /** 把学术化词性标签转成学习者一眼能懂的白话标签。 */
  function humanizePos(sub) {
    const s = String(sub || '').trim();
    if (!s) return '';
    const exact = {
      '断定助动词': '礼貌断定',
      '存在・无意志・否定': '否定（不存在）',
      '动词・礼貌体': '礼貌体结尾',
      '疑问终助词': '疑问语气',
      '终助词': '句尾语气',
      '补助动词・命令形': '礼貌请求',
      '补助动词：て いる＝动作正在进行': '正在进行 / 状态',
      '补助动词：て いる＝结果状态': '结果状态'
    };
    if (exact[s]) return exact[s];
    if (s.includes('て形词干')) return '动词て形';
    if (s.includes('て形（浊音便）')) return '动词て形';
    if (s.includes('ます形')) return '动词ます形';
    if (s.includes('补助动词：て いる')) return '正在进行 / 状态';
    if (s.includes('推量（でしょう）')) return '推测（…吧）';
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
      <div class="role-legend" aria-label="句子成分色标说明">
        <span class="role-legend-item"><i class="role-dot role-topic"></i>话题/主语</span>
        <span class="role-legend-item"><i class="role-dot role-target"></i>对象/时空</span>
        <span class="role-legend-item"><i class="role-dot role-link"></i>连接/修饰</span>
        <span class="role-legend-item"><i class="role-dot role-pred"></i>谓语/语气</span>
        <span class="role-legend-tip">双层底线 = 嵌套结构 · 点词看详解</span>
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

  /**
   * 构造词块内部的日文 HTML。
   * 当 jp_units 内部含连接助词框（如 駅[の]外）时，把前面修饰语+连接框包进
   * .u-inner-mod，在内层先画一道短细线，与外层整块的底线形成两层嵌套。
   */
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

  /**
   * 识别从句边界，把同一个从句里的 2 个以上词块包进 .u-clause-group，
   * 在内层词块细线下方再托起一道连贯细线（实现两层嵌套）。
   */
  function groupClauses(chunks) {
    const groups = [];
    let buf = [];
    chunks.forEach((ch, idx) => {
      buf.push(ch);
      const hasMore = idx < chunks.length - 1;
      if (hasMore && buf.length >= 2 && isSubordinateCloser(ch)) {
        const r = roleForChunk(ch);
        groups.push({
          isClause: true,
          role: r !== 'none' ? r : 'link',
          chunks: buf
        });
        buf = [];
      }
    });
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
                主语省略
              </button>
            ` : ''}
            ${hasLiteral ? `
              <button type="button" class="diagram-pill-btn" aria-expanded="false"
                      onclick="GrammarDiagram.togglePanel('${esc(containerId)}', 'literal', this)">
                按日语语序
              </button>
            ` : ''}
            ${hasNote ? `
              <button type="button" class="diagram-pill-btn" aria-expanded="false"
                      onclick="GrammarDiagram.togglePanel('${esc(containerId)}', 'note', this)">
                一句话解析
              </button>
            ` : ''}
          </div>
          ${hasZero ? `
            <div class="diagram-subpanel is-zero" id="${esc(containerId)}_panel_zero" hidden>
              ${esc(data.zero_subject.short_hint || '句中省略了主语，需结合上下文或对话场景补全。')}
            </div>
          ` : ''}
          ${hasLiteral ? `
            <div class="diagram-subpanel is-literal" id="${esc(containerId)}_panel_literal" hidden>
              <span class="subpanel-tag">语序直译</span>
              <span class="literal-inline-flow">${renderLiteralTokens(data.literal_structure)}</span>
            </div>
          ` : ''}
          ${hasNote ? `
            <div class="diagram-subpanel is-note" id="${esc(containerId)}_panel_note" hidden>
              ${formatInlineNote(data.cognitive_note)}
            </div>
          ` : ''}
        ` : ''}
      </div>
    `;
  }

  function findExemplar(diagramId) {
    return (window.exemplarsData || []).find(d => d.id === diagramId) || null;
  }

  function inspectChunk(containerId, chunkId, btn) {
    const container = document.getElementById(containerId);
    const inspector = document.getElementById(`${containerId}_inspector`);
    if (!container || !inspector) return;

    const alreadyActive = btn && btn.classList.contains('is-active');
    container.querySelectorAll('.u-chunk.is-active').forEach(el => {
      el.classList.remove('is-active');
      el.setAttribute('aria-expanded', 'false');
    });

    if (alreadyActive) {
      inspector.hidden = true;
      inspector.innerHTML = '';
      inspector.className = 'chunk-inspector';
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
      const pDesc = String(chunk.particle_desc || '').replace(/^【[^】]+】\s*/, '');
      particleHtml = `
        <div class="inspector-particle">
          <span class="p-box role-${pRole}">${esc(chunk.particle)}</span>
          <span class="inspector-p-name">${esc(chunk.particle_name || roleInfo.label)}</span>
          ${pDesc ? `<span class="inspector-p-desc">${esc(pDesc)}</span>` : ''}
        </div>
      `;
    } else if (innerBoxes.length) {
      particleHtml = innerBoxes.map(u => {
        const pRole = roleForColor(u.color);
        const pDesc = String(u.desc || '').replace(/^【[^】]+】\s*/, '');
        return `
          <div class="inspector-particle">
            <span class="p-box role-${pRole}">${esc(u.particle)}</span>
            <span class="inspector-p-name">${esc(u.name || '连体修饰')}</span>
            ${pDesc ? `<span class="inspector-p-desc">${esc(pDesc)}</span>` : ''}
          </div>
        `;
      }).join('');
    }

    inspector.className = `chunk-inspector role-${effectiveRole}`;
    inspector.innerHTML = `
      <div class="inspector-head">
        <span class="inspector-word" lang="ja">${buildChunkJpHtml(chunk, true)}${chunk.particle ? `<span class="inspector-join">+</span><span class="p-box role-${effectiveRole}">${esc(chunk.particle)}</span>` : ''}</span>
        ${chunk.gloss_main ? `<span class="inspector-gloss">${esc(chunk.gloss_main)}</span>` : ''}
        ${posLabel ? `<span class="inspector-pos">${esc(posLabel)}</span>` : ''}
        ${effectiveRole !== 'none' ? `<span class="inspector-role-tag role-${effectiveRole}">${esc(roleInfo.short)}</span>` : ''}
      </div>
      ${particleHtml}
    `;
    inspector.hidden = false;
  }

  function togglePanel(containerId, panelKey, btn) {
    const panel = document.getElementById(`${containerId}_panel_${panelKey}`);
    if (!panel) return;
    const willOpen = panel.hidden;
    panel.hidden = !willOpen;
    if (btn) {
      btn.classList.toggle('is-open', willOpen);
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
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
    inspectChunk,
    togglePanel,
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
