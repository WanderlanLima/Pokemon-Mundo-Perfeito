/**
 * Modal de configuração visual do token (layout do protótipo): prévia ao vivo, nome, imagem, ajustar ao
 * grid, escala, cor do indicador, visibilidade e aparência, vínculo com o Treinador (Pokémon), aura
 * animada (catálogo de 100) e controle de PV (pelo sistema).
 * Grava: nome/imagem/escala no próprio TokenDocument (campos do Foundry), o resto em flags visuais.
 * PV atual muda por applyDamage; PV temporário no campo do sistema; PV máximo é calculado pela ficha.
 */
import { AURA_PRESETS, AURA_CATEGORIES, auraPreset, clampAura, LINK_STYLES } from "../rules/aura-catalog.mjs";
import { scaleLabel } from "../rules/token-fx.mjs";
import { fxOf, setFx, isPokemon, hpOf, T, esc } from "./fx-common.mjs";

let open = null;
const SWATCHES = ["#3b82f6", "#ef4444", "#10b981", "#a855f7", "#f59e0b"];

export function closeTokenConfig() {
  if (!open) return;
  const el = open;
  open = null;
  el.classList.add("closing");
  setTimeout(() => el.remove(), 200);
}

const sw = (name, label, hint, on, cls = "") => `<label class="pmp-card pmp-switch ${cls}">
  <span class="txt"><b>${esc(label)}</b>${hint ? `<small>${esc(hint)}</small>` : ""}</span>
  <input type="checkbox" name="${name}" ${on ? "checked" : ""}><span class="track"></span></label>`;
const range = (name, label, v, min, max, step) => `<label class="pmp-range"><span>${esc(label)} <output>${v}</output></span><input type="range" name="${name}" min="${min}" max="${max}" step="${step}" value="${v}"></label>`;

