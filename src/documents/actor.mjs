import { saveConditions, skillConditions } from "../helpers/condition-effects.mjs";
import { perceptionLight, cannotBreathe, environmentEnabled } from "../helpers/environment.mjs";
import { guardSpecBlocks } from "../helpers/x-items.mjs";
import { safeguardBlocks, mistBlocks } from "../helpers/continuous-moves.mjs";
import { loseActions } from "../helpers/actions.mjs";
import { heldKeys, heldName, consumeHeld, heldChat } from "../helpers/held-items.mjs";
import { survivalItems } from "../rules/held-items.mjs";
import { incomingDamage, effectiveDefenderKeys, stageChangeMods } from "../rules/abilities.mjs";
import { abilityKeys, abilityName, abilityChat, abilityBlocksStatus, battleFlags, releaseCharms } from "../helpers/abilities.mjs";
import { fieldBlocksStatus, fieldSaveAdvantage } from "../rules/battlefield.mjs";
import { ownerCall } from "../helpers/socket.mjs";
import { battleWeather, battleTerrain, grounded, fieldEnabled } from "../helpers/battlefield.mjs";
import { SYSTEM_ID } from "../config.mjs";
import { d20Roll } from "../dice/d20.mjs";
import { hitDiceRecoveredOnLongRest } from "../rules/trainer.mjs";
import { addStage, emptyStages, stackedDelta, OUT_OF_COMBAT_STAGE_SECONDS } from "../rules/stages.mjs";
import { canApplyStatus, NON_VOLATILE, VOLATILE, CRIT_REMOVES, CONFUSION_DURATION, hitDieFormula, drowsyCanUseMoves, petrifiedDamage, SOCIAL_SKILLS } from "../rules/conditions.mjs";
import { checkConditionDis } from "../rules/condition-effects.mjs";
import { bossConditionGate, bossDecide, bossHas, bossRest } from "../helpers/bosses.mjs";
import { pokemonMaxHP } from "../rules/pokemon.mjs";
import { messageOptions, renderTemplate } from "../helpers/compat.mjs";
import { syncClassFeatures } from "../helpers/trainer-items.mjs";
import { nurseTempHP } from "../helpers/trainer-classes.mjs";
import { terrainSkillBonus, graceExtraRounds } from "../helpers/pokemon-feats.mjs";
import { hitDieHealing } from "../rules/pokemon-feats.mjs";
import { onTrainerRest, onPokemonRest, trainerOptionEffects } from "../helpers/trainer-options.mjs";
import { iceFaceOnHit, colorChangeOnHit, formsOnRest } from "../helpers/forms.mjs";
import { resistBerryDamage, berriesAfterHPDrop, berryOnStatus } from "../helpers/berries.mjs";
import { opportunistReact } from "../helpers/ability-battle.mjs";
import { nextEvolutionLevel } from "../rules/trainer-options.mjs";
import { corrosionTypes, onConditionGained, afterStageChange, mirrorHerb, onFaintExtras } from "../helpers/extras.mjs";
import { releaseTrapsBy } from "../helpers/trapping.mjs";
import { healingBlocked, substituteTakes, substituteShields } from "../helpers/field-effects.mjs";
import { helpFor, consumeHelp } from "../helpers/combat-actions.mjs";
import { uproarBlocks, breakConcentration } from "../helpers/concentration.mjs";
import { nonMoveImmunity, isInstantDeath } from "../rules/damage.mjs";

/** Ajudar (Ação de Combate): vantagem no próximo teste; consome a ajuda. */
async function takeHelp(actor) {
  if (!helpFor(actor, { check: true })) return null;
  await consumeHelp(actor);
  return { adv: 1, dis: 0, notes: [game.i18n.localize("PMP.Economy.helpNote")] };
}

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/** Documento Actor do sistema: rolagens, descansos, dano e cura. */
export default class PMPActor extends Actor {

  /** Padrões do token: Treinadores e Pokémon com dono ficam vinculados; barra de PV. */
  async _preCreate(data, options, user) {
    if ((await super._preCreate(data, options, user)) === false) return false;
    const token = {};
    if (!foundry.utils.hasProperty(data, "prototypeToken.actorLink")) {
      token.actorLink = this.type === "trainer" || (this.type === "pokemon" && !this.system.details?.wild);
    }
    if (!foundry.utils.hasProperty(data, "prototypeToken.bar1.attribute")) token.bar1 = { attribute: "attributes.hp" };
    if (this.type === "trainer" && !foundry.utils.hasProperty(data, "prototypeToken.disposition")) {
      token.disposition = CONST.TOKEN_DISPOSITIONS.FRIENDLY;
    }
    if (!foundry.utils.isEmpty(token)) this.updateSource({ prototypeToken: token });
  }

  /** Mudar o nível do Treinador concede (ou retira) as Habilidades de Classe. */
  _onUpdate(changed, options, userId) {
    super._onUpdate(changed, options, userId);
    if (userId !== game.user.id || !["trainer", "npc"].includes(this.type)) return;
    if (foundry.utils.hasProperty(changed, "system.details.level")) syncClassFeatures(this);
  }

  getRollData() {
    return this.system.getRollData?.() ?? { ...this.system };
  }

  /* -------------------------------------------- */
  /*  Rolagens                                    */
  /* -------------------------------------------- */

  /** Teste de atributo. */
  async rollAbilityCheck(key, { event } = {}) {
    const ability = this.system.abilities[key];
    const label = T(CONFIG.PMP.abilities[key].label);
    const helped = await takeHelp(this);
    // Desanimado (INT/SAB/CAR) e Fraco (FOR/DES/CON).
    const cdis = checkConditionDis({ statuses: this.statuses ?? [], ability: key });
    const sources = { adv: helped ? 1 : 0, dis: cdis.length, notes: [...(helped?.notes ?? []), ...cdis.map(k => `${T(CONFIG.PMP.conditions[k]?.label ?? k)} (${T("PMP.CondFx.dis")})`)] };
    return d20Roll({
      actor: this, event, sources,
      parts: ["@mod"],
      data: { ...this.getRollData(), mod: ability.mod },
      title: T("PMP.Roll.abilityCheck", { ability: label }),
      flags: { type: "ability", key }
    });
  }

