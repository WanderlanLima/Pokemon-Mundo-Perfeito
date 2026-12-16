import { spendAction } from "../helpers/actions.mjs";
import { useXItem } from "../helpers/x-items.mjs";
import { SYSTEM_ID } from "../config.mjs";
import { useTraitBerry } from "../helpers/berries.mjs";
import { enrichHTML, renderTemplate, messageOptions } from "../helpers/compat.mjs";
import { useMove } from "./move-workflow.mjs";
import { evaluateFormula } from "../data/fields.mjs";
import { syncClassFeatures } from "../helpers/trainer-items.mjs";
import { onFeatureUse, applyTempHP } from "../helpers/trainer-classes.mjs";
import { useMedicine } from "../helpers/medicine.mjs";
import { featAllowed } from "../rules/trainer-classes.mjs";
import { preMoveCreate, onPokemonFeatDeleted } from "../helpers/pokemon-feats.mjs";
import { trainerOptionUse } from "../helpers/trainer-options.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/** Documento Item: uso (card no chat) e consumo de usos/quantidade. */
export default class PMPItem extends Item {

  /** Ícone padrão por tipo ao criar. */
  static DEFAULT_ICONS = {
    trainerClass: "icons/svg/statue.svg",
    specialization: "icons/svg/target.svg",
    region: "icons/svg/village.svg",
    origin: "icons/svg/book.svg",
    feature: "icons/svg/aura.svg",
    feat: "icons/svg/upgrade.svg",
    gear: "icons/svg/item-bag.svg",
    move: "icons/svg/explosion.svg",
    pokemonAbility: "icons/svg/aura.svg",
    species: "icons/svg/mystery-man.svg"
  };

  /** @override */
  static getDefaultArtwork(itemData) {
    const img = this.DEFAULT_ICONS[itemData?.type];
    return img ? { img } : super.getDefaultArtwork(itemData);
  }

  /** Ação compartilhada que usar este item gasta (pelo tipo de ativação; remédios, itens X e berries: padrão). */
  get sharedActionKind() {
    const map = { action: "std", bonus: "bonus", reaction: "reaction" };
    const t = this.system.activation?.type;
    if (map[t]) return map[t];
    if (this.type === "gear" && ["medicine", "xItem", "berry", "consumable", "pokeball"].includes(this.system.category)) return "std";
    return null;
  }

  /** Usa o item: consome um uso (ou uma unidade, se consumível) e envia o card ao chat. */
  async use({ consume = true, event } = {}) {
    if (this.type === "move") return useMove(this, { event });
    const sys = this.system;
    const updates = {};
    if (consume && sys.uses?.hasUses && sys.uses.value <= 0) {
      ui.notifications.warn(T("PMP.Item.noUses", { name: this.name }));
      return null;
    }
    // Talentos e Habilidades do Treinador com ação própria (Curandeiro, Análise Estratégica, Rastreador…).
    const optionUse = await trainerOptionUse(this);
    if (optionUse?.cancelled) return null;
    if (optionUse?.handled) { await spendItemAction(this); return null; }
    // Habilidades de Classe com efeito (Mentor, Espírito, Somos Uma Equipe, Pokéchef…).
    const classUse = await onFeatureUse(this);
    if (classUse?.cancelled) return null;
    if (classUse?.handled) { await spendItemAction(this); return null; }
    // Remédios: cura, revive, status, PV temporários e PP no Pokémon escolhido.
    if (this.type === "gear" && game.settings.get(SYSTEM_ID, "autoMedicine")) {
      // Berries de atributo (Pomeg, Kelpsy, Qualot, Hondew, Grepa, Tomato).
      const trait = this.system.category === "berry" ? await useTraitBerry(this) : null;
      if (trait) {
        if (trait !== "cancelled") await spendItemAction(this);
        return trait === "cancelled" ? null : trait;
      }
      // Itens-X: +2 estágios, Dire Hit (+1 crítico), Guard Spec (sem reduções por 5 rodadas).
      const x = await useXItem(this);
      if (x) {
        if (x !== "cancelled") await spendItemAction(this);
        return x === "cancelled" ? null : x;
      }
      const med = await useMedicine(this, { consume });
      if (med) {
        if (med !== "cancelled") await spendItemAction(this);
        return med === "cancelled" ? null : med;
      }
    }

    if (consume && sys.uses?.hasUses) {
      if (sys.uses.value <= 0) {
        ui.notifications.warn(T("PMP.Item.noUses", { name: this.name }));
        return null;
      }
      updates["system.uses.value"] = sys.uses.value - 1;
    } else if (consume && this.type === "gear" && sys.consumable) {
      if (sys.quantity <= 0) {
        ui.notifications.warn(T("PMP.Item.noQuantity", { name: this.name }));
        return null;
      }
      updates["system.quantity"] = sys.quantity - 1;
    }
    if (!foundry.utils.isEmpty(updates)) await this.update(updates);
    await spendItemAction(this);
    const message = await this.toChat();
    const formula = classUse?.formula ?? sys.formula;
    if (formula) {
      const roll = new foundry.dice.Roll(formula, this.actor?.getRollData() ?? {});
      await roll.evaluate();
      await roll.toMessage({
        speaker: ChatMessage.implementation.getSpeaker({ actor: this.actor }),
        flavor: `<div class="pmp-roll-flavor"><strong>${this.name}</strong></div>`
      }, messageOptions());
      // Pokéchef: PV temporários nos alvos selecionados.
      if (classUse?.tempHP) {
        const targets = [...(game.user.targets ?? [])].map(t => t.actor).filter(Boolean);
        if (targets.length) {
          const names = await applyTempHP(targets, roll.total, { treatBonus: classUse.treatBonus });
          if (names.length) ui.notifications.info(T("PMP.ClassFx.tempHPApplied", { amount: roll.total, names: names.join(", ") }));
        } else ui.notifications.info(T("PMP.ClassFx.targetForTempHP"));
      }
    }
    return message;
  }

