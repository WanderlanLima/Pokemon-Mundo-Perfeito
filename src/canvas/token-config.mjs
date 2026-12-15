/**
 * Modal de configuração visual do token: prévia ao vivo, nome/imagem/escala/cor, PV (pelo sistema),
 * visibilidade e aparência, aura animada e vínculo com o Treinador (Pokémon).
 * Grava: nome/imagem/escala no próprio TokenDocument (campos do Foundry), o resto em flags visuais.
 * PV atual muda por applyDamage; PV temporário no campo do sistema; PV máximo é calculado pela ficha.
 */
import { AURA_PRESETS, AURA_CATEGORIES, AURA_ENGINES, auraPreset, clampAura, LINK_STYLES } from "../rules/aura-catalog.mjs";
import { fxOf, setFx, isPokemon, hpOf, T, esc } from "./fx-common.mjs";

let open = null;

export function closeTokenConfig() {
  open?.remove();
  open = null;
}

const sw = (name, label, on) => `<label class="pmp-switch"><input type="checkbox" name="${name}" ${on ? "checked" : ""}><span class="track"></span>${esc(label)}</label>`;
const range = (name, label, v, min, max, step) => `<label class="pmp-range"><span>${esc(label)} <output>${v}</output></span><input type="range" name="${name}" min="${min}" max="${max}" step="${step}" value="${v}"></label>`;