function html(doc) {
  const fx = fxOf(doc);
  const actor = doc.actor;
  const hp = hpOf(actor);
  const scale = Math.abs(doc.texture?.scaleX ?? 1);
  const color = fx.borderColor || "#3b82f6";
  const linkOpts = Object.entries(LINK_STYLES).map(([k, [n]]) => `<option value="${k}" ${fx.link.style === k ? "selected" : ""}>${esc(n)}</option>`).join("");
  const linkColor = fx.link.color || LINK_STYLES[fx.link.style]?.[2] || "#f43f5e";
  const swatches = SWATCHES.map(c => `<button type="button" class="sw ${c === color ? "on" : ""}" data-swatch="${c}" style="--c:${c}" aria-label="${c}"></button>`).join("");
  return `<div class="pmp-tc-window">
    <header><h3><i class="fa-solid fa-gear"></i> ${esc(T("PMP.TokenFx.configTitle").toUpperCase())}</h3><button type="button" data-close class="x" aria-label="${esc(T("Close"))}"><i class="fa-solid fa-xmark"></i></button></header>
    <form class="pmp-tc-body" autocomplete="off">
      <div class="pmp-card pmp-tc-top">
        <div class="pmp-tc-preview"><div class="aura"></div><div class="tok"><img src="${esc(doc.texture?.src ?? actor?.img)}" alt=""></div><span class="tag">${esc(T("PMP.TokenFx.preview").toUpperCase())}</span></div>
        <div class="nm"><span class="k">${esc(T("PMP.TokenFx.tokenName").toUpperCase())}</span><input type="text" name="name" value="${esc(doc.name)}">
          <small>${esc(T("PMP.TokenFx.previewHint"))}</small></div>
      </div>
      <div class="pmp-tc-sec"><span class="k">${esc(T("PMP.TokenFx.changeImage").toUpperCase())}</span>
        <input type="text" name="img" value="${esc(doc.texture?.src ?? "")}" class="mono">
        <button type="button" class="pmp-tc-wide" data-pick><i class="fa-solid fa-arrow-up-from-bracket"></i> ${esc(T("PMP.TokenFx.loadImage"))}</button></div>
      ${sw("snap", T("PMP.TokenFx.snap"), T("PMP.TokenFx.snapHint"), true)}
      <div class="pmp-card pmp-tc-scale">
        <div class="row"><b>${esc(T("PMP.TokenFx.scale"))}</b><span class="lbl" data-scale-label></span></div>
        <div class="row"><input type="range" name="scale" min="0.25" max="5" step="0.05" value="${scale}"><input type="number" name="scaleN" min="0.25" max="5" step="0.05" value="${scale}"></div>
      </div>
      <div class="pmp-tc-sec"><span class="k">${esc(T("PMP.TokenFx.indicatorColor").toUpperCase())}</span>
        <div class="swatches">${swatches}<label class="sw add" aria-label="${esc(T("PMP.TokenFx.color"))}">+<input type="color" name="borderColor" value="${esc(color)}"></label></div></div>
      <details class="pmp-acc gold"><summary><i class="fa-regular fa-eye"></i><span>${esc(T("PMP.TokenFx.visibility").toUpperCase())}</span><em>${esc(T("PMP.TokenFx.adjustTag").toUpperCase())}</em><i class="fa-solid fa-chevron-right chev"></i></summary>
        <div class="in">
          ${sw("showBorder", T("PMP.TokenFx.showBorder"), "", fx.showBorder)}
          ${sw("allowTransparency", T("PMP.TokenFx.transparency"), "", fx.allowTransparency)}
          ${sw("showHpBar", T("PMP.TokenFx.showHpBar"), "", fx.showHpBar)}
          ${sw("hideHpBarOutOfCombat", T("PMP.TokenFx.hideOutOfCombat"), "", fx.hideHpBarOutOfCombat)}
          ${sw("showHpText", T("PMP.TokenFx.showHpText"), "", fx.showHpText)}
        </div></details>
      ${isPokemon(actor) ? `<details class="pmp-acc red" data-link><summary><i class="fa-solid fa-shuffle"></i><span>${esc(T("PMP.TokenFx.link").toUpperCase())}</span><em data-link-tag></em><i class="fa-solid fa-chevron-right chev"></i></summary>
        <div class="in">
          ${sw("link.enabled", T("PMP.TokenFx.linkOn"), T("PMP.TokenFx.linkHint"), fx.link.enabled, "red")}
          <label class="pmp-tc-sec"><span class="k">${esc(T("PMP.TokenFx.linkStyle").toUpperCase())}</span><select name="link.style">${linkOpts}</select></label>
          ${range("link.intensity", T("PMP.TokenFx.intensity"), fx.link.intensity, 0, 2, 0.05)}
          ${range("link.width", T("PMP.TokenFx.width"), fx.link.width, 1, 12, 0.5)}
          <label class="pmp-tc-sec inline"><span class="k">${esc(T("PMP.TokenFx.color").toUpperCase())}</span><input type="color" name="link.color" value="${esc(linkColor)}"></label>
        </div></details>` : ""}
      <div class="pmp-tc-sec"><span class="k">${esc(T("PMP.TokenFx.auraTitle").toUpperCase())}</span>
        <div class="pmp-tc-aura">
          <button type="button" class="pick" data-aura-pick><i class="fa-solid fa-wand-magic-sparkles"></i><span data-aura-name></span></button>
          <button type="button" class="remove" data-aura-remove>${esc(T("PMP.TokenFx.auraRemove"))}</button>
        </div>
        <input type="hidden" name="aura.enabled" value="${fx.aura.enabled ? "1" : ""}">
        <input type="hidden" name="aura.preset" value="${esc(fx.aura.preset)}">
        <input type="hidden" name="aura.engine" value="${esc(fx.aura.engine)}">
        <div class="pmp-aura-picker" hidden></div>
        <details class="pmp-acc fine" data-aura-fine><summary><i class="fa-solid fa-sliders"></i><span>${esc(T("PMP.TokenFx.auraFine").toUpperCase())}</span><i class="fa-solid fa-chevron-right chev"></i></summary>
          <div class="in">
            ${range("aura.scale", T("PMP.TokenFx.scale"), fx.aura.scale, 0.25, 3, 0.05)}
            ${range("aura.intensity", T("PMP.TokenFx.intensity"), fx.aura.intensity, 0, 2, 0.05)}
            ${range("aura.speed", T("PMP.TokenFx.speed"), fx.aura.speed, 0, 3, 0.05)}
            ${range("aura.opacity", T("PMP.TokenFx.opacity"), fx.aura.opacity, 0, 1, 0.05)}
            ${range("aura.particles", T("PMP.TokenFx.particles"), fx.aura.particles, 0, 120, 1)}
            <div class="colors"><label>${esc(T("PMP.TokenFx.color1"))} <input type="color" name="aura.color" value="${esc(fx.aura.color)}"></label>
            <label>${esc(T("PMP.TokenFx.color2"))} <input type="color" name="aura.color2" value="${esc(fx.aura.color2)}"></label></div>
          </div></details>
      </div>
      <div class="pmp-tc-sec"><span class="k">${esc(T("PMP.TokenFx.hpControl").toUpperCase())}</span>
        <div class="pmp-tc-hp">
          <label><span>${esc(T("PMP.TokenFx.hpCurrent").toUpperCase())}</span><input type="number" name="hpValue" value="${hp.value}" min="0"></label>
          <label><span>${esc(T("PMP.TokenFx.hpMax").toUpperCase())}</span><input type="number" value="${hp.max}" disabled data-tooltip="${esc(T("PMP.TokenFx.hpMaxHint"))}"></label>
          <label class="temp"><span>${esc(T("PMP.TokenFx.hpTemp").toUpperCase())}</span><input type="number" name="hpTemp" value="${hp.temp}" min="0"></label>
        </div></div>
    </form>
    <footer><button type="button" data-save class="primary">${esc(T("PMP.TokenFx.saveDone"))}</button></footer>
  </div>`;
}

