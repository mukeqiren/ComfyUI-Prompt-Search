/*
 * 提示词2.0 —— 给「输入提示词」(PrimitiveStringMultiline)、「提示词」(CLIPTextEncode)
 * 与 Comfyroll「文本」(CR Text) 加查找 / 定位 / 上一个下一个 / 替换
 *
 * 设计约束（已核实 ComfyUI 前端实现）：
 *   1) 只作用于 TARGET_TYPES 白名单节点，不碰其他节点、不改原有插件。
 *   2) 工具栏用 node.addDOMWidget(...{serialize:false}) 注入，前端 serialiseWidgetValues
 *      会跳过 serialize===false 的 widget，因此 widgets_values 位置不偏移、不进工作流 JSON。
 *   3) 核心多行文本控件是 type="customtext" 的 DOM widget，element 为 HTMLTextAreaElement，
 *      options.getValue / options.setValue 直连 widget state store；写回时同时更新 textarea
 *      并派发 input/change 事件，保证 Vue 状态与工作流保存同步。
 *   4) 定位用 textarea 原生 setSelectionRange（只选中，不改文本），按行高估算滚动位置。
 *   5) 色值全部用 ComfyUI 前端 :root 主题变量，兜底值取自 main-Bm68LjTv.css。
 */
import { app } from "../../../scripts/app.js";