  /**
   * Desvantagem por condição (Pokémon): Dormindo → todos os testes de resistência;
   * Paralisado → resistência e perícias de DES; Envenenado → perícias e resistência de CON.
   */
  conditionDisadvantage(kind, ability) {
    if (kind === "save") return saveConditions(this, ability).dis > 0;
    if (kind === "skill") return skillConditions(this, ability).length > 0;
    return false;
  }

  /**
   * Teste de resistência.
   * @param {string} key atributo
   * @param {object} [o]
   * @param {number} [o.mode]   vantagem (1) / desvantagem (−1) / as duas (0) vindas de quem pede o teste
   * @param {Actor} [o.source]  quem causou o teste (Agarrado: o alvo resiste com vantagem)
   */
  async rollSavingThrow(key, { event, mode, bonus = 0, source = null } = {}) {
    const ability = this.system.abilities[key];
    const label = T(CONFIG.PMP.abilities[key].label);
    // Condições (Dormindo, Paralisado, Envenenado, Impedido, Exaustão 3+, humanos atordoados…).
    const cond = saveConditions(this, key, source);
    const sources = { adv: cond.adv + (mode > 0 || mode === 0 ? 1 : 0), dis: cond.dis + (mode < 0 || mode === 0 ? 1 : 0), notes: [...cond.notes] };
    // Tempestade de areia de batalha: tipo Pedra resiste com vantagem.
    if (this.type === "pokemon" && fieldEnabled() && fieldSaveAdvantage({ weather: battleWeather(), types: this.system.typeList ?? [] })) {
      sources.adv += 1;
    }
    if (cond.autoFail) sources.autoFail = T("PMP.CondFx.autoFail", { condition: T(CONFIG.PMP.conditions[cond.autoFail]?.label ?? cond.autoFail) });
    return d20Roll({
      actor: this, event, sources,
      parts: ["@save", bonus ? String(bonus) : ""], reroll: this.system.attributes?.rerollLow ?? 0,
      data: { ...this.getRollData(), save: ability.save ?? ability.mod },
      title: T("PMP.Roll.savingThrow", { ability: label }),
      flags: { type: "save", key }
    });
  }

  /** Teste de perícia. */
  async rollSkill(key, { event } = {}) {
    const skill = this.system.skills[key];
    const ability = this.system.abilities[skill.ability];
    const mult = [0, 1, 2][skill.effective ?? skill.value];
    const parts = ["@mod"];
    if (mult === 1) parts.push("@prof");
    if (mult === 2) parts.push("2 * @prof");
    if (skill.bonus) parts.push("@skillBonus");
    if (this.system.specializationBonus) parts.push("@specBonus");
    // Adepto de Terreno: +2 em Natureza, Percepção e Sobrevivência no terreno escolhido.
    const terrain = terrainSkillBonus(this, key);
    if (terrain) parts.push("@terrainBonus");
    // Mestre do Tipo: Pokémon do tipo escolhido somam 1d4 nas perícias em que são proficientes.
    const typeDie = this.type === "pokemon" && (skill.effective ?? skill.value) >= 1 ? trainerOptionEffects(this).skillDie : null;
    if (typeDie) parts.push(typeDie);
    const helped = await takeHelp(this);
    // Enfeitiçado: quem enfeitiçou tem vantagem nas perícias sociais com a criatura (alvo marcado).
    const bewitcher = SOCIAL_SKILLS.includes(key) && [...(game.user?.targets ?? [])].some(t => t.actor?.statuses?.has("bewitched") && t.actor.getFlag(SYSTEM_ID, "bewitchedBy") === this.uuid);
    // Cego/Surdo: falha automática no que depender da visão/audição (o Mestre decide).
    const senseNotes = ["prc", "inv"].includes(key) ? ["blinded", "deafened"].filter(k => this.statuses?.has(k)).map(k => T(`PMP.Human.senseFail.${k}`)) : [];
    // Luz (p. 63): penumbra dá desvantagem em Percepção; escuridão, falha no que depender da visão.
    const light = key === "prc" ? perceptionLight(this) : null;
    if (light === "dark") senseNotes.push(T("PMP.Env.darkPerception"));
    if (key === "prc" && this.statuses?.has("suffocating")) senseNotes.push(T("PMP.Env.smellDis"));
    const lightDis = light === "dim" ? 1 : 0;
    if (lightDis) senseNotes.push(`${T("PMP.Env.dim")} (${T("PMP.CondFx.dis")})`);
    return d20Roll({
      actor: this, event, parts,
      sources: (dis => ({ adv: (helped ? 1 : 0) + (bewitcher ? 1 : 0), dis: dis.length + lightDis, notes: [...(helped?.notes ?? []), ...(bewitcher ? [T("PMP.Human.bewitchedAdv")] : []), ...senseNotes, ...dis.map(k => `${T(CONFIG.PMP.conditions[k]?.label ?? k)} (${T("PMP.CondFx.dis")})`)] }))(skillConditions(this, skill.ability)),
      reroll: this.system.attributes?.rerollLow ?? 0,
      data: { ...this.getRollData(), mod: ability.mod, skillBonus: skill.bonus, specBonus: this.system.specializationBonus ?? 0, terrainBonus: terrain },
      title: T("PMP.Roll.skillCheck", {
        skill: T(CONFIG.PMP.skills[key].label),
        ability: T(CONFIG.PMP.abilities[skill.ability].abbr)
      }),
      flags: { type: "skill", key }
    });
  }

