/**
 * diagram.js — 轻量交互式句子词块拆解引擎
 *
 * 设计原则：
 * 1. 把 13 种助词颜色收敛为 4 类语义角色：
 *    - topic  (话题 / 主语) : は, が, も
 *    - target (对象 / 时空) : を, に, で, へ, から, まで
 *    - link   (连接 / 修饰) : の, と, や, ので, のに
 *    - pred   (谓语 / 语气) : です, ます, ありません, か, よ, ね
 * 2. 不画占满半屏的巨字手术图和伪 Ø が 弧形箭头；
 *    直接把可点击词块行放进句子位置，点击任一词块展开底部轻解析卡。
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

  /** 4 色轻量图例条，适合放在模块顶部一行展示。 */
  function renderLegendChips() {
    return `
      <div class="role-legend" aria-label="句子成分色标说明">
        <span class="role-legend-item"><i class="role-dot role-topic"></i>话题·主语</span>
        <span class="role-legend-item"><i class="role-dot role-target"></i>对象·时空</span>
        <span class="role-legend-item"><i class="role-dot role-link"></i>连接·修饰</span>
        <span class="role-legend-item"><i class="role-dot role-pred"></i>谓语·语气</span>
        <span class="role-legend-tip">点击词块看详解</span>
      </div>
    `;
  }

  function buildChunkJpHtml(chunk, role) {
    if (chunk.jp_units && chunk.jp_units.length) {
      return chunk.jp_units.map(u => {
        if (u.type === 'box') {
          const innerRole = roleForColor(u.color);
          return `<span class="role-pill role-${innerRole} is-inner">${esc(u.particle)}</span>`;
        }
        return u.kana ? `<ruby>${esc(u.kanji)}<rt>${esc(u.kana)}</rt></ruby>` : esc(u.kanji);
      }).join('');
    }
    if (chunk.ruby_parts && chunk.ruby_parts.length) {
      return chunk.ruby_parts.map(p => {
        return p.kana ? `<ruby>${esc(p.kanji)}<rt>${esc(p.kana)}</rt></ruby>` : esc(p.kanji);
      }).join('');
    }
    if (chunk.ruby) {
      return `<ruby>${esc(chunk.text)}<rt>${esc(chunk.ruby)}</rt></ruby>`;
    }
    return esc(chunk.text);
  }

  function renderChunkChip(chunk, containerId) {
    const role = roleForChunk(chunk);
    const jpHtml = buildChunkJpHtml(chunk, role);
    const hasParticle = !!chunk.particle;
    const pRole = chunk.particle_color && chunk.particle_color !== 'none'
      ? roleForColor(chunk.particle_color)
      : role;
    const particleHtml = hasParticle
      ? `<span class="role-pill role-${pRole}">${esc(chunk.particle)}</span>`
      : '';
    const suffixHtml = chunk.suffix
      ? `<span class="chunk-suffix">${esc(chunk.suffix)}</span>`
      : '';

    const hasInnerBox = !!(chunk.jp_units && chunk.jp_units.some(u => u.type === 'box'));
    const inspectable = !!(chunk.gloss_main || chunk.particle_desc || chunk.gloss_sub || hasInnerBox);
    const roleClass = role !== 'none' ? `has-role role-${role}` : 'role-none';

    if (!inspectable) {
      return `<span class="chunk-chip is-static ${roleClass}" lang="ja">${jpHtml}${particleHtml}${suffixHtml}</span>`;
    }

    return `
      <button type="button"
              class="chunk-chip ${roleClass}"
              data-chunk-id="${esc(chunk.id)}"
              aria-expanded="false"
              onclick="GrammarDiagram.inspectChunk('${esc(containerId)}', '${esc(chunk.id)}', this)">
        <span class="chunk-chip-jp" lang="ja">${jpHtml}${particleHtml}${suffixHtml}</span>
      </button>
    `;
  }

  function renderLiteralTokens(structure, containerId) {
    if (!structure || !structure.length) return '';
    return structure.map((clauseObj, idx) => {
      const tokens = (clauseObj.tokens || []).map(tok => {
        const role = tok.underline ? roleForColor(tok.color) : 'none';
        const cls = role !== 'none' ? `lit-tok role-u-${role}` : 'lit-tok';
        const target = tok.target_chunk ? `data-target-chunk="${esc(tok.target_chunk)}"` : '';
        return `<span class="${cls}" ${target}>${esc(tok.text)}</span>`;
      }).join(' ');
      return `<span class="lit-clause ${idx > 0 ? 'has-sep' : ''}">${tokens}</span>`;
    }).join('');
  }

  /**
   * 渲染行内可点击词块拆解视图。
   * @param {Object} data exemplar 条目
   * @param {Object} options { id, simple, compact }
   */
  function renderInline(data, options = {}) {
    if (!data || !Array.isArray(data.chunks)) return '';
    const containerId = options.id || `dg_${data.id}`;
    const isSimple = !!(options.simple || data.simple);
    const hasZero = !!(data.zero_subject && (data.zero_subject.short_hint || data.zero_subject.tooltip));
    const hasLiteral = !isSimple && Array.isArray(data.literal_structure) && data.literal_structure.length > 0;
    const hasNote = !isSimple && !!data.cognitive_note;

    return `
      <div class="inline-diagram ${isSimple ? 'is-simple' : ''}" id="${esc(containerId)}" data-diagram-id="${esc(data.id)}">
        <div class="chunk-flow" lang="ja">
          ${data.chunks.map(ch => renderChunkChip(ch, containerId)).join('')}
        </div>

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
              <span class="literal-inline-flow">${renderLiteralTokens(data.literal_structure, containerId)}</span>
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
    container.querySelectorAll('.chunk-chip.is-active').forEach(el => {
      el.classList.remove('is-active');
      el.setAttribute('aria-expanded', 'false');
    });

    if (alreadyActive) {
      inspector.hidden = true;
      inspector.innerHTML = '';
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
    const roleInfo = ROLE_META[role] || ROLE_META.none;
    const posLabel = humanizePos(chunk.gloss_sub);
    const innerBoxes = (chunk.jp_units || []).filter(u => u.type === 'box');

    let particleHtml = '';
    if (chunk.particle) {
      const pRole = chunk.particle_color && chunk.particle_color !== 'none'
        ? roleForColor(chunk.particle_color)
        : role;
      const pDesc = String(chunk.particle_desc || '').replace(/^【[^】]+】\s*/, '');
      particleHtml = `
        <div class="inspector-particle">
          <span class="role-pill role-${pRole}">${esc(chunk.particle)}</span>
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
            <span class="role-pill role-${pRole}">${esc(u.particle)}</span>
            <span class="inspector-p-name">${esc(u.name || '连体修饰')}</span>
            ${pDesc ? `<span class="inspector-p-desc">${esc(pDesc)}</span>` : ''}
          </div>
        `;
      }).join('');
    }

    inspector.innerHTML = `
      <div class="inspector-head">
        <span class="inspector-word" lang="ja">${buildChunkJpHtml(chunk, role)}${chunk.particle ? `<span class="inspector-join">+</span><span class="role-pill role-${role}">${esc(chunk.particle)}</span>` : ''}</span>
        ${chunk.gloss_main ? `<span class="inspector-gloss">${esc(chunk.gloss_main)}</span>` : ''}
        ${posLabel ? `<span class="inspector-pos">${esc(posLabel)}</span>` : ''}
        ${role !== 'none' ? `<span class="inspector-role-tag role-${role}">${esc(roleInfo.short)}</span>` : ''}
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
    render: render,
    renderInline: renderInline,
    renderLegendChips: renderLegendChips,
    inspectChunk: inspectChunk,
    togglePanel: togglePanel,
    roleForColor: roleForColor,
    roleForChunk: roleForChunk,
    humanizePos: humanizePos,
    updateArrows: updateArrows,
    updateAllArrows: updateAllArrows
  };
})();

if (typeof window !== 'undefined') {
  window.GrammarDiagram = GrammarDiagram;
}