function html(doc) {
  const fx = fxOf(doc);
  const actor = doc.actor;
  const hp = hpOf(actor);
  const scale = Math.abs(doc.texture?.scaleX ?? 1);
  const presetOpts = AURA_CATEGORIES.map(c => `<optgroup label="${esc(c.name)}">${AURA_PRESETS.filter(p => p.category === c.name)
    .map(p => `<option value="${p.id}" ${fx.aura.preset === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</optgroup>`).join("");
  const engineOpts = AURA_ENGINES.map(e => `<option value="${e}" ${fx.aura.engine === e ? "selected" : ""}>${e}</option>`).join("");
  const linkOpts = Object.entries(LINK_STYLES).map(([k, [n]]) => `<option value="${k}" ${fx.link.style === k ? "selected" : ""}>${esc(n)}</option>`).join("");
  return `<div class="pmp-tc-window">
    <header data-drag><h3><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(T("PMP.TokenFx.config"))}</h3><button type="button" data-close class="ic"><i class="fa-solid fa-xmark"></i></button></header>
    <div class="pmp-tc-body">
      <div class="pmp-tc-preview"><div class="grid"><div class="aura"></div><div class="tok"><img src="${esc(doc.texture?.src ?? actor?.img)}" alt=""></div></div></div>
      <form class="pmp-tc-form">
        <label>${esc(T("PMP.TokenFx.name"))} <input type="text" name="name" value="${esc(doc.name)}"></label>
        <label>${esc(T("PMP.TokenFx.image"))} <span class="row"><input type="text" name="img" value="${esc(doc.texture?.src ?? "")}"><button type="button" data-pick><i class="fa-solid fa-folder-open"></i></button></span></label>
        <div class="row2">
          ${range("scale", T("PMP.TokenFx.scale"), scale, 0.25, 5, 0.05)}
          <label>${esc(T("PMP.TokenFx.color"))} <input type="color" name="borderColor" value="${esc(fx.borderColor || "#38bdf8")}"></label>
          <button type="button" data-snap><i class="fa-solid fa-border-all"></i> ${esc(T("PMP.TokenFx.snap"))}</button>
        </div>
        <fieldset><legend>PV</legend><div class="row3">
          <label>${esc(T("PMP.TokenFx.hpCurrent"))} <input type="number" name="hpValue" value="${hp.value}" min="0"></label>
          <label>${esc(T("PMP.TokenFx.hpMax"))} <input type="number" value="${hp.max}" disabled data-tooltip="${esc(T("PMP.TokenFx.hpMaxHint"))}"></label>
          <label>${esc(T("PMP.TokenFx.hpTemp"))} <input type="number" name="hpTemp" value="${hp.temp}" min="0"></label>
        </div></fieldset>
        <details open><summary>${esc(T("PMP.TokenFx.visibility"))}</summary><div class="switches">
          ${sw("showBorder", T("PMP.TokenFx.showBorder"), fx.showBorder)}
          ${sw("showHpBar", T("PMP.TokenFx.showHpBar"), fx.showHpBar)}
          ${sw("hideHpBarOutOfCombat", T("PMP.TokenFx.hideOutOfCombat"), fx.hideHpBarOutOfCombat)}
          ${sw("showHpText", T("PMP.TokenFx.showHpText"), fx.showHpText)}
          ${sw("allowTransparency", T("PMP.TokenFx.transparency"), fx.allowTransparency)}
        </div></details>
        <details><summary>${esc(T("PMP.TokenFx.aura"))}</summary>
          ${sw("aura.enabled", T("PMP.TokenFx.auraOn"), fx.aura.enabled)}
          <label>${esc(T("PMP.TokenFx.preset"))} <select name="aura.preset"><option value="">—</option>${presetOpts}</select></label>
          <label>${esc(T("PMP.TokenFx.engine"))} <select name="aura.engine">${engineOpts}</select></label>
          ${range("aura.scale", T("PMP.TokenFx.scale"), fx.aura.scale, 0.25, 3, 0.05)}
          ${range("aura.intensity", T("PMP.TokenFx.intensity"), fx.aura.intensity, 0, 2, 0.05)}
          ${range("aura.speed", T("PMP.TokenFx.speed"), fx.aura.speed, 0, 3, 0.05)}
          ${range("aura.opacity", T("PMP.TokenFx.opacity"), fx.aura.opacity, 0, 1, 0.05)}
          ${range("aura.particles", T("PMP.TokenFx.particles"), fx.aura.particles, 0, 120, 1)}
          <div class="row2"><label>${esc(T("PMP.TokenFx.color1"))} <input type="color" name="aura.color" value="${esc(fx.aura.color)}"></label>
          <label>${esc(T("PMP.TokenFx.color2"))} <input type="color" name="aura.color2" value="${esc(fx.aura.color2)}"></label></div>
        </details>
        ${isPokemon(actor) ? `<details><summary>${esc(T("PMP.TokenFx.link"))}</summary>
          ${sw("link.enabled", T("PMP.TokenFx.linkOn"), fx.link.enabled)}
          <label>${esc(T("PMP.TokenFx.linkStyle"))} <select name="link.style">${linkOpts}</select></label>
          ${range("link.intensity", T("PMP.TokenFx.intensity"), fx.link.intensity, 0, 2, 0.05)}
          ${range("link.width", T("PMP.TokenFx.width"), fx.link.width, 1, 12, 0.5)}
          <label>${esc(T("PMP.TokenFx.color"))} <input type="color" name="link.color" value="${esc(fx.link.color)}"></label>
        </details>` : ""}
      </form>
    </div>
    <footer><button type="button" data-cancel>${esc(T("Cancel"))}</button><button type="button" data-save class="primary"><i class="fa-solid fa-floppy-disk"></i> ${esc(T("PMP.TokenFx.save"))}</button></footer>
  </div>`;
}

/** Lê o formulário. */
function readForm(form) {
  const out = { aura: {}, link: {} };
  for (const el of form.elements) {
    if (!el.name) continue;
    const v = el.type === "checkbox" ? el.checked : el.type === "range" || el.type === "number" ? Number(el.value) : el.value;
    const [a, b] = el.name.split(".");
    if (b) out[a][b] = v; else out[a] = v;
  }
  return out;
}

function updatePreview(root, data) {
  const tok = root.querySelector(".tok");
  const img = tok.querySelector("img");
  img.src = data.img || img.src;
  tok.style.setProperty("--scale", Math.min(2, data.scale));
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
}

export function openTokenConfig(doc) {
  if (!doc?.isOwner) return ui.notifications.warn(T("PMP.TokenFx.notOwner"));
  closeTokenConfig();
  const root = document.createElement("div");
  root.className = "pmp-tc";
  root.innerHTML = html(doc);
  document.body.appendChild(root);
  open = root;
  for (const ev of ["pointerdown", "wheel", "keydown"]) root.addEventListener(ev, e => e.stopPropagation());
  const form = root.querySelector("form");
  const refresh = () => updatePreview(root, readForm(form));
  form.addEventListener("input", refresh);
  form.querySelector("[name='aura.preset']").addEventListener("change", ev => {
    const p = auraPreset(ev.target.value);
    if (!p) return;
    for (const k of ["engine", "scale", "intensity", "speed", "opacity", "particles", "color", "color2"]) {
      const el = form.elements[`aura.${k}`];
      if (el) el.value = p[k];
    }
    form.elements["aura.enabled"].checked = true;
    refresh();
  });
  form.querySelector("[name='link.style']")?.addEventListener("change", ev => {
    form.elements["link.color"].value = LINK_STYLES[ev.target.value]?.[2] ?? form.elements["link.color"].value;
    refresh();
  });
  root.querySelector("[data-pick]").addEventListener("click", () => {
    const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
    new FP({ type: "image", current: form.elements.img.value, callback: path => { form.elements.img.value = path; refresh(); } }).render(true);
  });
  root.querySelector("[data-snap]").addEventListener("click", async () => {
    const p = canvas.grid.getSnappedPoint ? canvas.grid.getSnappedPoint({ x: doc.x, y: doc.y }, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_VERTEX }) : { x: doc.x, y: doc.y };
    await doc.update({ x: p.x, y: p.y });
  });
  const close = () => closeTokenConfig();
  root.querySelector("[data-close]").addEventListener("click", close);
  root.querySelector("[data-cancel]").addEventListener("click", close);
  root.querySelector("[data-save]").addEventListener("click", async () => {
    const d = readForm(form);
    const mirror = fxOf(doc).mirrored;
    const sx = Math.sign(doc.texture?.scaleX ?? 1) || 1;
    await doc.update({ name: d.name || doc.name, "texture.src": d.img || doc.texture.src, "texture.scaleX": d.scale * sx, "texture.scaleY": d.scale });
    await setFx(doc, {
      mirrored: mirror, borderColor: d.borderColor, showBorder: d.showBorder, showHpBar: d.showHpBar,
      hideHpBarOutOfCombat: d.hideHpBarOutOfCombat, showHpText: d.showHpText, allowTransparency: d.allowTransparency,
      aura: clampAura({ ...fxOf(doc).aura, ...d.aura }),
      ...(isPokemon(doc.actor) ? { link: { ...fxOf(doc).link, ...d.link } } : {})
    });
    // PV pelo sistema.
    const actor = doc.actor;
    if (actor?.isOwner) {
      const hp = hpOf(actor);
      if (Number.isFinite(d.hpValue) && d.hpValue !== hp.value) await actor.applyDamage(hp.value - d.hpValue);
      if (Number.isFinite(d.hpTemp) && d.hpTemp !== hp.temp) await actor.update({ "system.attributes.hp.temp": Math.max(0, d.hpTemp) });
    }
    close();
  });
  // Arrastar a janela.
  const win = root.querySelector(".pmp-tc-window");
  root.querySelector("[data-drag]").addEventListener("pointerdown", ev => {
    if (ev.target.closest("button")) return;
    const r = win.getBoundingClientRect();
    const sx = ev.clientX - r.left, sy = ev.clientY - r.top;
    const move = e => { win.style.left = `${e.clientX - sx}px`; win.style.top = `${e.clientY - sy}px`; win.style.transform = "none"; };
    const up = () => { document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  });
  refresh();
  return root;
}