/** Lê o formulário. */
function readForm(form) {
  const out = { aura: {}, link: {} };
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    let v = el.type === "checkbox" ? el.checked : el.type === "range" || el.type === "number" ? Number(el.value) : el.value;
    if (el.name === "aura.enabled") v = !!el.value;
    const [a, b] = el.name.split(".");
    if (b) out[a][b] = v; else out[a] = v;
  }
  return out;
}

function updatePreview(root, data) {
  const tok = root.querySelector(".tok");
  const img = tok.querySelector("img");
  if (data.img && img.getAttribute("src") !== data.img) img.src = data.img;
  tok.style.setProperty("--scale", Math.min(1.6, Math.max(0.4, data.scale)));
  tok.style.setProperty("--border", data.borderColor);
  tok.classList.toggle("round", data.showBorder && !data.allowTransparency);
  tok.classList.toggle("png", data.showBorder && data.allowTransparency);
  const au = root.querySelector(".aura");
  au.classList.toggle("on", !!data.aura.enabled);
  au.style.setProperty("--c1", data.aura.color);
  au.style.setProperty("--c2", data.aura.color2);
  au.style.setProperty("--op", data.aura.opacity);
  au.style.setProperty("--sc", data.aura.scale);
  au.style.setProperty("--spd", `${Math.max(0.3, 3 / Math.max(0.1, data.aura.speed))}s`);
  au.dataset.engine = data.aura.engine;
  root.querySelectorAll(".pmp-range").forEach(r => { r.querySelector("output").textContent = r.querySelector("input").value; });
  root.querySelector("[data-scale-label]").textContent = `${data.scale}x (${T(`PMP.TokenFx.size.${scaleLabel(data.scale)}`)})`;
  const preset = auraPreset(data.aura.preset);
  root.querySelector("[data-aura-name]").textContent = data.aura.enabled ? (preset?.name ?? T("PMP.TokenFx.auraCustom")) : T("PMP.TokenFx.auraPick");
  root.querySelector("[data-aura-remove]").disabled = !data.aura.enabled;
  root.querySelector("[data-aura-pick]").classList.toggle("on", !!data.aura.enabled);
  root.querySelector("[data-aura-fine]").hidden = !data.aura.enabled;
  const tag = root.querySelector("[data-link-tag]");
  if (tag) {
    tag.textContent = T(data.link.enabled ? "PMP.TokenFx.on" : "PMP.TokenFx.off").toUpperCase();
    tag.classList.toggle("on", !!data.link.enabled);
  }
  root.querySelectorAll("[data-swatch]").forEach(b => b.classList.toggle("on", b.dataset.swatch === data.borderColor));
}

/** Escolha da aura: categorias + grade com amostras animadas. */
function pickerHTML(cat, current) {
  const cats = AURA_CATEGORIES.map(c => `<button type="button" data-cat="${esc(c.name)}" class="${c.name === cat ? "on" : ""}">${esc(c.name)}</button>`).join("");
  const items = AURA_PRESETS.filter(p => p.category === cat).map(p => `<button type="button" data-preset="${p.id}" class="${p.id === current ? "on" : ""}">
    <i class="dot" data-engine="${p.engine}" style="--c1:${p.color};--c2:${p.color2}"></i><span>${esc(p.name)}</span></button>`).join("");
  return `<div class="cats">${cats}</div><div class="grid">${items}</div>`;
}

