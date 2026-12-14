import { SYSTEM_ID } from "../config.mjs";
import { enrichHTML, renderTemplate, messageOptions } from "../helpers/compat.mjs";
import { useMove } from "./move-workflow.mjs";
import { evaluateFormula } from "../data/fields.mjs";
import { syncClassFeatures } from "../helpers/trainer-items.mjs";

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

  /** Usa o item: consome um uso (ou uma unidade, se consumível) e envia o card ao chat. */
  async use({ consume = true, event } = {}) {
    if (this.type === "move") return useMove(this, { event });
    const sys = this.system;
    const updates = {};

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
    const message = await this.toChat();
    if (sys.formula) {
      const roll = new foundry.dice.Roll(sys.formula, this.actor?.getRollData() ?? {});
      await roll.evaluate();
      await roll.toMessage({
        speaker: ChatMessage.implementation.getSpeaker({ actor: this.actor }),
        flavor: `<div class="pmp-roll-flavor"><strong>${this.name}</strong></div>`
      }, messageOptions());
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
    const granted = this.actor.items.some(i => i.flags?.[SYSTEM_ID]?.grantedBy === this.id);
    if (this.type === "trainerClass" || granted) syncClassFeatures(this.actor);
  }
}