const TARGET_TYPES = new Set(["PrimitiveStringMultiline", "CLIPTextEncode", "CR Text"]);
const EXT_NAME = "Prompt2.SearchReplace";
const WIDGET_NAME = "__p2_search_bar";
const STYLE_ID = "prompt2-search-replace-style";
const COLLAPSE_KEY = "Prompt2.SearchBarCollapsed";
const BAR_H = 34;
const MINI_H = 24;

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
.p2-bar{box-sizing:border-box;width:100%;display:flex;align-items:center;gap:5px;
  padding:0 6px;height:${BAR_H}px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;
  background:var(--node-header,var(--color-charcoal-700,#202121));
  border:1px solid var(--node-border,var(--color-charcoal-100,#55565e));
  border-radius:var(--node-widget-radius,.375rem);
  color:var(--fg-color,var(--foreground,#fff));font-family:inherit;}
.p2-bar::-webkit-scrollbar{display:none}
.p2-mini{box-sizing:border-box;width:100%;display:flex;align-items:center;gap:6px;
  padding:0 6px;height:${MINI_H}px;
  background:var(--node-header,var(--color-charcoal-700,#202121));
  border:1px solid var(--node-border,var(--color-charcoal-100,#55565e));
  border-radius:var(--node-widget-radius,.375rem);
  color:var(--descrip-text,var(--color-smoke-800,#8a8a8a));font-family:inherit;font-size:11px;}
.p2-bar *, .p2-mini *{box-sizing:border-box}
.p2-btn{
  height:24px;padding:0 9px;border:1px solid var(--node-border,var(--color-charcoal-100,#55565e));
  border-radius:4px;background:var(--component-node-widget-background,var(--input,var(--color-charcoal-400,#313235)));
  color:var(--fg-color,var(--foreground,#fff));font-size:11px;font-family:inherit;
  cursor:pointer;white-space:nowrap;flex:0 0 auto;line-height:1;}
.p2-btn:hover:not(:disabled){background:var(--color-charcoal-300,#3c3d42)}
.p2-btn:disabled{opacity:.4;cursor:not-allowed}
.p2-btn.primary{background:var(--primary,var(--color-azure-600,#0b8ce9));
  border-color:var(--primary,var(--color-azure-600,#0b8ce9));color:#fff}
.p2-btn.primary:hover:not(:disabled){filter:brightness(1.12)}
.p2-btn.icon{width:24px;padding:0;font-size:12px}
.p2-mini-btn{height:20px;width:24px;padding:0;margin-left:auto;border:1px solid var(--node-border,var(--color-charcoal-100,#55565e));
  border-radius:4px;background:var(--component-node-widget-background,var(--input,var(--color-charcoal-400,#313235)));
  color:var(--fg-color,var(--foreground,#fff));font-size:11px;font-family:inherit;
  cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;}
.p2-input{
  height:24px;border:1px solid var(--node-border,var(--color-charcoal-100,#55565e));
  border-radius:4px;padding:0 8px;font-size:12px;font-family:inherit;outline:none;flex:0 0 auto;
  background:var(--component-node-widget-background,var(--input,var(--color-charcoal-400,#313235)));
  color:var(--fg-color,var(--foreground,#fff));}
.p2-input:focus{border-color:var(--primary,var(--color-azure-600,#0b8ce9))}
.p2-input::placeholder{color:var(--descrip-text,var(--color-smoke-800,#8a8a8a))}
.p2-input.search{width:168px}
.p2-input.replace{width:150px}
.p2-count{font-size:11px;min-width:34px;text-align:center;flex:0 0 auto;
  font-variant-numeric:tabular-nums;color:var(--node-foreground,var(--color-smoke-700,#a0a0a0))}
.p2-count.hit{color:#69b7ff}
.p2-sep{width:1px;height:18px;background:var(--node-border,var(--color-charcoal-100,#55565e));
  margin:0 3px;flex:0 0 auto}
.p2-close{margin-left:auto}
/* 命中高亮：textarea 未聚焦时 setSelectionRange 不绘制选区，
 * CSS Custom Highlight API 对 textarea 也不生效，因此叠一层透明镜像只画底色。 */
.p2-hl-overlay{position:absolute;pointer-events:none;overflow:hidden;z-index:1;
  background:transparent;color:transparent}
.p2-hl-overlay mark.p2-hl{background:rgba(11,140,233,.34);color:transparent;border-radius:2px}
.p2-hl-overlay mark.p2-hl.cur{background:rgba(255,149,0,.42);color:transparent;border-radius:2px;
  box-shadow:inset 0 0 0 1px rgba(255,190,80,.95)}
`;
  document.head.appendChild(style);
}

function findTextWidget(node) {
  let fallback = null;
  for (const w of node.widgets || []) {
    if (!w || w.hidden) continue;
    const el = w.element || w.inputEl;
    if (!el || el.tagName !== "TEXTAREA") continue;
    // CLIPTextEncode 的正文控件名为 text；优先命中它，避免误抓其他多行控件
    if (w.name === "text") return { widget: w, ta: el };
    if (!fallback) fallback = { widget: w, ta: el };
  }
  return fallback;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function computeMatches(text, q) {
  if (!q) return [];
  let re;
  try { re = new RegExp(escapeRegExp(q), "gi"); } catch (e) { return []; }
  const out = [];
  let m, guard = 0;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) { re.lastIndex++; continue; }
    out.push({ start: m.index, end: m.index + m[0].length });
    if (++guard > 5000) break;
  }
  return out;
}

function build(node, found) {
  injectStyles();
  const { widget: textWidget, ta } = found;

  let collapsed = false;
  try { collapsed = localStorage.getItem(COLLAPSE_KEY) === "1"; } catch (e) { /* 忽略 */ }
  let matches = [];
  let cur = -1;
  let query = "";

  const bar = document.createElement("div");
  bar.className = "p2-bar";

  const inpSearch = document.createElement("input");
  inpSearch.type = "text";
  inpSearch.className = "p2-input search";
  inpSearch.placeholder = "查找… 实时定位";
  inpSearch.spellcheck = false;
  bar.appendChild(inpSearch);

  const count = document.createElement("span");
  count.className = "p2-count";
  count.textContent = "0/0";
  bar.appendChild(count);

  const btnPrev = document.createElement("button");
  btnPrev.type = "button";
  btnPrev.className = "p2-btn";
  btnPrev.textContent = "▲ 上一个";
  btnPrev.title = "上一个匹配 (↑ / Shift+Enter，工具栏内均可)";
  bar.appendChild(btnPrev);

  const btnNext = document.createElement("button");
  btnNext.type = "button";
  btnNext.className = "p2-btn";
  btnNext.textContent = "▼ 下一个";
  btnNext.title = "下一个匹配 (↓ / Enter，工具栏内均可)";
  bar.appendChild(btnNext);

  const sep = document.createElement("span");
  sep.className = "p2-sep";
  bar.appendChild(sep);

  const inpReplace = document.createElement("input");
  inpReplace.type = "text";
  inpReplace.className = "p2-input replace";
  inpReplace.placeholder = "替换为… Alt+Enter 替换";
  inpReplace.spellcheck = false;
  bar.appendChild(inpReplace);

  const btnReplace = document.createElement("button");
  btnReplace.type = "button";
  btnReplace.className = "p2-btn primary";
  btnReplace.textContent = "替换";
  btnReplace.title = "替换当前匹配 (Alt+Enter，工具栏内均可)";
  bar.appendChild(btnReplace);

  const btnReplaceAll = document.createElement("button");
  btnReplaceAll.type = "button";
  btnReplaceAll.className = "p2-btn";
  btnReplaceAll.textContent = "全部替换";
  btnReplaceAll.title = "替换全部匹配 (Ctrl+Enter，工具栏内均可)";
  bar.appendChild(btnReplaceAll);

  const btnClose = document.createElement("button");
  btnClose.type = "button";
  btnClose.className = "p2-btn icon p2-close";
  btnClose.textContent = "▲";
  btnClose.title = "收起查找替换栏 (Esc)";
  bar.appendChild(btnClose);

  // 收起后的迷你条：ComfyUI 节点标题栏由 canvas 绘制，无法插入 DOM 按钮，
  // 因此在工具栏原位置保留 24px 迷你入口，随时点开，不依赖标题栏改造。
  const mini = document.createElement("div");
  mini.className = "p2-mini";
  const btnOpen = document.createElement("button");
  btnOpen.type = "button";
  btnOpen.className = "p2-mini-btn";
  btnOpen.textContent = "▼";
  btnOpen.title = "展开查找替换栏";
  const miniLabel = document.createElement("span");
  miniLabel.textContent = "查找替换";
  mini.appendChild(miniLabel);
  mini.appendChild(btnOpen);

  // 阻止画布抢走工具栏的鼠标/滚轮/键盘事件（捕获阶段只拦 canvas 冒泡，不影响输入框自身处理）
  for (const ev of ["pointerdown", "pointerup", "wheel", "keydown", "keyup"]) {
    bar.addEventListener(ev, (e) => e.stopPropagation());
    mini.addEventListener(ev, (e) => e.stopPropagation());
  }

  function getText() {
    try {
      if (typeof textWidget.options?.getValue === "function") {
        const v = textWidget.options.getValue();
        if (typeof v === "string") return v;
      }
    } catch (e) { /* 忽略 */ }
    return ta.value || "";
  }

  function setText(v) {
    ta.value = v;
    try {
      if (typeof textWidget.options?.setValue === "function") textWidget.options.setValue(v);
      else if (typeof textWidget.setValue === "function") textWidget.setValue(v);
      else textWidget.value = v;
    } catch (e) { textWidget.value = v; }
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function scrollToMatch(start) {
    try {
      const cs = getComputedStyle(ta);
      const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 13) * 1.55;
      const padTop = parseFloat(cs.paddingTop) || 0;
      const line = getText().slice(0, start).split("\n").length - 1;
      const target = padTop + line * lh - ta.clientHeight / 2 + lh;
      ta.scrollTop = Math.max(0, target);
      overlay.scrollTop = ta.scrollTop;
    } catch (e) { /* 忽略 */ }
  }

  // 透明高亮镜像：与 textarea 同字体/内边距/换行/滚动，文字透明只显示 mark 底色。
  // 未聚焦的 textarea 不会绘制 setSelectionRange 选区，这层镜像保证命中有明显颜色，
  // 且查找框始终保有焦点，可以连续输入关键词。
  const overlay = document.createElement("div");
  overlay.className = "p2-hl-overlay";
  try {
    const parent = ta.parentElement;
    if (parent && getComputedStyle(parent).position === "static") parent.style.position = "relative";
    parent.appendChild(overlay);
  } catch (e) { /* 忽略 */ }

  function syncOverlayGeom() {
    try {
      const cs = getComputedStyle(ta);
      const bl = parseFloat(cs.borderLeftWidth) || 0;
      const br = parseFloat(cs.borderRightWidth) || 0;
      const bt = parseFloat(cs.borderTopWidth) || 0;
      const bb = parseFloat(cs.borderBottomWidth) || 0;
      const st = overlay.style;
      st.left = ta.offsetLeft + "px";
      st.top = ta.offsetTop + "px";
      st.width = (ta.clientWidth + bl + br) + "px";
      st.height = (ta.clientHeight + bt + bb) + "px";
      st.borderWidth = `${bt}px ${br}px ${bb}px ${bl}px`;
      st.borderStyle = "solid";
      st.borderColor = "transparent";
      st.padding = cs.padding;
      st.fontStyle = cs.fontStyle;
      st.fontVariant = cs.fontVariant;
      st.fontWeight = cs.fontWeight;
      st.fontStretch = cs.fontStretch;
      st.fontSize = cs.fontSize;
      st.fontFamily = cs.fontFamily;
      st.lineHeight = cs.lineHeight;
      st.letterSpacing = cs.letterSpacing;
      st.tabSize = cs.tabSize;
      st.textAlign = cs.textAlign;
      st.textIndent = cs.textIndent;
      st.whiteSpace = "pre-wrap";
      st.overflowWrap = cs.overflowWrap;
      st.wordBreak = cs.wordBreak;
      st.boxSizing = "border-box";
    } catch (e) { /* 忽略 */ }
  }

  function paintHighlights() {
    if (!overlay.isConnected) return;
    if (collapsed || !matches.length) { overlay.replaceChildren(); return; }
    syncOverlayGeom();
    const text = getText();
    const frag = document.createDocumentFragment();
    let p = 0;
    matches.forEach((m, i) => {
      if (m.start > p) frag.appendChild(document.createTextNode(text.slice(p, m.start)));
      const mk = document.createElement("mark");
      mk.className = i === cur ? "p2-hl cur" : "p2-hl";
      mk.textContent = text.slice(m.start, m.end);
      frag.appendChild(mk);
      p = m.end;
    });
    if (p < text.length) frag.appendChild(document.createTextNode(text.slice(p)));
    frag.appendChild(document.createTextNode("\n")); // 末尾换行在 div 中会被折叠，补一个保持行高一致
    overlay.replaceChildren(frag);
    overlay.scrollTop = ta.scrollTop;
    overlay.scrollLeft = ta.scrollLeft;
  }

  ta.addEventListener("scroll", () => {
    overlay.scrollTop = ta.scrollTop;
    overlay.scrollLeft = ta.scrollLeft;
  });
  window.addEventListener("resize", syncOverlayGeom);

  // focusTa=false：只选中命中文本并滚动，不抢工具栏输入框的焦点，
  // 否则在查找框里打一个字焦点就跳回文本域，没法连续输入关键词。
  function highlight(focusTa = true) {
    paintHighlights();
    if (cur < 0 || !matches[cur]) return;
    const { start, end } = matches[cur];
    try {
      if (focusTa) ta.focus({ preventScroll: true });
      ta.setSelectionRange(start, end);
    } catch (e) { /* 忽略 */ }
    scrollToMatch(start);
  }

  function updateUI() {
    const total = matches.length;
    count.textContent = total ? `${cur + 1}/${total}` : "0/0";
    count.classList.toggle("hit", total > 0);
    const has = total > 0;
    btnPrev.disabled = btnNext.disabled = btnReplace.disabled = !has;
    btnReplaceAll.disabled = !(query.length > 0 && has);
  }

  function refresh(keepIdx) {
    query = inpSearch.value;
    matches = computeMatches(getText(), query);
    cur = matches.length
      ? (typeof keepIdx === "number" && keepIdx >= 0 ? Math.min(keepIdx, matches.length - 1) : 0)
      : -1;
    updateUI();
  }

  function step(delta, focusTa = true) {
    if (!matches.length) return;
    cur = (cur + delta + matches.length) % matches.length;
    updateUI();
    highlight(focusTa);
  }

  function replaceOne() {
    if (cur < 0 || !matches[cur]) return;
    const { start, end } = matches[cur];
    const text = getText();
    setText(text.slice(0, start) + inpReplace.value + text.slice(end));
    refresh(cur); // 替换后自动定位到下一处（若替换词含查找词则定位到刚替换的结果）
    highlight(false);
  }

  function replaceAll() {
    if (!query) return;
    const rep = inpReplace.value;
    let re;
    try { re = new RegExp(escapeRegExp(query), "gi"); } catch (e) { return; }
    setText(getText().replace(re, () => rep)); // 用函数避免 $& 等特殊替换序列被解释
    refresh(0);
    if (matches.length) highlight(false);
  }

  inpSearch.addEventListener("input", () => { refresh(); highlight(false); });
  inpReplace.addEventListener("input", () => updateUI());
  btnPrev.addEventListener("click", () => step(-1, false));
  btnNext.addEventListener("click", () => step(1, false));
  btnReplace.addEventListener("click", replaceOne);
  btnReplaceAll.addEventListener("click", replaceAll);

  // 工具栏内统一快捷键：查找框和替换框都能直接定位/替换，不必来回切焦点或点按钮。
  // ↑ 上一个 · ↓ 下一个（单行输入框上下键原生无作用，零冲突；左右键留给光标移动）
  // Enter 下一个 · Shift+Enter 上一个 · Alt+Enter 替换当前 · Ctrl+Enter 全部替换 · Esc 收起
  function onBarKey(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setCollapsed(true); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
      e.preventDefault(); e.stopPropagation();
      inpSearch.focus(); inpSearch.select();
      return;
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault(); e.stopPropagation();
      step(e.key === "ArrowUp" ? -1 : 1, false);
      return;
    }
    // Tab 在查找框/替换框之间一步直达（中间跳过「上一个/下一个」按钮）
    if (e.key === "Tab") {
      e.preventDefault(); e.stopPropagation();
      if (e.target === inpSearch) inpReplace.focus();
      else inpSearch.focus();
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    if (e.altKey) replaceOne();
    else if (e.ctrlKey || e.metaKey) replaceAll();
    else step(e.shiftKey ? -1 : 1, false);
  }
  inpSearch.addEventListener("keydown", onBarKey);
  inpReplace.addEventListener("keydown", onBarKey);

  // 键盘唤起：焦点在提示词正文或工具栏内时，Ctrl+F / F3 / Alt+Q 直接展开并聚焦查找框，
  // 不必点左侧 🔍 图标。document 捕获阶段拦截，优先于 ComfyUI 全局快捷键与浏览器查找。
  // Alt+Q 是浏览器不占用的兜底键（部分浏览器/嵌入环境会在页面之前吞掉 Ctrl+F / F3）。
  // F3 已展开时顺手跳下一处（Shift+F3 上一个），沿用记事本/IDE 习惯。
  const onOpenKey = (e) => {
    const ae = document.activeElement;
    if (ae !== ta && !bar.contains(ae) && !mini.contains(ae)) return;
    const isF = (e.code === "KeyF" || (e.key && e.key.toLowerCase() === "f"));
    const isCtrlF = isF && (e.ctrlKey || e.metaKey) && !e.altKey;
    const isAltQ = e.altKey && !e.ctrlKey && !e.metaKey && (e.code === "KeyQ" || (e.key && e.key.toLowerCase() === "q"));
    const isF3 = e.key === "F3" || e.code === "F3";
    if (!isCtrlF && !isF3 && !isAltQ) return;
    e.preventDefault();
    e.stopPropagation();
    if (isF3 && !collapsed) { step(e.shiftKey ? -1 : 1, false); return; }
    setCollapsed(false);
    inpSearch.focus();
    inpSearch.select();
  };
  document.addEventListener("keydown", onOpenKey, true);

  function setCollapsed(v) {
    collapsed = !!v;
    paintHighlights();
    bar.style.display = collapsed ? "none" : "flex";
    mini.style.display = collapsed ? "flex" : "none";
    try { localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0"); } catch (e) { /* 忽略 */ }
    if (domWidget) {
      domWidget.getMinHeight = () => (collapsed ? MINI_H : BAR_H);
      domWidget.getMaxHeight = () => (collapsed ? MINI_H : BAR_H);
    }
    node.setDirtyCanvas?.(true, true);
    if (collapsed) {
      // 收起后焦点还给提示词正文，方便继续编辑，也保证下次 Ctrl+F 能再次唤起
      try { ta.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
    } else {
      inpSearch.focus();
      refresh();
      highlight(false);
    }
  }

  btnClose.addEventListener("click", () => setCollapsed(true));
  btnOpen.addEventListener("click", () => setCollapsed(false));

  // bar 与 mini 放进同一个宿主容器，DOM widget 的 element 恒定不变，
  // 收起/展开只切换两个子元素的 display，避免 Vue 重渲染时挂错节点。
  const host = document.createElement("div");
  host.className = "p2-host";
  host.style.cssText = "box-sizing:border-box;width:100%;";
  host.appendChild(bar);
  host.appendChild(mini);

  const domWidget = node.addDOMWidget(WIDGET_NAME, "prompt2_search", host, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => (collapsed ? MINI_H : BAR_H),
    getMaxHeight: () => (collapsed ? MINI_H : BAR_H),
  });
  domWidget.serialize = false;
  if (domWidget.options) domWidget.options.serialize = false;

  // 放到 widgets 首位，使工具栏出现在提示词文本域上方（对应草稿红框位置）。
  // serialize:false 已被 serialiseWidgetValues 跳过，不会造成 widgets_values 位置偏移。
  const idx = (node.widgets || []).indexOf(domWidget);
  if (idx > 0) {
    node.widgets.splice(idx, 1);
    node.widgets.splice(0, 0, domWidget);
  }

  setCollapsed(collapsed);
}

function attach(node) {
  if (!node || !TARGET_TYPES.has(node.type) || node._p2Attached) return;
  let tries = 0;
  const tryAttach = () => {
    if (node._p2Attached || !node.graph) return;
    const found = findTextWidget(node);
    if (!found) {
      if (++tries <= 60) requestAnimationFrame(tryAttach);
      return;
    }
    node._p2Attached = true;
    try { build(node, found); } catch (e) { console.warn(EXT_NAME, e); }
  };
  requestAnimationFrame(tryAttach);
}

app.registerExtension({
  name: EXT_NAME,
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (!TARGET_TYPES.has(nodeData?.name)) return;
    const orig = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const r = orig?.apply(this, arguments);
      attach(this);
      return r;
    };
  },
  nodeCreated(node) {
    attach(node);
  },
});