export function openTokenConfig(doc) {
  if (!doc?.isOwner) return ui.notifications.warn(T("PMP.TokenFx.notOwner"));
  closeTokenConfig();
  const root = document.createElement("div");
  root.className = "pmp-tc";
  root.innerHTML = html(doc);
  document.body.appendChild(root);
  open = root;
  for (const ev of ["pointerdown", "wheel", "keydown", "touchstart"]) root.addEventListener(ev, e => e.stopPropagation(), { passive: true });
  root.addEventListener("pointerdown", ev => { if (ev.target === root) closeTokenConfig(); });
  root.addEventListener("keydown", ev => { if (ev.key === "Escape") closeTokenConfig(); });
  const form = root.querySelector("form");
  form.addEventListener("submit", ev => ev.preventDefault());
  const refresh = () => updatePreview(root, readForm(form));
  form.addEventListener("input", ev => {
    // Barra e número da escala andam juntos.
    if (ev.target.name === "scale") form.elements.scaleN.value = ev.target.value;
    if (ev.target.name === "scaleN") form.elements.scale.value = ev.target.value;
    refresh();
  });
  root.querySelectorAll("[data-swatch]").forEach(b => b.addEventListener("click", () => { form.elements.borderColor.value = b.dataset.swatch; refresh(); }));
  form.elements["link.style"]?.addEventListener("change", ev => {
    form.elements["link.color"].value = LINK_STYLES[ev.target.value]?.[2] ?? form.elements["link.color"].value;
    refresh();
  });

  // Aura.
  const picker = root.querySelector(".pmp-aura-picker");
  let cat = auraPreset(fxOf(doc).aura.preset)?.category ?? AURA_CATEGORIES[0].name;
  const drawPicker = () => {
    picker.innerHTML = pickerHTML(cat, form.elements["aura.preset"].value);
    picker.querySelectorAll("[data-cat]").forEach(b => b.addEventListener("click", () => { cat = b.dataset.cat; drawPicker(); }));
    picker.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", () => {
      const p = auraPreset(b.dataset.preset);
      if (!p) return;
      form.elements["aura.preset"].value = p.id;
      form.elements["aura.engine"].value = p.engine;
      for (const k of ["scale", "intensity", "speed", "opacity", "particles", "color", "color2"]) {
        const el = form.elements[`aura.${k}`];
        if (el) el.value = p[k];
      }
      form.elements["aura.enabled"].value = "1";
      picker.hidden = true;
      refresh();
    }));
  };
  root.querySelector("[data-aura-pick]").addEventListener("click", () => {
    picker.hidden = !picker.hidden;
    if (!picker.hidden) drawPicker();
  });
  root.querySelector("[data-aura-remove]").addEventListener("click", () => {
    form.elements["aura.enabled"].value = "";
    picker.hidden = true;
    refresh();
  });

  root.querySelector("[data-pick]").addEventListener("click", () => {
    const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
    new FP({ type: "image", current: form.elements.img.value, callback: path => { form.elements.img.value = path; refresh(); } }).render(true);
  });
  root.querySelector("[data-close]").addEventListener("click", closeTokenConfig);
  root.querySelector("[data-save]").addEventListener("click", async () => {
    const d = readForm(form);
    const cur = fxOf(doc);
    const sx = Math.sign(doc.texture?.scaleX ?? 1) || 1;
    const scale = Math.min(5, Math.max(0.25, Number(d.scale) || 1));
    const upd = { name: d.name || doc.name, "texture.src": d.img || doc.texture.src, "texture.scaleX": scale * sx, "texture.scaleY": scale };
    // Ajustar ao grid: encaixa a posição atual no canto da casa.
    if (d.snap && canvas.grid.getSnappedPoint) {
      const p = canvas.grid.getSnappedPoint({ x: doc.x, y: doc.y }, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_VERTEX });
      if (p.x !== doc.x || p.y !== doc.y) Object.assign(upd, { x: p.x, y: p.y });
    }
    await doc.update(upd);
    await setFx(doc, {
      mirrored: cur.mirrored, borderColor: d.borderColor, showBorder: d.showBorder, showHpBar: d.showHpBar,
      hideHpBarOutOfCombat: d.hideHpBarOutOfCombat, showHpText: d.showHpText, allowTransparency: d.allowTransparency,
      aura: clampAura({ ...cur.aura, ...d.aura }),
      ...(isPokemon(doc.actor) ? { link: { ...cur.link, ...d.link } } : {})
    });
    // PV pelo sistema.
    const actor = doc.actor;
    if (actor?.isOwner) {
      const hp = hpOf(actor);
      if (Number.isFinite(d.hpValue) && d.hpValue !== hp.value) await actor.applyDamage(hp.value - d.hpValue);
      if (Number.isFinite(d.hpTemp) && d.hpTemp !== hp.temp) await actor.update({ "system.attributes.hp.temp": Math.max(0, d.hpTemp) });
    }
    closeTokenConfig();
  });
  refresh();
  return root;
}
