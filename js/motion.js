/* ==========================================================================
   非线性高初速、无回弹、长尾阻滞动效引擎（零依赖 WAAPI + FLIP + View Transitions）
   ========================================================================== */
(function () {
  const EASE_VISCOUS = 'cubic-bezier(0.08, 0.96, 0.16, 1)';
  const EASE_GLIDE   = 'cubic-bezier(0.12, 0.92, 0.20, 1)';
  const EASE_CLOSE   = 'cubic-bezier(0.10, 0.92, 0.20, 1)';

  const activeAnims = new WeakMap();
  const animTokens = new WeakMap();
  let tokenSeq = 1;

  function isReduced() {
    return typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function nextToken(el) {
    const t = ++tokenSeq;
    animTokens.set(el, t);
    return t;
  }

  function isCurrentToken(el, token) {
    return animTokens.get(el) === token;
  }

  function stopAnim(el) {
    const prev = activeAnims.get(el);
    if (prev) {
      try { prev.cancel(); } catch (e) {}
      activeAnims.delete(el);
    }
  }

  /**
   * 若元素位于纵向 flex / grid 容器且前方有可见兄弟节点，
   * 收起时需用负 margin-top 同步抵消父容器 row-gap，否则末尾会突然跳收
   */
  function getParentGapToAbsorb(el) {
    const parent = el && el.parentElement;
    if (!parent) return 0;
    const pcs = getComputedStyle(parent);
    const isColFlex = (pcs.display === 'flex' || pcs.display === 'inline-flex')
      && pcs.flexDirection.startsWith('column');
    const isGrid = pcs.display === 'grid' || pcs.display === 'inline-grid';
    if (!isColFlex && !isGrid) return 0;
    const rowGap = parseFloat(pcs.rowGap) || 0;
    if (rowGap <= 0) return 0;

    let prev = el.previousElementSibling;
    while (prev) {
      if (!prev.hidden && getComputedStyle(prev).display !== 'none') return rowGap;
      prev = prev.previousElementSibling;
    }
    return 0;
  }

  function readBoxMetrics(el) {
    const cs = getComputedStyle(el);
    return {
      height: `${el.getBoundingClientRect().height}px`,
      paddingTop: cs.paddingTop,
      paddingBottom: cs.paddingBottom,
      marginTop: cs.marginTop,
      marginBottom: cs.marginBottom,
      opacity: parseFloat(cs.opacity || '1')
    };
  }

  /**
   * 丝滑展开（可中途打断）：同步动画 height + padding + margin + 父容器 gap，零跳变
   */
  function expand(el, opts = {}) {
    if (!el) return;
    const duration = opts.duration || 580;
    const offsetY = opts.offsetY !== undefined ? opts.offsetY : -12;
    const token = nextToken(el);

    if (isReduced() || typeof el.animate !== 'function') {
      stopAnim(el);
      el.classList.remove('is-animating');
      if (opts.useHidden !== false) el.hidden = false;
      return;
    }

    const hadRunningAnim = activeAnims.has(el);
    const wasHidden = opts.useHidden !== false
      ? el.hidden
      : (!hadRunningAnim && getComputedStyle(el).display === 'none');
    const midMetrics = (!wasHidden && hadRunningAnim) ? readBoxMetrics(el) : null;

    stopAnim(el);
    el.classList.remove('is-animating');
    if (opts.useHidden !== false) el.hidden = false;

    const natural = readBoxMetrics(el);
    const targetH = parseFloat(natural.height);
    if (targetH <= 0) {
      if (opts.onDone) opts.onDone();
      return;
    }

    const gap = getParentGapToAbsorb(el);
    const collapsedMT = gap > 0 ? `-${gap}px` : '0px';
    el.classList.add('is-animating');

    const fromFrame = midMetrics ? {
      height: midMetrics.height,
      paddingTop: midMetrics.paddingTop,
      paddingBottom: midMetrics.paddingBottom,
      marginTop: midMetrics.marginTop,
      marginBottom: midMetrics.marginBottom,
      opacity: midMetrics.opacity,
      transform: `translateY(${offsetY * 0.35}px)`
    } : {
      height: '0px',
      paddingTop: '0px',
      paddingBottom: '0px',
      marginTop: collapsedMT,
      marginBottom: '0px',
      opacity: 0,
      transform: `translateY(${offsetY}px)`
    };

    const toFrame = {
      height: natural.height,
      paddingTop: natural.paddingTop,
      paddingBottom: natural.paddingBottom,
      marginTop: natural.marginTop,
      marginBottom: natural.marginBottom,
      opacity: 1,
      transform: 'translateY(0)'
    };

    const anim = el.animate([fromFrame, toFrame], {
      duration,
      easing: EASE_VISCOUS
    });

    activeAnims.set(el, anim);
    anim.onfinish = () => {
      if (!isCurrentToken(el, token)) return;
      activeAnims.delete(el);
      el.classList.remove('is-animating');
      if (opts.onDone) opts.onDone();
    };
    anim.oncancel = () => {
      if (isCurrentToken(el, token)) {
        activeAnims.delete(el);
      }
    };
  }

  /**
   * 丝滑收起（可中途打断）：连同 padding / margin / 父容器 gap 一并归零，彻底消除提前截断感
   */
  function collapse(el, opts = {}) {
    if (!el) return;
    const duration = opts.duration || 500;
    const offsetY = opts.offsetY !== undefined ? opts.offsetY : -6;
    const token = nextToken(el);

    if (isReduced() || typeof el.animate !== 'function') {
      stopAnim(el);
      el.classList.remove('is-animating');
      if (opts.useHidden !== false) el.hidden = true;
      if (opts.onDone) opts.onDone();
      return;
    }

    // 对于依赖 CSS 类（如 .open）显隐的面板，需先加 is-animating 维持 display:block 再测量
    if (opts.useHidden === false) {
      el.classList.add('is-animating');
    } else if (el.hidden) {
      if (opts.onDone) opts.onDone();
      return;
    }

    const start = readBoxMetrics(el);
    const startH = parseFloat(start.height);
    const gap = getParentGapToAbsorb(el);
    const collapsedMT = gap > 0 ? `-${gap}px` : '0px';

    stopAnim(el);
    if (startH <= 0.5 && parseFloat(start.paddingTop) <= 0.5 && parseFloat(start.paddingBottom) <= 0.5) {
      el.classList.remove('is-animating');
      if (opts.useHidden !== false) el.hidden = true;
      if (opts.onDone) opts.onDone();
      return;
    }

    if (opts.useHidden !== false) el.hidden = false;
    el.classList.add('is-animating');

    const anim = el.animate([
      {
        offset: 0,
        height: start.height,
        paddingTop: start.paddingTop,
        paddingBottom: start.paddingBottom,
        marginTop: start.marginTop,
        marginBottom: start.marginBottom,
        opacity: start.opacity,
        transform: 'translateY(0)'
      },
      {
        offset: 0.82,
        opacity: start.opacity * 0.35
      },
      {
        offset: 1,
        height: '0px',
        paddingTop: '0px',
        paddingBottom: '0px',
        marginTop: collapsedMT,
        marginBottom: '0px',
        opacity: 0,
        transform: `translateY(${offsetY}px)`
      }
    ], {
      duration,
      easing: EASE_CLOSE
    });

    activeAnims.set(el, anim);
    anim.onfinish = () => {
      if (!isCurrentToken(el, token)) return;
      activeAnims.delete(el);
      el.classList.remove('is-animating');
      if (opts.useHidden !== false) el.hidden = true;
      if (opts.onDone) opts.onDone();
    };
    anim.oncancel = () => {
      if (isCurrentToken(el, token)) {
        activeAnims.delete(el);
      }
    };
  }

  /**
   * 面板已展开状态下切换内容：高度平滑插值 + 内部内容方向滑入
   */
  function morphHeight(el, mutateFn, opts = {}) {
    if (!el) return;
    const duration = opts.duration || 560;
    const dir = opts.dir || 1;
    const slideX = opts.slideX !== undefined ? opts.slideX : 20;
    const token = nextToken(el);

    if (isReduced() || typeof el.animate !== 'function') {
      stopAnim(el);
      el.classList.remove('is-animating');
      mutateFn();
      return;
    }

    const prevH = el.getBoundingClientRect().height;
    stopAnim(el);
    mutateFn();
    el.classList.add('is-animating');
    const nextH = el.scrollHeight;

    if (Math.abs(nextH - prevH) > 1) {
      const anim = el.animate([
        { height: `${prevH}px` },
        { height: `${nextH}px` }
      ], {
        duration,
        easing: EASE_VISCOUS
      });
      activeAnims.set(el, anim);
      anim.onfinish = () => {
        if (!isCurrentToken(el, token)) return;
        activeAnims.delete(el);
        el.classList.remove('is-animating');
      };
    } else {
      el.classList.remove('is-animating');
    }

    const children = Array.from(el.children);
    children.forEach((child, i) => {
      child.animate([
        { opacity: 0, transform: `translateX(${dir * slideX}px)` },
        { opacity: 1, transform: 'translateX(0)' }
      ], {
        duration: Math.max(420, duration - 40),
        delay: Math.min(i * 32, 96),
        easing: EASE_VISCOUS,
        fill: 'backwards'
      });
    });
  }

  /**
   * 方向感知大动态进场（切换步骤、切课、切换子标签、切题）
   */
  function enterDirectional(el, dir = 1, opts = {}) {
    if (!el || isReduced() || typeof el.animate !== 'function') return;
    const distance = opts.distance !== undefined ? opts.distance : 52;
    const scale = opts.scale !== undefined ? opts.scale : 0.985;
    const duration = opts.duration || 660;
    const axis = opts.axis || 'X';

    const fromTransform = axis === 'Y'
      ? `translateY(${dir * distance}px) scale(${scale})`
      : `translateX(${dir * distance}px) scale(${scale})`;

    stopAnim(el);
    const anim = el.animate([
      { opacity: 0, transform: fromTransform },
      { opacity: 1, transform: 'translate(0, 0) scale(1)' }
    ], {
      duration,
      easing: EASE_VISCOUS
    });
    activeAnims.set(el, anim);
    anim.onfinish = () => {
      if (activeAnims.get(el) === anim) activeAnims.delete(el);
    };
  }

  /**
   * 视口内元素轻量错峰浮现（抽屉列表、卡片进场）
   */
  function staggerVisible(elements, opts = {}) {
    if (isReduced()) return;
    const list = Array.from(elements || []);
    if (!list.length) return;
    const maxItems = opts.maxItems || 14;
    const step = opts.step || 26;
    const duration = opts.duration || 620;
    const x = opts.x || 0;
    const y = opts.y || 0;

    let count = 0;
    for (const el of list) {
      if (count >= maxItems) break;
      if (typeof el.animate !== 'function') continue;
      if (opts.viewportOnly) {
        const r = el.getBoundingClientRect();
        if (r.bottom < -40 || r.top > window.innerHeight + 80) continue;
      }
      el.animate([
        { opacity: 0, transform: `translate(${x}px, ${y}px)` },
        { opacity: 1, transform: 'translate(0, 0)' }
      ], {
        duration,
        delay: count * step,
        easing: EASE_VISCOUS,
        fill: 'backwards'
      });
      count += 1;
    }
  }

  /**
   * FLIP 第一步：记录当前位置
   */
  function flipCapture(root, selector, keyAttr) {
    const map = new Map();
    if (!root || isReduced()) return map;
    root.querySelectorAll(selector).forEach(el => {
      const key = el.getAttribute(keyAttr);
      if (key !== null) {
        map.set(key, el.getBoundingClientRect());
      }
    });
    return map;
  }

  /**
   * FLIP 第二步：从旧坐标真实飞跃/重排至新坐标（高初速长尾阻滞）
   */
  function flipPlay(root, selector, keyAttr, firstMap, opts = {}) {
    if (!root || !firstMap || !firstMap.size || isReduced()) return;
    const duration = opts.duration || 660;
    const focusKey = opts.focusKey !== undefined ? String(opts.focusKey) : null;

    root.querySelectorAll(selector).forEach(el => {
      const key = el.getAttribute(keyAttr);
      if (key === null || !firstMap.has(key)) return;
      const first = firstMap.get(key);
      const last = el.getBoundingClientRect();
      const dx = first.left - last.left;
      const dy = first.top - last.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

      const isFocus = focusKey !== null && key === focusKey;
      const fromScale = isFocus ? 0.94 : 1;
      el.animate([
        {
          transform: `translate(${dx}px, ${dy}px) scale(${fromScale})`,
          zIndex: isFocus ? 12 : 1
        },
        {
          transform: 'translate(0, 0) scale(1)',
          zIndex: isFocus ? 12 : 1
        }
      ], {
        duration: isFocus ? duration : Math.max(460, duration - 80),
        easing: EASE_VISCOUS
      });
    });
  }

  /**
   * View Transitions 圆形扩散切换主题（带优雅降级与中途可打断）
   */
  let activeThemeTransition = null;

  function revealTheme(applyFn, originElOrEvent) {
    if (isReduced() || typeof document.startViewTransition !== 'function') {
      applyFn();
      return;
    }

    if (activeThemeTransition) {
      try { activeThemeTransition.skipTransition(); } catch (e) {}
      activeThemeTransition = null;
    }

    let x = window.innerWidth - 48;
    let y = 28;
    if (originElOrEvent && typeof originElOrEvent.clientX === 'number' && (originElOrEvent.clientX || originElOrEvent.clientY)) {
      x = originElOrEvent.clientX;
      y = originElOrEvent.clientY;
    } else if (originElOrEvent && typeof originElOrEvent.getBoundingClientRect === 'function') {
      const r = originElOrEvent.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top + r.height / 2;
    }

    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const transition = document.startViewTransition(() => {
      applyFn();
    });
    activeThemeTransition = transition;

    transition.ready.then(() => {
      document.documentElement.animate({
        clipPath: [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${endRadius}px at ${x}px ${y}px)`
        ]
      }, {
        duration: 780,
        easing: EASE_VISCOUS,
        pseudoElement: '::view-transition-new(root)'
      });
    }).catch(() => {});

    transition.finished.finally(() => {
      if (activeThemeTransition === transition) activeThemeTransition = null;
    });
  }

  window.AppMotion = {
    EASE_VISCOUS,
    EASE_GLIDE,
    EASE_CLOSE,
    isReduced,
    expand,
    collapse,
    morphHeight,
    enterDirectional,
    staggerVisible,
    flipCapture,
    flipPlay,
    revealTheme
  };
})();