  /** Teste de resistência contra a morte (CD 10; 1 natural = 2 falhas; 20 natural = recupera 1 PV). */
  async rollDeathSave({ event } = {}) {
    const death = this.system.attributes.death;
    if (this.system.attributes.hp.value > 0 || death.stable) {
      ui.notifications.info(T("PMP.Death.notNeeded", { name: this.name }));
      return null;
    }
    const roll = await d20Roll({
      actor: this, event, parts: [],
      data: this.getRollData(),
      title: T("PMP.Death.title"),
      flags: { type: "death" }
    });
    if (!roll) return null;

    const natural = roll.dice[0].total;
    let { success, failure } = death;
    const updates = {};
    let message;

    if (natural === 20) {
      updates["system.attributes.hp.value"] = 1;
      success = 0; failure = 0;
      message = T("PMP.Death.revived", { name: this.name });
    } else {
      if (natural === 1) failure += 2;
      else if (roll.total >= 10) success += 1;
      else failure += 1;
      success = Math.min(success, 3);
      failure = Math.min(failure, 3);
      if (success >= 3) {
        updates["system.attributes.death.stable"] = true;
        success = 0; failure = 0;
        message = T("PMP.Death.stabilized", { name: this.name });
      } else if (failure >= 3) {
        message = T("PMP.Death.died", { name: this.name });
      }
    }
    updates["system.attributes.death.success"] = success;
    updates["system.attributes.death.failure"] = failure;
    await this.update(updates);
    if (failure >= 3) await this.toggleStatusEffect?.("dead", { active: true, overlay: true });
    if (message) await ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor: this }),
      content: `<p class="pmp-death-result">${message}</p>`
    });
    return roll;
  }

  /** Rola um Dado de Vida (+ CON) e cura o resultado. */
  async rollHitDie({ chat = true } = {}) {
    const hd = this.system.attributes.hitDice;
    if (hd.value <= 0) {
      ui.notifications.warn(T("PMP.Rest.noHitDice", { name: this.name }));
      return null;
    }
    // Queimado: cada dado de vida rola duas vezes e fica com o menor.
    const burned = this.type === "pokemon" && this.statuses.has("burned") && game.settings.get(SYSTEM_ID, "autoStatusTurnEffects");
    const roll = new foundry.dice.Roll(`${hitDieFormula(hd.die, { burned })} + @abilities.con.mod`, this.getRollData());
    await roll.evaluate();
    // Resistente: o mínimo recuperado é 2× o modificador de Constituição (mínimo 2).
    const tough = this.items.some(i => i.type === "feat" && i.system.identifier === "resistente");
    const healed = hitDieHealing(roll.total, { tough, conMod: this.system.abilities.con.mod });
    if (chat) await roll.toMessage({
      speaker: ChatMessage.implementation.getSpeaker({ actor: this }),
      flavor: `<div class="pmp-roll-flavor"><strong>${T("PMP.Rest.hitDie")}</strong></div>`
    }, messageOptions());
    const hp = this.system.attributes.hp;
    await this.update({
      "system.attributes.hitDice.spent": hd.spent + 1,
      "system.attributes.hp.value": Math.min(hp.max, hp.value + healed)
    });
    return roll;
  }

  /* -------------------------------------------- */
  /*  Descansos                                   */
  /* -------------------------------------------- */

  /** Atualizações para recarregar usos de itens com o período indicado. */
  _recoverItemUses(periods) {
    return this.items
      .filter(i => i.system.uses && periods.includes(i.system.uses.recovery) && i.system.uses.maxValue)
      .map(i => ({ _id: i.id, "system.uses.value": i.system.uses.maxValue }));
  }

  /** Descanso curto: gastar Dados de Vida e recarregar habilidades de descanso curto. */
  async shortRest() {
    const hd = this.system.attributes.hitDice;
    const content = await renderTemplate(`systems/${SYSTEM_ID}/templates/dialog/short-rest.hbs`, {
      available: hd.value, max: hd.max, die: hd.die, con: this.system.abilities.con.mod
    });
    const count = await foundry.applications.api.DialogV2.prompt({
      window: { title: T("PMP.Rest.short") },
      content,
      rejectClose: false,
      ok: {
        label: T("PMP.Rest.rest"),
        icon: "fa-solid fa-campground",
        callback: (event, button) => Number(button.form.elements.count.value) || 0
      }
    });
    if (count === null || count === undefined) return;

    const hpBefore = this.system.attributes.hp.value;
    for (let i = 0; i < Math.min(count, hd.value); i++) await this.rollHitDie();

    const itemUpdates = this._recoverItemUses(["sr"]);
    if (itemUpdates.length) await this.updateEmbeddedDocuments("Item", itemUpdates);

    await this._restMessage("PMP.Rest.shortDone", {
      hp: this.system.attributes.hp.value - hpBefore,
      dice: Math.min(count, hd.value),
      features: itemUpdates.length
    });
    if (this.type !== "pokemon") await onTrainerRest(this, { long: false });
    else await formsOnRest(this);
  }

  /** Descanso longo: PV totais, metade dos Dados de Vida (ajustado pelo estilo de vida), usos. */
  async longRest() {
    const attr = this.system.attributes;
    if (attr.hp.value < 1) {
      ui.notifications.warn(T("PMP.Rest.needsOneHP", { name: this.name }));
      return;
    }
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: T("PMP.Rest.long") },
      content: `<p>${T("PMP.Rest.longConfirm")}</p>`,
      rejectClose: false
    });
    if (!confirmed) return;

    const lifestyle = game.settings.get(SYSTEM_ID, "lifestyleHitDice") ? this.system.details.lifestyle : "modest";
    const recovered = Math.min(attr.hitDice.spent, hitDiceRecoveredOnLongRest(attr.hitDice.max, lifestyle));
    const hpGained = attr.hp.max - attr.hp.value;

    await this.update({
      "system.attributes.hp.value": attr.hp.max,
      "system.attributes.hp.temp": 0,
      "system.attributes.hitDice.spent": attr.hitDice.spent - recovered,
      "system.attributes.death.success": 0,
      "system.attributes.death.failure": 0,
      "system.attributes.death.stable": false
    });
    const itemUpdates = this._recoverItemUses(["sr", "lr", "day"]);
    if (itemUpdates.length) await this.updateEmbeddedDocuments("Item", itemUpdates);

    await this._restMessage("PMP.Rest.longDone", { hp: hpGained, dice: recovered, features: itemUpdates.length });
    // Enfermeiro (2): PV temporários = nível para até 6 Pokémon da equipe.
    await nurseTempHP(this);
    // Mostre-Me o Que Você Tem: Dano Dobrado volta a ficar disponível.
    for (const i of this.items.filter(i => i.getFlag(SYSTEM_ID, "doubleUsed"))) await i.unsetFlag(SYSTEM_ID, "doubleUsed");
    // Opções do Treinador: Curandeiro, proteção do Metalúrgico, vantagem do rank 2, Aura, Brilho Terastal.
    if (this.type !== "pokemon") await onTrainerRest(this, { long: true });
    else {
      await onPokemonRest(this);
      await formsOnRest(this);
    }
  }

  async _restMessage(key, data) {
    return ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor: this }),
      content: `<div class="pmp-rest-card"><p>${T(key, { name: this.name, ...data })}</p></div>`
    });
  }

  /* -------------------------------------------- */
  /*  Dano e cura                                 */
  /* -------------------------------------------- */

  /**
   * Aplica dano (positivo) ou cura (negativo). O dano consome primeiro os PV temporários.
   * Dano sofrido a 0 PV conta como falha no teste contra a morte (2 se crítico);
   * dano igual ou maior que o PV máximo de uma vez mata instantaneamente.
   */
  async applyDamage(amount, { critical = false, moveType = null, typeless = false, fromMove = false, attackerKeys = [], melee = false, moveName = "", ignoresSub = false, nonMove = null, envType = null } = {}) {
    amount = Math.trunc(Number(amount) || 0);
    if (!amount) return this;
    // Sem ar ou Sufocado: não recupera PV (p. 63).
    if (amount < 0 && (cannotBreathe(this) || (environmentEnabled() && this.statuses.has("suffocating")))) {
      ui.notifications.warn(T("PMP.Env.noHeal", { name: this.name }));
      return this;
    }
    if (amount > 0 && game.settings.get(SYSTEM_ID, "autoStatusTurnEffects")) {
      // Petrificado: resistência a todo dano. Fascinado: uma ação hostil encerra.
      if (this.statuses.has("petrified")) amount = petrifiedDamage(amount);
      if (this.statuses.has("fascinated")) await this.toggleStatusEffect("fascinated", { active: false });
      if (!amount) return this;
    }
    // Dano fora de Moves (p. 56): Fantasma imune a Treinador, objeto e cenário; o cenário do próprio tipo não fere.
    if (amount > 0 && this.type === "pokemon" && nonMove) {
      const imm = nonMoveImmunity({ types: this.system.typeList ?? [], nonMove, envType });
      if (imm) {
        ui.notifications.info(T(`PMP.Damage.nonMove.${imm}`, { name: this.name }));
        return this;
      }
    }
    // Resistência Lendária (X/dia): metade do dano de um ataque.
    if (amount > 0 && fromMove && bossHas(this, "resistance") && await bossDecide(this, "resistance", { amount })) amount = Math.floor(amount / 2);
    if (this.type === "pokemon") return this._applyPokemonDamage(amount, { critical, moveType, fromMove, attackerKeys, melee, moveName, ignoresSub });
    const hp = this.system.attributes.hp;
    const updates = {};

    if (amount < 0) {
      updates["system.attributes.hp.value"] = Math.min(hp.max, hp.value - amount);
      if (hp.value === 0) {
        updates["system.attributes.death.success"] = 0;
        updates["system.attributes.death.failure"] = 0;
        updates["system.attributes.death.stable"] = false;
      }
      return this.update(updates);
    }

    const fromTemp = Math.min(hp.temp, amount);
    const remaining = amount - fromTemp;
    updates["system.attributes.hp.temp"] = hp.temp - fromTemp;
    updates["system.attributes.hp.value"] = Math.max(0, hp.value - remaining);

    // Regra opcional (p. 59): sem testes contra a morte nem morte instantânea.
    const autoDeath = game.settings.get(SYSTEM_ID, "autoDeathRules") && this.system.attributes.death && !game.settings.get(SYSTEM_ID, "optionalNoDeath");
    if (autoDeath && remaining > 0) {
      // Morte instantânea: o dano que sobra depois de chegar a 0 PV é ≥ o PV máximo.
      if (hp.value > 0 && remaining >= hp.value && isInstantDeath(hp.value, hp.max, remaining)) {
        updates["system.attributes.death.failure"] = 3;
      }
      if (hp.value === 0) {
        updates["system.attributes.death.failure"] = Math.min(3, this.system.attributes.death.failure + (critical ? 2 : 1));
        updates["system.attributes.death.stable"] = false;
        // "Se o dano for igual ou superior ao seu máximo de PV, você morre instantaneamente."
        if (remaining >= hp.max) updates["system.attributes.death.failure"] = 3;
      }
    }
    await this.update(updates);
    if (autoDeath && updates["system.attributes.death.failure"] >= 3) {
      await this.toggleStatusEffect?.("dead", { active: true, overlay: true });
    }
    return this;
  }

  /* -------------------------------------------- */
  /*  Pokémon                                     */
  /* -------------------------------------------- */

  async _applyPokemonDamage(amount, { critical = false, moveType = null, fromMove = false, attackerKeys = [], melee = false, moveName = "", ignoresSub = false } = {}) {
    const hp = this.system.attributes.hp;
    if (amount < 0) {
      if (hp.value <= 0) {
        ui.notifications.warn(T("PMP.Pokemon.faintedNoHeal", { name: this.name }));
        return this;
      }
      // Heal Block e Substitute ativo: não recupera PV.
      const noHeal = healingBlocked(this);
      if (noHeal) {
        ui.notifications.warn(T("PMP.FieldFx.noHeal", { name: this.name, reason: noHeal }));
        return this;
      }
      return this.update({ "system.attributes.hp.value": Math.min(hp.max, hp.value - amount) });
    }
    // Dynamax (opção alternativa): dano recebido pela metade.
    if (this.system.battle?.dynamax?.active && game.settings.get(SYSTEM_ID, "dynamaxHPMode") === "halfDamage") {
      amount = Math.floor(amount / 2);
    }
    // Passivas: Disguise (o primeiro Move de dano não tira PV), Multiscale/Shadow Shield (PV cheios: metade),
    // Sturdy (PV cheios e mais da metade do máximo: metade; se ainda desmaiaria, fica com 1 PV).
    if (fromMove) {
      const keys = effectiveDefenderKeys(abilityKeys(this), new Set(attackerKeys));
      // Ice Face: o golpe corpo a corpo quebra o gelo e não causa dano.
      if (await iceFaceOnHit(this, keys, { melee, fromMove })) return this;
      const res = incomingDamage(keys, { amount, hp: hp.value, max: hp.max, disguiseBroken: battleFlags(this).disguiseBroken });
      if (res.used) {
        amount = res.amount;
        if (res.breakDisguise) await this.setFlag(SYSTEM_ID, "disguiseBroken", true);
        await abilityChat(this, res.used, `PMP.Ability.incoming.${res.used}`);
      }
    }
    // Substitute: o escudo absorve o dano de Moves (som, Infiltrator e Moves que o ignoram atravessam).
    if (fromMove) {
      amount = await substituteTakes(this, amount, { moveName, attackerKeys, ignores: ignoresSub });
      if (amount <= 0) return this;
    }
    // Berries de resistência (Occa, Passho…): metade do dano de um Move do tipo.
    if (fromMove && moveType) amount = await resistBerryDamage(this, amount, moveType);
    // Focus Sash / Focus Band (dano de Moves).
    if (fromMove) {
      const keys = heldKeys(this);
      if (keys.has("focus-sash") || keys.has("focus-band")) {
        const wouldFaint = amount - Math.min(hp.temp, amount) >= hp.value;
        let bandRoll = null;
        if (keys.has("focus-band") && wouldFaint && !(keys.has("focus-sash") && hp.value === hp.max && amount > hp.max / 2)) {
          const r = new foundry.dice.Roll("1d20");
          await r.evaluate();
          bandRoll = r.total;
          await r.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor: this }), flavor: heldName(this, "focus-band") });
        }
        const res = survivalItems(keys, { amount, hp: hp.value, max: hp.max, bandRoll });
        if (res.used) {
          amount = res.amount;
          const name = res.used === "focus-sash" ? await consumeHeld(this, "focus-sash") : heldName(this, "focus-band");
          await heldChat(this, res.used, res.used === "focus-sash" ? "PMP.Held.focusSash" : "PMP.Held.focusBand", { item: name });
        }
      }
    }
    // Endure: fica com 1 PV até o início do próximo turno, contra qualquer dano.
    if (this.getFlag(SYSTEM_ID, "enduring") && hp.value > 0 && amount - Math.min(hp.temp, amount) >= hp.value) {
      amount = Math.max(0, hp.value - 1 + hp.temp);
    }
    const hpBefore = hp.value;
    const fromTemp = Math.min(hp.temp, amount);
    const value = Math.max(0, hp.value - (amount - fromTemp));
    await this.update({ "system.attributes.hp.temp": hp.temp - fromTemp, "system.attributes.hp.value": value });

    const auto = key => game.settings.get(SYSTEM_ID, key);
    if (auto("autoStatusTurnEffects")) {
      // Crítico acorda; dano de Fogo descongela.
      if (critical) for (const s of CRIT_REMOVES) if (this.statuses.has(s)) await this.removeCondition(s);
      if (moveType === "fire" && this.statuses.has("frozen")) await this.removeCondition("frozen");
    }
    if (value === 0 && auto("autoFaint")) await this.faint();
    // Berries de PV baixo (Oran, Sitrus, Figy…, Liechi, Salac, Starf…).
    else if (value < hpBefore) await berriesAfterHPDrop(this, hpBefore);
    // Color Change: vira do tipo do Move que o atingiu.
    if (fromMove && moveType && amount > 0) await colorChangeOnHit(this, { moveType });
    return this;
  }

  /** Desmaio: remove as condições e marca como desmaiado. */
  async faint() {
    const remove = this.effects.filter(e => [...(e.statuses ?? [])].some(s => s in CONFIG.PMP.conditions && s !== "fainted"));
    if (remove.length) await this.deleteEmbeddedDocuments("ActiveEffect", remove.map(e => e.id));
    await this.toggleStatusEffect("fainted", { active: true, overlay: true });
    // Quem este Pokémon encantou deixa de estar encantado.
    await releaseCharms(this);
    // Soul-Heart, Receiver, Power of Alchemy.
    await onFaintExtras(this);
    // Quem desmaiou solta quem prendeu.
    await releaseTrapsBy(this);
    await this.update({ "system.attributes.stages": emptyStages() });
    await this.setStatusTurns({});
    await ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor: this }),
      content: `<p class="pmp-fainted">${T("PMP.Pokemon.fainted", { name: this.name })}</p>`
    });
  }

  /**
   * Substitui os contadores de status. ObjectField é mesclado na atualização, então as chaves
   * que saíram são apagadas com "-=chave".
   */
  async setStatusTurns(turns = {}) {
    const current = this.system._source.attributes?.statusTurns ?? {};
    const update = {};
    for (const k of Object.keys(current)) if (!(k in turns)) update[`system.attributes.statusTurns.-=${k}`] = null;
    for (const [k, v] of Object.entries(turns)) update[`system.attributes.statusTurns.${k}`] = v;
    if (foundry.utils.isEmpty(update)) return this;
    return this.update(update);
  }

  /**
   * Muda um estágio (−6..+6). Com `by` (uuid de quem causou), valem as Passivas: Contrary, Simple, Clear Body e afins,
   * Mirror Armor (devolve a redução) e Defiant/Competitive. Sem `by` (botões da ficha), a mudança é a pedida.
   */
  async changeStage(stat, delta, { by = null, reflected = false, opportunist = false, stack = null } = {}) {
    const current = this.system.attributes.stages?.[stat];
    if (current === undefined) return this;
    if (by && this.type === "pokemon") {
      const source = typeof by === "string" ? fromUuidSync(by) : by;
      const byOther = !!source && source.uuid !== this.uuid;
      let keys = byOther ? effectiveDefenderKeys(abilityKeys(this), abilityKeys(source)) : abilityKeys(this);
      if (reflected && keys.has("mirror-armor")) { keys = new Set(keys); keys.delete("mirror-armor"); }
      // Substitute: outros não reduzem os estágios.
      if (byOther && delta < 0 && substituteShields(this, source)) {
        ui.notifications.info(T("PMP.FieldFx.substituteStages", { name: this.name }));
        return this;
      }
      // Guard Spec: outros não reduzem os estágios por 5 rodadas.
      if (byOther && delta < 0 && guardSpecBlocks(this)) {
        ui.notifications.info(T("PMP.XItem.guardBlocks", { name: this.name }));
        return this;
      }
      // Mist: inimigos não reduzem os estágios do protegido.
      if (byOther && mistBlocks(this, source, delta)) {
        ui.notifications.info(T("PMP.Cont.mistBlocks", { name: this.name }));
        return this;
      }
      // Clear Amulet: outros não reduzem os estágios do portador.
      if (byOther && delta < 0 && heldKeys(this).has("clear-amulet")) {
        await heldChat(this, "clear-amulet", "PMP.Extra.clearAmulet", { stat: T(CONFIG.PMP.stages[stat]) });
        return this;
      }
      const m = stageChangeMods(keys, { stat, delta, byOther });
      const label = T(CONFIG.PMP.stages[stat]);
      if (m.blocked) {
        await abilityChat(this, m.blocked, "PMP.Ability.stageBlocked", { stat: label });
        return this;
      }
      if (m.reflect) {
        await abilityChat(this, m.reflect, "PMP.Ability.mirrorArmor", { target: source.name, stat: label });
        if (source.isOwner) await source.changeStage(stat, delta, { by: this.uuid, reflected: true });
        else await ownerCall(source, "changeStage", stat, delta, { by: this.uuid, reflected: true });
        return this;
      }
      if (m.delta !== delta) await abilityChat(this, m.sources.at(-1), "PMP.Ability.stageChanged", { stat: label, value: m.delta > 0 ? `+${m.delta}` : m.delta });
      delta = m.delta;
      // Regras opcionais de acúmulo (p. 73): fontes diferentes / sem acúmulo.
      const mode = game.settings.get(SYSTEM_ID, "stageStacking");
      if (mode !== "normal" && delta) {
        const kind = stack?.kind ?? "ability", key = stack?.key ?? null;
        const caps = foundry.utils.deepClone(this.getFlag(SYSTEM_ID, "stageSources") ?? {});
        const res = stackedDelta(mode, { current, delta, kind, cap: key ? caps[stat]?.[key] ?? null : null });
        if (key && kind === "status" && res.cap !== null && res.cap !== caps[stat]?.[key]) {
          (caps[stat] ??= {})[key] = res.cap;
          await this.setFlag(SYSTEM_ID, "stageSources", caps);
        }
        if (!res.delta) {
          ui.notifications.info(T("PMP.Stage.noStack", { name: this.name, stat: label }));
          return this;
        }
        delta = res.delta;
      }
      await this.#setStage(stat, current, delta);
      // Opportunist: oponentes a até 12 m copiam o aumento (não em cadeia).
      const gained = (this.system.attributes.stages?.[stat] ?? current) - current;
      if (gained > 0 && !opportunist) await opportunistReact(this, stat, gained);
      // Mirror Herb (oponente copia), White Herb e Eject Pack (redução).
      if (gained > 0 && !opportunist) await mirrorHerb(this, stat, gained);
      if (gained < 0) await afterStageChange(this, stat, gained);
      for (const t of m.triggers) {
        await abilityChat(this, t.key, "PMP.Ability.stagesSelf", { stages: Object.entries(t.stages).map(([k, v]) => `+${v} ${T(CONFIG.PMP.stages[k])}`).join(", ") });
        for (const [k, v] of Object.entries(t.stages)) await this.changeStage(k, v, { by: this.uuid });
      }
      return this;
    }
    return this.#setStage(stat, current, delta);
  }

  async #setStage(stat, current, delta) {
    const next = addStage(stat, current, delta);
    const patch = { [`system.attributes.stages.${stat}`]: next };
    // Fora de combate: os estágios duram 1 minuto (e continuam se o combate começar antes).
    if (!game.combat?.started && next !== 0) patch[`flags.${SYSTEM_ID}.stagesUntil`] = game.time.worldTime + OUT_OF_COMBAT_STAGE_SECONDS;
    await this.update(patch);
    const label = T(CONFIG.PMP.stages[stat]);
    ui.notifications.info(T("PMP.Stage.changed", { name: this.name, stat: label, value: next > 0 ? `+${next}` : next }));
    return this;
  }

  async resetStages() {
    return this.update({ "system.attributes.stages": emptyStages(), [`flags.${SYSTEM_ID}.-=stageSources`]: null, [`flags.${SYSTEM_ID}.-=stagesUntil`]: null });
  }

  /** Período de carência ativo para estes status. */
  get gracePeriodStatuses() {
    const grace = this.effects.find(e => e.statuses?.has("gracePeriod"));
    return new Set(grace?.getFlag(SYSTEM_ID, "statuses") ?? []);
  }

  /**
   * Aplica uma condição respeitando imunidades de tipo, status não volátil único e carência.
   * @returns {Promise<boolean>} se foi aplicada
   */
  async applyCondition(status, { force = false, source = null, bypassSub = false } = {}) {
    if (!(status in CONFIG.PMP.conditions)) return false;
    let target = status;
    if (this.type === "pokemon" && !force) {
      const check = canApplyStatus(status, {
        types: corrosionTypes(this.system.typeList, status, source), current: this.statuses, grace: this.gracePeriodStatuses, gender: this.system.details.gender
      });
      if (!check.ok) {
        ui.notifications.info(T(`PMP.Condition.blocked.${check.reason}`, { name: this.name, condition: T(CONFIG.PMP.conditions[status].label) }));
        return false;
      }
      // Passivas que impedem o status (Immunity, Limber, Insomnia, Leaf Guard, Flower Veil…).
      const ab = abilityBlocksStatus(this, check.becomes ?? status);
      if (ab) {
        ui.notifications.info(T("PMP.Ability.blockedStatus", { name: this.name, ability: abilityName(ab.holder, ab.key), condition: T(CONFIG.PMP.conditions[status].label) }));
        return false;
      }
      // Campo de batalha: Misty Terrain, Electric Terrain (sono) e luz solar intensa (congelado).
      const field = fieldEnabled() ? fieldBlocksStatus(check.becomes ?? status, { weather: battleWeather(), terrain: battleTerrain(), grounded: grounded(this) }) : null;
      if (field) {
        const label = ["sun"].includes(field) ? T(`PMP.Field.weather.${battleWeather()}`) : T(`PMP.Field.terrain.${field}`);
        ui.notifications.info(T("PMP.Field.blockedStatus", { name: this.name, field: label, condition: T(CONFIG.PMP.conditions[status].label) }));
        return false;
      }
      // Uproar a até 9 m: ninguém fica Dormindo nem Sonolento.
      const uproar = uproarBlocks(this, check.becomes ?? status);
      if (uproar) {
        ui.notifications.info(T("PMP.Conc.uproarBlocks", { name: this.name, user: uproar.name }));
        return false;
      }
      // Safeguard: o lado protegido não recebe novas Condições de Status.
      if (safeguardBlocks(this, check.becomes ?? status, source)) {
        ui.notifications.info(T("PMP.Cont.safeguardBlocks", { name: this.name, condition: T(CONFIG.PMP.conditions[status].label) }));
        return false;
      }
      // Substitute: condições vindas de outros não passam.
      if (!bypassSub && substituteShields(this, source)) {
        ui.notifications.info(T("PMP.FieldFx.substituteBlocks", { name: this.name, condition: T(CONFIG.PMP.conditions[status].label) }));
        return false;
      }
      // Lendário/Mítico: imune a Amedrontado; o status só pega com 5/2 acúmulos (p. 69).
      if (!(await bossConditionGate(this, check.becomes ?? status, { statusKeys: [...NON_VOLATILE, ...VOLATILE] }))) return false;
      if (check.becomes) {
        await this.toggleStatusEffect(status, { active: false });
        target = check.becomes;
      }
    }
    // Humano: o Encantado dos Pokémon vira Enfeitiçado (p. 70).
    if (this.type !== "pokemon" && ["charmed", "infatuated"].includes(target)) {
      target = "bewitched";
      if (source) await this.setFlag(SYSTEM_ID, "bewitchedBy", typeof source === "string" ? source : source.uuid);
    }
    // Petrificado: imune a veneno (p. 71).
    if (this.statuses.has("petrified") && ["poisoned", "badlyPoisoned"].includes(target) && !force) {
      ui.notifications.info(T("PMP.Human.petrifiedPoison", { name: this.name }));
      return false;
    }
    const prevTurns = this.system.attributes?.statusTurns ?? {};
    await this.toggleStatusEffect(target, { active: true });
    const turns = { ...prevTurns, [target]: 0 };
    const ownTurn = game.combat?.started && game.combat.combatant?.actor?.id === this.id;
    // Sonolento ganho no próprio turno: o "1º turno depois" é o próximo (o fim deste não conta).
    if (target === "drowsy" && ownTurn) turns.drowsy = -1;
    // Sonolento de novo → Dormindo: se o turno anterior foi sem Moves pela sonolência, o teste de acordar passa ao início do turno.
    if (target === "asleep" && status === "drowsy" && !drowsyCanUseMoves(Math.max(1, prevTurns.drowsy ?? 0))) turns.sleepAtStart = true;
    // Amedrontado: guarda a fonte (não pode se aproximar dela).
    if (target === "frightened" && source) await this.setFlag(SYSTEM_ID, "frightenedBy", typeof source === "string" ? source : source.uuid);
    // Atordoado no próprio turno (reação inimiga, falha da paralisia): dura até o início do próximo turno.
    if (target === "stunned" && game.combat?.started && game.combat.combatant?.actor?.id === this.id) turns.stunnedOwnTurn = 1;
    // Atordoado: perde as ações restantes e a reação (o Treinador perde as compartilhadas com ele).
    if (target === "stunned" && this.type === "pokemon") await loseActions(this);
    // Encantado: guarda por quem (o encanto acaba se um dos dois desmaiar ou sair de campo).
    if (target === "charmed" && source && this.type === "pokemon") await this.setFlag(SYSTEM_ID, "charmedBy", typeof source === "string" ? source : source.uuid);
    if (target === "confused") {
      const r = new foundry.dice.Roll(CONFUSION_DURATION);
      await r.evaluate();
      turns.confusedDuration = r.total;
    }
    if (this.type === "pokemon") {
      await this.setStatusTurns(turns);
      // Steadfast, Tangled Feet, Synchronize, Poison Puppeteer, Mental Herb.
      await onConditionGained(this, target, source);
      // Berries que curam o status (Cheri, Rawst, Lum…).
      if (this.statuses.has(target)) await berryOnStatus(this, target);
    }
    return true;
  }

  /** Remove uma condição; Pokémon ganham período de carência contra ela. */
  async removeCondition(status, { grace = true } = {}) {
    if (!this.statuses.has(status)) return;
    await this.toggleStatusEffect(status, { active: false });
    if (status === "bewitched" && this.getFlag(SYSTEM_ID, "bewitchedBy")) await this.unsetFlag(SYSTEM_ID, "bewitchedBy");
    if (status === "frightened" && this.getFlag(SYSTEM_ID, "frightenedBy")) await this.unsetFlag(SYSTEM_ID, "frightenedBy");
    if (this.type !== "pokemon") return;
    const turns = { ...(this.system.attributes.statusTurns ?? {}) };
    delete turns[status];
    if (status === "confused") delete turns.confusedDuration;
    await this.setStatusTurns(turns);
    if (status === "charmed" && this.getFlag(SYSTEM_ID, "charmedBy")) await this.unsetFlag(SYSTEM_ID, "charmedBy");
    if (status === "asleep" && turns.sleepAtStart) delete turns.sleepAtStart;
    if (status === "asleep" && this.statuses.has("drowsy")) await this.toggleStatusEffect("drowsy", { active: false });
    if (grace && game.settings.get(SYSTEM_ID, "autoGracePeriod") && [...NON_VOLATILE, ...VOLATILE].includes(status)) {
      await this.addGracePeriod(status);
    }
  }

  async addGracePeriod(status) {
    const existing = this.effects.find(e => e.statuses?.has("gracePeriod"));
    const list = new Set(existing?.getFlag(SYSTEM_ID, "statuses") ?? []);
    list.add(status);
    const combat = game.combat;
    // Corpo Apto: o período de carência dura três rodadas a mais.
    const extra = graceExtraRounds(this);
    const data = {
      name: `${T("PMP.Condition.gracePeriod")} (${[...list].map(s => T(CONFIG.PMP.conditions[s]?.label ?? s)).join(", ")})`,
      img: CONFIG.PMP.conditions.gracePeriod.img,
      statuses: ["gracePeriod"],
      duration: combat ? { rounds: 1 + extra, startRound: combat.round, startTurn: combat.turn, combat: combat.id } : { seconds: 12 * (1 + extra) },
      flags: { [SYSTEM_ID]: { statuses: [...list], graceUntilRound: (combat?.round ?? 0) + 1 + extra } }
    };
    if (existing) return existing.update(data);
    return this.createEmbeddedDocuments("ActiveEffect", [data]);
  }

  /**
   * Aplica uma espécie a este Pokémon: tipos, atributos, CA, PV, dado de vida, deslocamento,
   * sentidos, perícias, tamanho, SR, nível mínimo e arte.
   */
  async applySpecies(species, { keepLevel = true } = {}) {
    if (this.type !== "pokemon" || species?.type !== "species") return;
    const s = species.system;
    const level = keepLevel ? Math.max(this.system.details.level, s.minLevel) : s.minLevel;
    const updates = {
      "system.species": { uuid: species.uuid, name: species.name, identifier: s.identifier, number: s.number },
      "system.types.primary": s.types[0] ?? "normal",
      "system.types.secondary": s.types[1] ?? "",
      "system.attributes.ac.base": s.ac,
      "system.attributes.hp.base": s.hp,
      "system.attributes.hp.hitDie": s.hitDie,
      "system.attributes.movement": { walk: s.speed.walk, swim: s.speed.swim, fly: s.speed.fly, climb: s.speed.climb, burrow: s.speed.burrow },
      "system.attributes.senses": s.senses,
      "system.attributes.sr": s.sr,
      "system.attributes.size": s.size,
      "system.details.minLevel": s.minLevel,
      "system.details.level": level,
      "system.details.evolutionStage": s.stage,
      "system.details.evolutionStages": s.stages,
      "system.details.nextEvoLevel": nextEvolutionLevel(s.evolutions),
      "system.details.eggGroups": s.eggGroups
    };
    for (const [k, v] of Object.entries(s.abilities)) updates[`system.abilities.${k}.value`] = v;
    for (const k of Object.keys(CONFIG.PMP.skills)) updates[`system.skills.${k}.value`] = s.skills.includes(k) ? 1 : 0;
    if (s.art) {
      if (this.img === CONST.DEFAULT_TOKEN || this.img?.startsWith("icons/") || this.img?.includes("/assets/pokemon/")) updates.img = s.art;
      updates["prototypeToken.texture.src"] = s.art;
    }
    const sizeSquares = CONFIG.PMP.tokenSizes[s.size] ?? 1;
    updates["prototypeToken.width"] = sizeSquares;
    updates["prototypeToken.height"] = sizeSquares;
    if (this.name === T("TYPES.Actor.pokemon") || !this.name || this.name.startsWith(T("PMP.Item.newPrefix"))) updates.name = species.name;
    await this.update(updates);
    // PV cheios ao aplicar a espécie pela primeira vez.
    const max = pokemonMaxHP({
      baseHP: s.hp, hitDie: s.hitDie, minLevel: s.minLevel, level, con: this.system.abilities.con.total,
      loyalty: this.system.details.loyalty, bonus: this.system.attributes.hp.bonus
    });
    await this.update({ "system.attributes.hp.value": max });
    ui.notifications.info(T("PMP.Pokemon.speciesApplied", { name: species.name }));
  }

  /** Centro Pokémon / descanso longo do Pokémon: PV e PP cheios, sem condições nem estágios. */
  async pokemonCenter() {
    if (this.type !== "pokemon") return this.longRest();
    await onPokemonRest(this);
    await bossRest(this);
    await formsOnRest(this);
    // Fim dos efeitos "até o próximo descanso longo": Move ensinado/aprimorado pelo Tutor Mestre.
    const temp = this.items.filter(i => i.getFlag(SYSTEM_ID, "tempMove")?.until === "longRest").map(i => i.id);
    if (temp.length) await this.deleteEmbeddedDocuments("Item", temp);
    const enhanced = this.items.filter(i => i.getFlag(SYSTEM_ID, "enhanced")).map(i => ({ _id: i.id, [`flags.${SYSTEM_ID}.-=enhanced`]: null }));
    if (enhanced.length) await this.updateEmbeddedDocuments("Item", enhanced);
    const remove = this.effects.filter(e => [...(e.statuses ?? [])].some(s => s in CONFIG.PMP.conditions));
    if (remove.length) await this.deleteEmbeddedDocuments("ActiveEffect", remove.map(e => e.id));
    await this.update({
      "system.attributes.hp.value": this.system.attributes.hp.max,
      "system.attributes.hp.temp": 0,
      "system.attributes.stages": emptyStages(),
      "system.battle.zUsed": 0,
      [`flags.${SYSTEM_ID}.-=teraUsed`]: null,
      [`flags.${SYSTEM_ID}.-=zCombat`]: null
    });
    await this.setStatusTurns({});
    const moves = this.items.filter(i => i.type === "move" && i.system.pp.max > 0)
      .map(i => ({ _id: i.id, "system.pp.value": i.system.pp.max }));
    const uses = this._recoverItemUses(["sr", "lr", "day"]);
    if (moves.length || uses.length) await this.updateEmbeddedDocuments("Item", [...moves, ...uses]);
    await this._restMessage("PMP.Pokemon.healed", { hp: this.system.attributes.hp.max });
  }
}