  /** Envia um card do item ao chat. */
  async toChat() {
    const description = await enrichHTML(this.system.description, {
      secrets: this.isOwner, rollData: this.actor?.getRollData() ?? {}, relativeTo: this
    });
    const content = await renderTemplate(`systems/${SYSTEM_ID}/templates/chat/item-card.hbs`, {
      item: this,
      typeLabel: T(CONFIG.Item.typeLabels[this.type]),
      description,
      activation: this.system.activation?.type ? T(CONFIG.PMP.activationTypes[this.system.activation.type]) : null,
      uses: this.system.uses?.hasUses ? { value: this.system.uses.value, max: this.system.uses.maxValue } : null
    });
    return ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor: this.actor }),
      content,
      flags: { [SYSTEM_ID]: { itemUuid: this.uuid } }
    });
  }

  /** Ao criar um item com usos, começa cheio. */
  async _preCreate(data, options, user) {
    if ((await super._preCreate(data, options, user)) === false) return false;
    // Talentos só de Treinador ou só de Pokémon (ícones do livro).
    if (this.type === "feat" && this.parent && !featAllowed(this.system.target, this.parent.type)) {
      if (user?.id === game.user.id) {
        ui.notifications.warn(T("PMP.Feat.notAllowed", { name: this.name, target: T(`PMP.Feat.target.${this.system.target}`), actor: this.parent.name }));
      }
      return false;
    }
    // Incansável: Move novo entra com +1 PP.
    if (this.type === "move" && this.parent?.type === "pokemon") preMoveCreate(this, data);
    const formula = this.system.uses?.max;
    if (!formula || foundry.utils.getProperty(data, "system.uses.value")) return;
    // Fórmulas como "@level" ou "1 + @abilities.wis.mod" usam os dados do ator dono.
    const max = evaluateFormula(formula, this.parent?.getRollData?.() ?? {});
    if (max > 0) this.updateSource({ "system.uses.value": max });
  }

  /** Apagar um item remove as Habilidades que ele concedeu (Classe, Região, Origem…). */
  _onDelete(options, userId) {
    super._onDelete(options, userId);
    if (userId !== game.user.id || !this.actor) return;
    if (this.type === "feat" && this.actor.type === "pokemon") onPokemonFeatDeleted(this.actor, this);
    const granted = this.actor.items.some(i => i.flags?.[SYSTEM_ID]?.grantedBy === this.id);
    if (this.type === "trainerClass" || granted) syncClassFeatures(this.actor);
  }
}

/** Gasta a ação compartilhada do item, em combate (só avisa se faltar). */
async function spendItemAction(item) {
  const kind = item.sharedActionKind;
  if (kind && item.actor && game.combat?.started) await spendAction(item.actor, kind);
}
