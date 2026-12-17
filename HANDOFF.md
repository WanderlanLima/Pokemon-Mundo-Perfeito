# HANDOFF — Sistema Foundry "Pokémon Mundo Perfeito"

## Objetivo
Sistema completo para Foundry VTT **v13 (prioridade) e pronto para v14**, cobrindo tudo dos 7 PDFs em `/storage/emulated/0/Download/Mundo Perfeito Pokemon`. O usuário pediu para seguir **até a última fase do PLANO.md (Fases 2 a 9)**. Plano mestre em `PLANO.md`.

## Decisões (e por quê)
- **Tudo automático, cada automação desligável** em Configurações (pedido do usuário).
- **v13 primeiro**: só APIs modernas (TypeDataModel, ApplicationV2/HandlebarsApplicationMixin, DialogV2). O que muda entre versões fica isolado em `src/helpers/compat.mjs`.
- **O autor liberou o uso do texto e das artes** (12/12/2026): compêndios e artes podem ir no pacote e no repo. O `.gitignore` já foi ajustado: `packs/` e `assets/` são versionados; só `packs-src/` e os `.txt` da extração ficam fora.
- **GitHub só para instalar via manifesto**: o workflow `.github/workflows/release.yml` + `scripts/release.mjs` preenchem as URLs a cada Release. Commit/push só quando o usuário pedir.
- **Foundry fica hospedado no servidor do usuário**: aqui não dá para rodar o Foundry. A validação é `npm test` (node:test) + `npm run check`.
- **CD dos Moves**: regra geral 8 + Prof + MOVE. Muitos Moves dizem "CD igual a 17 + MOVE", o que parece resto de outra versão; esse valor é guardado em `save.statedBase` e vai ter uma opção para usá-lo.
- **PV do Pokémon**: o bloco da espécie vale para o nível mínimo; somar (metade do dado + 1 + CON) por nível acima do mínimo; na evolução, +2×nível e passa a usar o novo dado.
- **Extração dos PDFs por coordenadas** (são duas colunas); tabelas de itens lidas pelas posições das palavras.

## Arquivos
- **Fases 0–1 (prontas, nunca testadas no Foundry)**: `system.json`, `src/` (pmp.mjs, config, settings, rules/{core,trainer,index}, data/{fields, actor/trainer, item/base, item/types}, documents/{actor,item}, dice/d20, helpers/compat, applications/sheets/{trainer-sheet,item-sheet}), `templates/**`, `styles/pmp.css`, `lang/pt-BR.json`, `tests/trainer.test.mjs` (10 testes ok), `scripts/{check,release}.mjs`, `package.json`, README, LICENSE, `dist/pokemon-mundo-perfeito-0.1.0.zip` (também copiado para Download/).
- **Dev dependency instalada**: `@foundryvtt/foundryvtt-cli@3`; `compilePack` testado e funciona neste ARM64.
- **Extração** (`tools/extract/`, rodar com `python3 -I`; Pillow e poppler instalados):
  - `columns.py`: PDF → texto em ordem de colunas (`output/*.txt`).
  - `common.py`: utilitários e mapas pt→chave.
  - `parse_pokedex.py` → `output/species.json` (1149 espécies/formas, evoluções, learnsets, TMs, egg moves).
  - `parse_moves.py` → `moves.json` (834 Moves com ataque/teste/dados por nível/condições/estágios/área).
  - `repair.py`: corrige os nomes de Moves nos learnsets (rodar depois dos dois acima).
  - `parse_abilities.py` → `abilities.json` (322). Argumentos: `output/regras.txt:23426:24495 output/gen8.txt:3434:end output/gen9.txt:3490:end output/mega.txt:2095:2441`.
  - `parse_tables.py` → `tms.json` (321), `xp.json` (SR 1/8–15 × nível), `metronome.json` (603), `items.json` (465). Argumentos: layout `/tmp/.../txt/Livro de Regras.txt`, `"<Download>/Livro de Regras - Pokémon Mundo Perfeito.pdf"`, `output`, `76 91`, `"<Download>/Geração 8 - Pokémon Mundo Perfeito.pdf:15:18:gen8"`, `"<Download>/Geração 9 - Pokémon Mundo Perfeito.pdf:12:25:gen9"`. As células são divididas pela centralização vertical (mesmo nº de linhas acima e abaixo da linha numerada); `fix_items()` trata as Gems (célula única) e as varas de pesca.
  - `parse_moves.py`: `python3 -I parse_moves.py output/moves.json output/regras.txt:regras output/gen8.txt:gen8 output/gen9.txt:gen9 output/mega.txt:mega`, depois `python3 -I repair.py output/species.json output/moves.json`. `STAGE_OVERRIDES` para Curse e Secret Power; `MANUAL_EFFECTS`/`DROP_CONDITIONS` (ver etapa 4).
  - `parse_character.py` → `character.json` (18 especializações, 7 regiões, 7 origens, 12 classes com recursos em 2/5/9/15 e fórmulas de usos, 33 talentos, HTML das condições).
  - `parse_special.py` → `megas.json` (92, com delta de atributos/CA/tipo/habilidade), `zmoves.json` (35), `maxmoves.json` (19), `journals.json` (21 capítulos do Livro de Regras + regras de Gen8/Gen9/Mega/Z).
  - `extract_art.py`: criado, **ainda não executado** (o usuário interrompeu essa chamada).
- **Atenção**: o texto em layout fica em `/tmp/claude-0/s/094320839486/scratchpad/txt/` (temporário). Se sumir, regenerar com `pdftotext -layout`.
- `parse_special.py output/` reescreve megas/zmoves/maxmoves/journals (rodar numa cópia se só quiser as Megas).

## Regras-chave já levantadas (para implementar)
- Ataque: d20 + MOVE + Prof contra CA. Dano: dados + MOVE. CD = 8 + Prof + MOVE. Nos testes: 20 natural anula; 1 natural = crítico (dobra os dados).
- STAB: rola o dano 2× e fica com o maior. Ordem de dano em 9 passos.
- Pontos de Amplificação/Redução de dano:
  - 0,5 = metade da Prof; 1 = rolar 2× e ficar com o maior; 2 = +1 dado a cada 2 dados, ou +¼ do dado se sobrar um.
  - A redução aplica primeiro 1 ponto (rolar 2× e ficar com o menor) e depois corta o dano pela metade a cada 2 pontos.
- Efetividade de tipo: ×2 / ×½ / ×4 / imune, aplicada depois de todos os outros modificadores. Usar a tabela canônica de 18 tipos (no livro ela é imagem).
- Estágios (−6..+6):
  - Ataque/At. Especial: ±Prof×n no dano corpo a corpo/à distância.
  - Defesa/Def. Especial: ±Prof×n no dano recebido corpo a corpo/à distância (usa a Prof de quem tem o estágio).
  - Velocidade: ±1,5 m×n no deslocamento e ±Prof×n na iniciativa.
  - Precisão: ±n no ataque e na CD. Evasão: ±n na CA e nos testes.
  - Margem de Crítico: +3 por estágio, nunca reduz.
  - Num crítico, ignorar os estágios negativos do atacante e os positivos do defensor.
- Status:
  - **Queimado**: corpo a corpo causa metade; perde Prof em PV no fim do turno; Fogo é imune.
  - **Congelado**: d6 para sair (6 no 1º turno, o mínimo cai 1 por turno); Gelo é imune.
  - **Paralisado**: desvantagem em DES, deslocamento e iniciativa pela metade, d4 = 1 faz o Move falhar; Elétrico é imune.
  - **Envenenado**: metade do nível em PV (mín. 2); Venenoso/Aço são imunes.
  - **Gravemente envenenado**: Prof × turnos.
  - **Sonolento** e **Dormindo**: d6 para acordar (5–6 no 1º turno, depois 4–6, acorda sozinho no 3º).
  - **Confuso**: dura 1d4+1 turnos; d6 de 5–6 = sofre metade do nível + FOR e o Move falha.
  - **Encantado**: d4 de 1–2 = o Move falha.
  - **Atordoado**.
  - **Período de carência**: imune ao mesmo status até o fim do próximo turno.
- Captura: 1d20 + 2×Prof + bônus da Pokébola contra CD = 10 + piso(SR) + nível + piso(PV atual/10). Vantagem se o alvo tiver status. O XP da captura é 1/5.
- Lealdade de −3 a +3:
  - Desleal (−3): precisa d20 > 15 para obedecer. Indiferente (−2): d20 > 10.
  - Penalidades/bônus nos testes de resistência; +2 dá +½ nível em PV e uma perícia; +3 dá +nível em PV e especialização.
- Progressão do Pokémon:
  - Prof igual à do Treinador; XP: 200 no nível 2 … 450.000 no nível 20.
  - EV: 1 por nível par, máximo 4 por atributo, redistribuídos se capturado em nível alto.
  - Talentos em 4/8/12/16/20; dados de dano aumentam em 5/10/17.
- 20 Naturezas (a lista está no histórico; 19 e 20 dão +1 CA).
- Shiny: 1d100 = 100.
- Z-Move: dados pela tabela do dano máximo do Move base (1–29 → 5d10 … 70+ → 10d10); 1 por combate, 2 por descanso longo.
- Max Move: tabela própria (Lutador/Venenoso têm tabela separada).
- Dynamax: dura 3 turnos; PV ×2 (opção 1) ou ×1,5/×2 conforme o nível do Treinador (opção 2).
- Tera: STAB também no Tera Tipo; se igual a um tipo original, ganha +1 dado a cada 2 dados; defensivamente vale só o Tera Tipo; 1 vez por descanso longo.
- Mega: dura a batalha; termina se o Treinador ou o Pokémon cair a 0 PV ou com uma ação bônus.

## Feito em 13/12/2026 (Fases 2–9, versão 0.2.0)
- **Regras puras + testes** (`npm test`, 43+ testes): `rules/types` (tabela 18×18, STAB, imunidades de status), `damage` (faixas de nível, amplificação/redução exatamente como os exemplos do livro, fórmula Foundry `{XdY, XdY}kh`, ordem de resolução, Z-Move e Max Move por dano máximo), `stages`, `pokemon` (XP, prof, EV e redistribuição, PV, naturezas, lealdade, shiny), `capture`, `conditions`, `xp` (SR × nível), `breeding` (ovos, pesca), `weather`.
- **Dados**: actor `pokemon` (`data/actor/pokemon.mjs`), itens `move`, `pokemonAbility`, `species` (`data/item/pokemon-items.mjs`).
- **Ficha do Pokémon** (`applications/sheets/pokemon-sheet.mjs` + `templates/actor/pokemon/*`), ficha de item com campos de Move/Espécie, aba Equipe do Treinador.
- **Fluxo de Move** (`documents/move-workflow.mjs`): verificações, card, ataque, dano por alvo, aplicar dano/estágios/condições, área; Z/Max Moves com Move base.
- **Métodos do ator** (`documents/actor.mjs`): `applySpecies`, `changeStage`, `applyCondition`/`removeCondition` (carência), `faint`, `pokemonCenter`, dano de Pokémon.
- **Combate** (`helpers/combat.mjs`): efeitos de início/fim de turno, fim do combate. **Formas** (`helpers/battle-forms.mjs`): Mega (Active Effect), Dynamax, Tera.
- **Assistentes** (`applications/wizards.mjs`): gerar Pokémon, subir de nível, evoluir, captura, XP, criar Treinador. **Ferramentas** (`applications/gm-tools.mjs`): encontros, pesca, reprodução/ovos, clima. Botões no diretório de Atores.
- **Compêndios**: `node tools/build-packs.mjs` (15 packs, IDs estáveis, atualiza `system.json`). `tests/packs.test.mjs` valida os docs gerados contra o CONFIG.
- **Artes**: `assets/pokemon/<id>.webp` (320 px, via `extract_art.py`, paralelo, pula prontas), `assets/types/<tipo>.webp` (18 ícones).
- `npm run check` também confere imports nomeados entre módulos; `tests/load.test.mjs` carrega todos os módulos com um Foundry simulado (Proxy).
- Botão "Testes dos alvos" no card do Move (20 natural passa; 1 natural ou faixa da Margem de Crítico falha).
- Desvantagem automática por condição: Dormindo (todas as resistências), Paralisado (DES), Envenenado (perícias e CON).
- Especialização do Treinador: +rank nas perícias dos Pokémon do tipo.
- `actor.setStatusTurns()` apaga chaves com `-=` (ObjectField mescla); faixas de dano apagadas na ficha de Move também usam `-=`.
- Soltar espécie na cena só intercepta drops de espécie (`fromUuidSync`).
- Extração de artes concluída: 1131/1149 artes, 0 erros. Corrigidos à mão: Zygarde 10%/50% (estavam trocados) e a arte do Hydrapple (tinha ido para Archaludon). Sem arte no livro: as 3 formas de Castform, Darmanitan Modo Zen, Walking Wake, Iron Leaves, Dipplin, Poltchageist, Sinistcha, Okidogi, Munkidori, Fezandipiti, Archaludon, Raging Bolt, Iron Crown, Terapagos, Terapagos Forma Terastal, Pecharunt. Dúvida: conferir se a arte de Iron Boulder não é a de Iron Crown.

## Decisões novas
- STAB conta como 1 Ponto de Amplificação quando acumula (configurável: "rolar 2× à parte").
- Crítico dobra os dados antes da amplificação (passo 3 da ordem do livro).
- Dano da confusão: ⌊nível/2⌋ (mín. 2) + **modificador** de FOR (o livro diz "valor"; usar o valor seria dano alto demais).
- Evolução: diferença para a fórmula da nova espécie fica em `hp.bonus`, para manter "PV anteriores + 2×nível" e usar o novo dado dali em diante.
- Tera com Tera Tipo igual a um tipo original: +2 Pontos de Amplificação (o "+1 dado a cada 2 dados").
- Clima (opcional): tipo favorecido = +1 Ponto de Amplificação.
- Moves de tipo variável (Judgment, Natural Gift) ficam "normal" com nota; "Todas" as perícias (lendários) = todas.

## O que falta
- **Testar no Foundry v13 real** (nada foi aberto num Foundry ainda). Riscos: `_onDropItem`/`_onDropActor` do ActorSheetV2, `formInput` de HTML, `renderChatMessageHTML`, operador `==tiers` na ficha de Move, MeasuredTemplate.
- Habilidades passivas e talentos são texto (sem automação própria).
- Itens segurados (Choice Band etc.) são texto.

## Correções de dados (13/12/2026, não commitadas)
- Pokédex: Shedinja com PV fixo 1 (`hitDie: 0` = sem dado; `pokemonMaxHP` devolve o PV base) e sem a frase em inglês nos Sentidos; Arceus com atributos (30/30/25…); 10 evoluções com ", ou X" que se perdiam (Gloom→Bellossom, Pikachu→Raichu de Alola, Poliwhirl→Politoed, Slowpoke→Slowking, Eevee→Sylveon, Tyrogue→Hitmontop, Wurmple→Cascoon, Clamperl→Gorebyss, Rockruff→Lycanroc Noturno, Cosmoem→Lunala); item segurado ("enquanto segura") em +14 evoluções.
- Moves: Thunderous Kick e Jungle Healing (nome em 2 linhas no topo da página); estágios em 133 → 195 Moves (Agility, Charm, Icy Wind, Moonblast… o atributo vinha antes do verbo); Wildbolt Storm e Wicked Torque não engolem mais o capítulo de Habilidades.
- Megas: benefícios lidos linha a linha (antes "+6 na / Destreza" perdia o atributo); campos novos no delta: `abilityChoice` (o jogador escolhe na hora de Mega Evoluir), `fly`, `speedMult`, `noSwim`; "+X m em todos os deslocamentos" vale para cada deslocamento, não só caminhada; tamanho aplicado. Novas: Mega Rayquaza, Kyogre Primal, Groudon Primal (95 no total). O "+3/+3 de Galar" não existe nas Megas (era leitura errada).
- Itens: ~110 textos corrigidos (célula dividida pela centralização), primeiras linhas das tabelas (Helix Fossil, Pedra-Chave, Hortelã da Apatia, Fossilized Bird, Terrain Extender, Toxic Orb), Gems com efeito e ₽200, preços com vírgula (Sacred Ash ₽20.000, Comet Shard, Box Link, pedras da Gen 8 ₽4.000), Bicicleta Rotom e acessórios separados, varas com categoria Pesca e regras.
- Talentos: alvo novo "Ambos" (padrão); 11 de Pokémon e 2 de Treinador deduzidos do texto (`featTarget` em build-packs).
- Arte do Iron Boulder conferida: está certa.

## Itens segurados (13/12/2026, não commitado)
- Regras puras em `src/rules/held-items.mjs` (testes em `tests/held-items.test.mjs`); ligação ao Foundry em `src/helpers/held-items.mjs`. Configuração `autoHeldItems` desliga tudo.
- O Pokémon segura: itens "Segurável" do inventário dele + o texto do campo "Item segurado" (comparados pelo identificador, ex.: `choice-band`, `king-s-rock`).
- Automatizados: itens de tipo e de espécie (1 Ponto de Amplificação), Choice Band/Specs (2 pontos; trava no 1º Move do combate, flag `choiceLock`), Choice Scarf, Life Orb (+1 dado a cada 3, resto 2×; recuo 1× por card), Muscle Band, Wise Glasses, Punching Glove, Light Ball, Thick Club, Deep Sea Tooth/Scale, Metal Powder, Wide Lens, Razor Claw/Scope Lens, King's Rock/Razor Fang, Gems (caixa no diálogo de dano, consome), Assault Vest, Eviolite, Air Balloon, Safety Goggles, Bright Powder, Iron Ball, Rocky Helmet, Focus Sash/Band, Weakness Policy, Absorb Bulb, Cell Battery, Luminous Moss, Snowball, Blunder Policy, Leftovers, Black Sludge, Flame/Toxic Orb, Shell Bell, Lucky Egg, Everstone, Lucky Punch, Stick.
- Só texto (decisão do Mestre): Eject Button/Pack, Shed Shell, Mental/White/Power/Mirror Herb, Quick Claw, Lagging Tail, durações de clima/terreno (Damp Rock etc.), Big Root, Throat Spray, Loaded Dice, Covert Cloak, Clear Amulet, Ability Shield, Booster Energy, Heavy-Duty Boots, Utility Umbrella, Arceus Plate, Memory Disc, Drives, Soothe Bell, Smoke Ball, Float Stone, seeds de terreno.
- A trava do Choice só sai no fim do combate (trocar de Pokémon não é modelado).

## Polimento da ficha do Treinador (14/12/2026, commit 10d9e8e, tag v0.3.0 local)
Queixas do usuário na v0.2.0: as descrições não aparecem e Região/Origem/Classe/Talentos tinham de ser feitos à mão.
- `src/helpers/trainer-items.mjs`:
  - `addTrainerItems`: Região/Origem/Classe únicas (substituir pede confirmação); Especialização repetida sobe o rank (máx. 3); Talento/Habilidade repetidos são ignorados; o Talento guarda `levelTaken`.
  - `syncClassFeatures`: cria as Habilidades de Classe até o nível atual a partir de `flags.pmp.features` da Classe, marcando `flags.pmp.grantedBy`. Remove as concedidas acima do nível ou de Classe apagada. Roda em fila por ator.
  - `pickCompendiumItem`: janela com busca, lista do compêndio e a descrição ao lado; tem também "Criar em branco".
  - `enrichSummaries`: monta as descrições para a ficha.
- Ligações:
  - O "+" da ficha do Treinador abre a janela de escolha.
  - `_onDropItem` da ficha do Treinador passa por `addTrainerItems`. O assistente de criar Treinador também.
  - `PMPActor._onUpdate` (mudança de nível) e `PMPItem._onDelete` (Classe) chamam `syncClassFeatures`.
  - Configuração nova: `autoClassFeatures`.
- Clicar no nome do item abre a descrição dentro da ficha (lápis = editar). A ficha de item abre na aba Descrição para Região, Origem, Classe, Especialização, Talento, Habilidade e Habilidade Passiva.
- Compêndio: o "Habilidade: …" das 18 Especializações virou parágrafo (`fixSpecAbility` em build-packs).
- Testes: `tests/trainer-items.test.mjs` (Foundry simulado).
- Ainda não testado no Foundry: `DialogV2.wait` com `render` (v13), `_onDropItem(event, item)` do ActorSheetV2.
- Ficha do Pokémon: o "+" de Talento/Habilidade Passiva ainda cria em branco (estender o seletor depois).

## Assistente de subir de nível do Treinador (14/12/2026, não commitado)
- `src/applications/trainer-level-up.mjs` (`levelUpTrainer`, também em `game.pmp.levelUpTrainer`). Sobe um nível por vez; se a progressão sugerir mais de um, faz em sequência. Para cada nível:
  - mostra os ganhos: prof, PV, Pokéslots, SR, características e Habilidades de Classe do nível;
  - Incremento no Valor de Atributo: +2, +1/+1 (máx. 20, `applyASI`) ou Talento pelo seletor;
  - Classe no nível 2 (se não tiver) e Especialização nos níveis 7 e 18, pelo seletor;
  - Determinação (13): proficiência numa resistência. Foco (14): perícia proficiente vira especialista;
  - card no chat com o resumo. As Habilidades de Classe e as gerais entram pelo `syncClassFeatures`.
- Compêndio novo `trainer-features` (6 Habilidades gerais: Rastreador 1/descanso longo, Treinador Mestre 2/descanso longo…), concedidas pelo nível com `grantedBy: "general"`.
- Reservas de pontos: Capanga e Tático = `@level`, Coração Puro = `@level * 5`. `PMPItem._preCreate` agora avalia a fórmula de usos com os dados do ator; antes, itens do compêndio entravam com 0 usos.
- Progressão: `trainerLevelProgress` (rules) e `levelProgress` (helpers/trainer-progress), conforme a configuração `trainerLevelMethod`. A ficha mostra "Equipe: 11 / 12" ou "Pokédex: x / y" e o botão ↑ pisca quando dá para subir; também há um aviso quando um Pokémon muda.
- Pokédex: `details.pokedex.species` (Set, preenchido sozinho na criação/atualização de Pokémon com Treinador) + `details.pokedex.extra` (ajuste do Mestre); `details.pokedex.count` é derivado. A lista fica na aba Equipe. Migração `backfillPokedex` no `ready` (schemaVersion < 0.3.1).
- Testes: `tests/trainer.test.mjs` (progressão, `applyASI`) e `tests/trainer-items.test.mjs` (Habilidades gerais).

## Revisão das opções do Treinador + automação (14/12/2026, não commitado)
- Contagem conferida com os livros:
  - Regiões: 9. Sinnoh não era lida (título "SinnoH" no PDF); Paldea vem do livro Gen 9 (`parse_character.py` recebe o `gen9.txt` como 3º argumento).
  - Talentos: 36. Faltavam Curandeiro, Mente Afiada e Sortudo (título em maiúsculas).
  - Batem com o livro: Classes 12, Origens 7, Especializações 18, Habilidades Passivas completas.
  - Deoxys "Pressure + Transformer" agora recebe as duas passivas.
- Erros corrigidos: Kanto estava com os bônus de Sinnoh (+2 CON/+1 FOR e Atletismo); Galar somava as duas opções (+3/+3); Maníaco por Insetos sem Natureza; Sombrio/Alquimista/Esquiador davam as duas perícias em vez de uma à escolha.
- `tools/grants.mjs`: tabela escrita à mão com a mecânica de cada Região, Origem, Especialização, Habilidade de Classe (Patrulheiro, Enfermeiro, Pesquisador, Guru, Versátil) e Talento. Ela é a fonte de `abilityBonuses`, `grantedSkills`, `system.benefits` e `flags.pmp.grants` (choose / features / ifRegion / startingMoney) em build-packs.
- Item: campo novo `system.benefits` (`benefitsField`) em todos os tipos do Treinador, mais `formula` nos itens usáveis (rolada ao usar).
- `src/helpers/grants.mjs`:
  - `resolveGrants` abre um diálogo para as escolhas (abilitySet, asi, ability(+save), skill(+expertise), option) e grava o resultado no item; `mergeIntoItem` faz a soma.
  - `grantedFeatureData` cria as Habilidades com usos, marcadas `grantedBy` = id do item.
  - Talento/Especialização pendentes abrem o seletor depois.
- `addTrainerItems` e `syncClassFeatures` chamam `resolveGrants`. A sync remove Habilidades cujo item de origem saiu; `PMPItem._onDelete` dispara a sync.
- Ficha do Treinador: `aggregateBenefits` + `skillProficiency` (rules/trainer) juntam atributos, perícias com "vira especialista", resistências, CA, iniciativa, PV por nível (Robusto), deslocamentos (`attributes.speeds`), `rerollLow` (Kalos: `d20Term(mode, 2)` = `1d20r<3`) e CA + atributo da Classe (Aumento de CA, `CLASS_AC_ABILITY`).
- Origem Nobre: ₽2.600 fixos no assistente de criar Treinador.
- Itens já colocados em atores antes disto não têm `benefits`: remover e adicionar de novo (ex.: Kanto antigo com bônus errado).
- Ainda só texto: efeitos sobre os Pokémon (Treinador Ás, Ritmo, Colecionador, Comandante, Guru Mente, Paldea…), o 1d4 das Especializações, talentos de Pokémon, e vantagens situacionais (Alola, Galar, Hoenn Deserto/Floresta).

## Efeitos das Classes nos Pokémon (14/12/2026, não commitado)
- `src/rules/trainer-classes.mjs` (puro): `classEffects(ids, {wisMod, chaMod, level})`, `buffOptions(id)`, `ivFromD20`, `shinyEggThreshold` (96/91; Boa Genética −5), `TEMP_HP_FEATURES` (pokechef, lider-inspirador).
- `src/helpers/trainer-classes.mjs`: `effectsFor(trainer)`, `pokemonEffects(pokemon)` (passivos + flag `teamBuff` do Treinador), `onFeatureUse(item)`, `setTeamBuff`/`clearTeamBuff`, `applyTempHP`, `nurseTempHP`. Configuração `autoClassEffects`.
- Onde se aplica:
  - Ficha do Pokémon (`data/actor/pokemon.mjs`): CA + buff; deslocamento +3 (Ritmo de Combate); resistência de SAB + SAB do Treinador (Mente); `system.trainerEffects`.
  - Moves (`move-workflow.mjs`): ataque e dano +1 (Treinador Ás) + buff; vantagem (Somos Uma Equipe); alvos com desvantagem em Moves danosos; cura +1 Ponto de Amplificação (Espírito de Cura); confusão `2d6kl` (Mente). `rollSavingThrow` aceita `mode`.
  - Captura (`wizards.mjs`): Prof ×3 (Colecionador); + CAR (Especialista em Captura) e Centro Pokémon ao capturar; Tenho que Pegar Todos (caixa de vantagem que gasta o uso; d4 = 4 devolve a bola); +1 de Lealdade (Comandante).
  - Enfermeiro: PV temporários = nível em até 6 Pokémon da equipe, no descanso longo e no Centro Pokémon da ficha.
  - Uso de Habilidade (`item.mjs`):
    - Mentor, Espírito, Melhores Amigos e Somos Uma Equipe: escolha → `teamBuff`, que acaba no início do próximo turno do Treinador ou no fim do combate (`combat.mjs`).
    - Pokéchef (2d4+2 → 2d8+4 → 4d6+6) e Líder Inspirador: PV temporários nos alvos marcados.
    - Bloqueia o uso sem usos restantes.
  - Criador (`gm-tools.mjs`): +2 para reproduzir, incubação `2d100kh`, IVs por 1d20 ao chocar, limiar de Brilhante.
  - Pesquisador: aviso de Talento extra no nível 10 do Pokémon.
  - Compêndio: fórmula 1d6 em Mestre de Batalha, Ritmo de Combate e Apoiador; Líder Inspirador `@level + @abilities.cha.mod`.
- Segunda leva (14/12, não commitada): tudo o que era manual virou automático.
  - Novos arquivos:
    - `src/helpers/class-actions.mjs`: uso pela ficha (`USE_HANDLERS`), ganho de Habilidade (`onFeatureCreated`), `pool`/`spend` (reservas de pontos, tabela `POOLS` em rules), Corpo (`syncBody`), Troca de Habilidade, Pokédex (`pokedexReward`), Capture Styler (`styledBy`).
    - `src/helpers/class-reactions.mjs`: botões de reação nos cards (hook `renderChatMessageHTML`). Cada reação cria um card novo; se o dano já tinha sido aplicado sozinho (`damage.applied`), aplica só a diferença.
    - `src/helpers/class-combat.mjs`: Analista/Preparação (flags `analyzed`/`studied` no Treinador, limpas no fim do combate), lições (`lessons` no Pokémon), Encrenca em Dobro (`exposed`), opções da janela de dano, Ataques Disciplinados.
    - `src/helpers/medicine.mjs` + `src/rules/medicine.mjs`: usar remédio/berry num Pokémon (configuração `autoMedicine`).
    - `src/helpers/hatch.mjs`: choque do ovo com herança (Moves Iniciais, Passiva d20) e Criador (IVs em `flags.ivs`, Cuidado e Carinho, Boa Genética, Mestre dos Traços). O ovo guarda `parents`.
    - `src/helpers/tm.mjs`: soltar TM na ficha do Pokémon ensina o Move; Tutor Capacitado (`tmUsed`).
    - `src/helpers/socket.mjs`: `ownerCall` (o Mestre executa update/applyDamage/flags/status em fichas alheias). `system.json` agora tem `"socket": true`.
  - Moves temporários: `flags.tempMove.until` "use" (some depois de usar) ou "longRest" (some no Centro Pokémon). Move aprimorado: `flags.enhanced`.
  - Lealdade efetiva (`details.effectiveLoyalty`): acima do SR controlável = −3 (Guru: −2); usada na obediência e nas resistências, com aviso no cabeçalho.
  - Inspiração/1d6 do Tutor Mestre: flags `inspiration` e `bonusDie` no Pokémon (opção na janela de rolagem e botão no chat).
  - Compêndio: usos de Conexão Profunda, Ligação Forte e Preparação Estratégica.
- Continua só texto (sem mecânica no sistema): Troca Rápida (só conta usos), autonomia do Espírito, ações do Melhores Amigos, vantagem situacional da Conexão Profunda, saber onde a espécie "vista" está (Pesquisador), o assobio da Ligação Forte.
- Testes: `tests/trainer-classes.test.mjs`, `tests/trainer-classes-helpers.test.mjs` e `tests/class-actions.test.mjs`. 87 passam; `npm run check` ok.

## Talentos: Treinador / Pokémon / os dois (14/12/2026, não commitado)
- O livro marca cada talento com ícones (boné = Treinador, Pikachu = Pokémon), páginas 74–80. Conferidos renderizando as páginas. A tabela fica em `FEAT_TARGET` (`tools/build-packs.mjs`).
  - Só Treinador: Curandeiro, Mestre do Tipo, Pequeno Grande, Sortudo.
  - Só Pokémon: Adepto de Terreno, Alerta, Controlador de Área, Corpo Apto, Escultor de Poder, Exploradores (Céus/Mares/Profundezas), Incansável, Investida Poderosa, Mestres de Combate (Distância/Corpo a Corpo), Move Extra, Sentinela.
  - Os demais (18) servem aos dois.
  - Antes, a dedução pelo texto errava Adepto de Terreno, Alerta e Sentinela (estavam como os dois) e Curandeiro e Sortudo (idem).
- `featAllowed(target, actorType)` em `rules/trainer-classes.mjs`. `PMPItem._preCreate` recusa o talento no ator errado, com aviso; isso cobre arrastar, seletor, Troca de Habilidade e o Talento da Boa Genética.
- Seletor: filtra pelo ator e mostra "— Treinador/Pokémon/Treinador e Pokémon". O "+" de talentos na ficha do Pokémon agora usa o seletor. A linha do item mostra ícone (usuário/pata).
- Migração 0.3.2 (`migrateFeatTargets`): corrige o alvo dos talentos já nas fichas e sussurra ao Mestre os que ficaram no ator errado (não apaga).

## Talentos dos Pokémon (14/12/2026, commit 4278784, Release v0.3.3)
- Regras puras: `src/rules/pokemon-feats.mjs` (`talentsAtLevel`/`expectedTalents` com a redistribuição do capturado em nível alto, `maxKnownMoves`, `explorerCheck`, `terrainActive`, `POWER_ATTACK` −5/+10, `hitDieHealing`). Testes: `tests/pokemon-feats.test.mjs`.
- Foundry: `src/helpers/pokemon-feats.mjs`, configuração `autoPokemonFeats`.
  - Exploradores (Céus/Mares/Profundezas): pré-requisitos checados; o Move ganho fica sempre memorizado (`flags.alwaysKnown`, não conta no limite). Move Extra: limite 5. Incansável: +1 PP.
  - Adepto de Terreno: escolha do terreno ao ganhar (`benefits.terrain`); a Configuração da Cena ganhou "Terreno" e "Ginásio" (`flags.pmp.terrain/gym`); +2 ataque, +2 Natureza/Percepção/Sobrevivência, dano extra = Prof 1×/turno.
  - Mestres de Combate: botões no card do Move (ataque −5 / +10 de dano nos acertos; Distância também na CD). Investida Poderosa: caixa na janela de dano (+5). Controlador de Área e Escultor de Poder: notas no card.
  - Corpo Apto: carência +3 rodadas e cura por dado de vida (`hitDieHealing`). Benefícios dos talentos (atributos, perícias, resistências, iniciativa, deslocamento, Robusto, CA +1, Observador) somados em `data/actor/pokemon.mjs`.
  - Talentos por nível: `details.capturedLevel` (gravado na captura); subir de nível abre o seletor; a ficha mostra talentos esperados x tidos com botão (Especialista em Aprendizado +1 no nível 10).
- Compêndios regerados. 93 testes passam; `npm run check` ok.

## Fechamento da ficha do Treinador (14/12/2026, v0.3.4)
Auditoria item por item das opções do Treinador; o que era só texto ou contador virou automação. Configuração nova `autoTrainerOptions`.
- Regras puras: `src/rules/trainer-options.mjs` (tabela `SITUATIONAL`, `specDie`, `reductionDie`, `floorNatural`, `typeMasterEffects`, `littleBigEffects`, `nextEvolutionLevel`…). Testes: `tests/trainer-options.test.mjs` e `tests/trainer-options-helpers.test.mjs`.
- `src/helpers/trainer-options.mjs`:
  - Janela de rolagem (`situationalExtras`/`paySituational` em `dice/d20.mjs`): 1d4 das 18 Especializações conforme a rolagem (rank 2: caixa de vantagem 1×/descanso longo, flag `advUsed` no item; rank 3: natural 2–9 = 10, `applyFloor10`); vantagens de Alola, Galar, Hoenn (ambiente em `benefits.environment`), Unova, Origens (gastam o uso), Ator, Explorador de Cavernas, Disputador, Mestre do Tipo, Determinação; Aura de Treinador no Pokémon escolhido.
  - Usos pela ficha (`trainerOptionUse`, chamado em `PMPItem.use`): Curandeiro (1d6+4+DV, flag `healerUsed` até descanso), Análise Estratégica (Investigação vs 10+nível, sussurra tipos e fraquezas), Rastreador (SAB CD 15), Alquimista (cria Poção, apagada no descanso longo), Metalúrgico (flag `metalProtection`), Aura (`auraPokemon`), Brilho Terastal de Paldea (`terastalGlow` = +1,5 m), Jogador de Equipe (flag `bonusDie` 1d4 no aliado).
  - Pokémon (`trainerOptionEffects`, usado em `data/actor/pokemon.mjs` e `move-workflow.mjs`): Mestre do Tipo (+2 acerto/dano, +2 com STAB, 1d4 nas perícias proficientes, +1 dado 1×/combate via `buildDamage({extraDice})`, + SAB/CAR na captura); Pequeno Grande (+1 acerto/CD, +½ Prof no dano, PV e CA por estágios restantes, Moves da forma final na ficha marcados com *). `details.nextEvoLevel` gravado no `applySpecies`.
  - Captura: teste de CAR de Alola (+1 Lealdade). Descansos (`onTrainerRest`): limpa as flags, estudo de perícia de Johto (`johtoSkill`), lembretes.
- `src/helpers/trainer-reactions.mjs` (botões no chat): Sortudo (testes, contra ataques e resistências), rolar de novo (Johto, Artista Marcial), Bonne Chance (19 natural), Treinador Mestre (evitar ataque / passar no teste), reduções de dano (Corpo e Mente, Piromaníaco/Esquiador por tipo do Move e rank, proteção do Metalúrgico), 1d4 do Jogador de Equipe num Treinador.
- Concessões: Habilidades concedidas agora têm `id` → `system.identifier`; novas: Brilho Terastal, Artista Marcial (refazer), Alquimista (Poção), Metalúrgico (proteção). Talento Mestre do Tipo pede o tipo (`choose: specType`).
- Migração 0.3.4 (`migrateTrainerOptions`): identificadores nas Habilidades antigas, cria as Habilidades novas, `nextEvoLevel` dos Pokémon, ambiente de Hoenn deduzido; sussurra ao Mestre o que precisa ser escolhido de novo (Hoenn Deserto/Floresta, Mestre do Tipo).
- Ficam como texto, por depender só da narrativa: Atenção Aguçada, telepatia do Psíquico, sentidos do Místico e do Domador, ações bônus de Acrobata/Dedos Rápidos/Sorrateiro, carga do Musculoso, Mente Afiada, Esquivo, reação de agarrar do Disputador, Troca Rápida, autonomia do Espírito, ações do Melhores Amigos, assobio da Ligação Forte.
- 104 testes passam; `npm run check` ok.

## Pendências da ficha do Treinador fechadas (14/12/2026, v0.3.5)
- Pequeno Grande: `finalForms` lista as formas finais; com mais de uma, a ficha do Pokémon mostra o botão "Pequeno Grande: forma final" (`chooseLittleBigFinal`, flag `littleBigFinal` = nome da forma final). Sem escolha, mostra os Moves de todas.
- Análise Estratégica: o sucesso grava `analysisTarget` no Treinador (some no descanso longo); "(orientar)" escolhe um aliado → flag `guidance`; o próximo ataque contra o alvo ou resistência a um Move dele tem vantagem e gasta a flag (`guidanceOnAttack`/`guidanceOnSave` em `move-workflow.mjs`).
- Kit de Primeiros Socorros: usar o item estabiliza quem está a 0 PV sem teste; 10 usos por kit (flag `kitUses`, ao zerar tira 1 da quantidade). Sem kit, pergunta se segue. Curandeiro: alvo a 0 PV volta com 1 PV; o tratamento também gasta o kit.
- Disputador: usar o talento com um alvo marca o agarrão (condição Agarrado + flag `grappledBy`), imobiliza (os dois Impedidos) ou solta. Ataques de Move contra quem você agarra têm vantagem, exceto se você estiver Impedido (`grapplerAdvantage`).
- 106 testes passam; `npm run check` ok.

## Ficha do Pokémon, etapa 1: dados + recolher/liberar (14/12/2026, v0.3.6)
Ordem aprovada para a ficha do Pokémon: (1) correções de dados + recolher/liberar; (2) Passivas de combate direto (dano, imunidades, redução, reações ao corpo a corpo, crítico); (3) Passivas de estágios, clima, terreno, cura, entrada/saída; (4) efeitos secundários dos Moves aplicados sozinhos (com opção de voltar aos botões); (5) formas e lembretes das Passivas narrativas. Nenhuma das 321 Passivas tem automação ainda.
- Dados: `parse_abilities.py` agora ignora o título "Habilidades Passivas" (`NOT_ABILITIES`) e as linhas de diagramação do livro Mega (`JUNK_LINES`: "Zero, Tera", "Tabela de Consulta Rápida"), e tira o "Observações:" solto no fim. Corrigidos: Unseen Fist e Hunger Switch. 321 Habilidades. "Pressure + Transformer" (Deoxys) NÃO é erro: ele tem as duas, e o código já trata " + ".
- Recolher/liberar: regras puras em `src/rules/switching.mjs` (`recallWarnings` 18 m e primeiro turno completo, `switchPlan`, `freeCellNear` a até 4,5 m, `toMeters`), testes em `tests/switching.test.mjs`. Foundry em `src/helpers/switching.mjs`, configuração `autoSwitching`.
  - "Em campo" = token ligado ao ator na cena aberta (sem campo novo nos dados).
  - Botões: "Liberar/Recolher" no cabeçalho da ficha do Pokémon (só com Treinador) e ícone em cada espaço da aba Equipe (o espaço em campo ganha contorno dourado).
  - Liberar pergunta se é troca (no lugar de quem está em campo) e oferece a Troca Rápida (gasta 1 uso = ação bônus). Troca normal: o novo assume a iniciativa de quem saiu (flag `rerollRound` no combatente) e rola a própria no início da próxima rodada. Depois de desmaio: ação livre e o novo só vira combatente no início da próxima rodada (flag `pendingEntries` no combate). Liberar sem trocar em combate: rola iniciativa na hora.
  - Recolher: zera estágios, solta `choiceLock`, encerra Dynamax (a Mega continua, pelo livro), dispara `Hooks.callAll("pmp.pokemonRecalled", actor)` para as Passivas. Status ficam; a contagem pausa porque o Pokémon deixa de ter turnos.
  - Flag `entered {combat, done}` no Pokémon: avisa ao recolher antes do fim do primeiro turno completo.
  - Criar/apagar token e combatente roda no Mestre: `gmRun("switch", …)` + `registerGMHandler` em `socket.mjs` (confere se quem pediu é dono do ator).
  - Limitação conhecida: no início da rodada, os efeitos de início de turno (Congelado) rodam antes de reordenar as iniciativas roladas de novo; depois da reordenação o turno volta a 0 com `pmpSkipTurnEffects` (sem repetir efeitos).
- 111 testes passam; `npm run check` ok.

## Ficha do Pokémon, etapa 2: Passivas de combate direto (14/12/2026, v0.3.7)
- Regras puras: `src/rules/abilities.mjs` (testes `tests/abilities.test.mjs`). Convenção: "+1 dado a cada 2" = 2 Pontos de Amplificação; "rola 2× maior" = 1; "rola 2× menor" = 1 Ponto de Redução; "metade" = +1 metade.
  - `effectiveMoveType` (Aerilate/Galvanize/Pixilate/Refrigerate/Dragonize, Normalize, Liquid Voice); `attackerAbilityMods` (Blaze/Torrent/Overgrow/Swarm < 1/3 PV, Adaptability, Technician pelo dado no nível 17, Dragon's Maw, Rocky Payload, Steelworker, Transistor, Fire Mane, Flare/Toxic Boost, Guts (sem metade da queimadura), Flash Fire ativo, Gorilla Tactics (+ trava como Choice), Hustle, Huge/Pure Power, Iron Fist, Mega Launcher, Strong Jaw, Sharpness, Reckless, Punk Rock, Tough Claws, Sand Force, Solar Power, Sheer Force, Analytic, Water Bubble, Electromorphosis/Wind Power (carga), Defeatist, Supreme Overlord, Compound Eyes, Super Luck, Sniper ×3 no crítico).
  - `abilityEffectiveness` (Scrappy/Mind's Eye, Tinted Lens, Filter/Solid Rock/Prism Armor, Wonder Guard, Tera Shell); `defenderAbilityMods` (imunidades e absorção: Levitate, Eelevate, Flash Fire, Well-Baked Body, Volt/Water Absorb, Dry Skin, Earth Eater, Motor Drive, Lightning Rod, Storm Drain, Sap Sipper, Wind Rider, Bulletproof, Soundproof, Overcoat, Telepathy, Good as Gold; redução: Thick Fat, Heatproof, Water Bubble, Purifying Salt, Fur Coat, Aura Guard, Ice Scales, Punk Rock, Fluffy, Marvel Scale; Dry Skin com Fogo; Battle/Shell Armor); `incomingDamage` (Disguise, Multiscale, Shadow Shield, Sturdy — no `_applyPokemonDamage`); `effectiveDefenderKeys` (Mold Breaker/Teravolt/Turboblaze; `UNBREAKABLE`).
  - `attackPairMods` (No Guard, Merciless, Unaware, Wonder Skin), `damagePairMods` (Neuroforce, Rivalry), `auraAttackMods`/`auraTargetMods`/`plusMinus` (Battery, Power Spot, Steely Spirit, Plus/Minus, Dark/Fairy Aura, Aura Break, Ruin ×4, Friend Guard; Victory Star no `moveContext`).
  - `abilityStatusImmunities` + `CURE_AT_END_OF_TURN`; `contactReactions` (Static, Flame Body, Poison Point, Effect Spore, Cute Charm, Rough Skin, Iron Barbs, Gooey, Tangling Hair, Weak Armor, Aftermath (Damp), Innards Out; notas: Mummy, Lingering Aroma, Wandering Spirit, Perish Body, Pickpocket, Toxic Debris, Cursed Body); `attackerOnHit` (Poison Touch, Stench, Toxic Chain); `hasSecondaryEffect`.
- Foundry: `src/helpers/abilities.mjs` (configuração `autoAbilities`): `abilityKeys` (com Mega, só a Passiva da Mega; Neutralizing Gas de outro em campo anula), `nearbyPokemon` (tokens da cena, distância em m, aliado = mesma disposição), marcas `flashFire`/`charged`/`disguiseBroken` (limpas no fim do combate; ao recolher, menos Disguise), `abilityBlocksStatus` (também Flower Veil, Pastel Veil, Sweet Veil de aliados), `abilityEndOfTurnCures`, `afterDamageReactions`, `stenchOnAttack`, `toxicChainOnSave`.
- Fluxo (`move-workflow.mjs`): `ctx.moveType` (tipo efetivo em STAB, clima, itens, efetividade, card), `ctx.abil`, `ctx.aura`, `ctx.abilKeys`; ataque por alvo; testes (Wonder Skin +5, No Guard, Toxic Chain); dano com grupos de rolagem por alvo (`groupFor`: amp/red/sem crítico diferentes rolam à parte, ícone de dado na linha); `absorbMove`; reações depois de aplicar; botões de condição/estágio respeitam Sheer Force, Shield Dust e imunidade a Moves de status. Pressure gasta 2 PP (alvo inimigo, sem área). Klutz anula `heldKeys`. Magic Guard e Heatproof no fim do turno.
- Ficam para as próximas etapas: Slow Start, Stakeout, Grass Pelt (terreno de batalha), Serene Grace (etapa 4), Ice Face e formas (etapa 5), Parental Bond, Skill Link, Lightning Rod/Storm Drain redirecionando (só a absorção é automática), Magic Bounce, Synchronize, Corrosion.
- 123 testes passam; `npm run check` ok.

## Ficha do Pokémon, etapa 3: campo de batalha e Passivas de estágios/clima/cura/entrada (14/12/2026, v0.3.8)
- **Campo de batalha** (`src/rules/battlefield.mjs`, `src/helpers/battlefield.mjs`, configuração `autoBattleField`, estado na configuração oculta `battleFieldState` = `{weather:{key,until,holder,source}, terrain:{key,until,source}}`):
  - Climas: `rain, sun, sand, hail, snow, primalRain, primalSun, winds` (chaves diferentes do clima natural; `weatherGroup` mapeia os dois). Terrenos: `electric, grassy, misty, psychic`. Vale para o campo todo.
  - Criado por Moves (`FIELD_MOVES`, em `useMove` → `fieldFromMove`) e Passivas (`FIELD_ABILITIES`, na entrada). Só o Mestre grava (`gmRun("battlefield")`, sem exigir dono: Seed Sower no Pokémon do Mestre). Mesmo clima não reinicia; Primal só cai para Primal e acaba quando o portador sai (`holder`; gancho `pmp.pokemonRecalled`).
  - 5 rodadas (`until` = rodada final; expira no início da rodada seguinte, `expireBattleField`). Fora de combate ou pelo Mestre sem duração: `until:null`. Acaba no fim do combate.
  - Clima de batalha substitui o natural (`naturalWeather()` vazio enquanto houver); Cloud Nine/Air Lock em campo suprimem os dois. `abilityWeather()` = de batalha, senão natural (para as Passivas). `storedWeather()` = só configurações, usado no preparo da ficha (não percorre tokens).
  - Efeitos: `fieldDamageMods` (Água/Fogo ±, Primal anula, Solar Beam/Blade, Terrains, Earthquake no Grassy, Dragão no Misty), `fieldTargetReduction` (Snowscape), `windsEffectiveness`, `fieldAutoHit` (Thunder/Hurricane na chuva), `fieldBlocksStatus` (sol: congelado; Electric: sono; Misty: status, só no chão), `weatherTurnDamage` (areia/granizo no início do turno; Overcoat, Magic Guard, Sand Veil, Safety Goggles…), `terrainTurnHeal` (Grassy no fim do turno), Electric Terrain acorda quem está no chão. Ferramenta do Mestre "Campo de Batalha" no diretório de Atores.
  - Não automático: Blizzard sem teste no granizo, vantagem em resistência de Pedra na areia, Solar Beam sem carga no sol, Thunder/Hurricane −5 no sol, Psychic Terrain sem ação bônus, Weather Ball.
- **Estágios** (`stageChangeMods`; `actor.changeStage(stat, delta, {by: uuid})` — sem `by`, botões da ficha mudam sem Passivas): Contrary, Simple, Clear Body/White Smoke/Full Metal Body, Hyper Cutter, Big Pecks, Keen Eye, Mirror Armor (devolve; não devolve o devolvido), Defiant, Competitive. `applyMoveStages`, reações e absorções passam `by`. `changeStage` liberado no `ownerCall`.
- **Entrada** (`src/helpers/ability-battle.mjs` `onEnterBattle`; início do combate na ordem da iniciativa — o clima do mais lento fica — e `createCombatant` com combate iniciado): clima/terreno, Intimidate (SAB, CD 8+Prof+FOR/CAR, 9 m; Guard Dog sobe), Download, Moody (1d5/1d4), Intrepid Sword/Dauntless Shield/Supersweet Syrup (uma vez por combate, marca `abilityOnce`), Curious Medicine, Costar, Frisk, Anticipation, Forewarn, Slow Start (marca `slowStart {combat, turns}`), avisos (Unnerve, Trace, Imposter, Screen Cleaner, Pressure).
- **Ao ser atingido** (`hitReactions` → `stageReactionsAfterHit`): Justified, Rattled, Stamina, Steam Engine, Water Compaction, Thermal Exchange, Anger Point, Berserk, Anger Shell, Seed Sower, Sand Spit, Cotton Down (CON, 6 m). **Ao derrubar** (`koReactions`): Moxie, Chilling/Grim Neigh; Beast Boost vira aviso.
- **Turnos**: fim do turno — Hydration/Shed Skin antes do dano de status, Poison Heal no lugar do veneno, Rain Dish, Ice Body, Dry Skin, Solar Power, Speed Boost (não na rodada em que entrou na troca: marca `entered` agora tem `round`), contador do Slow Start. Início do turno — dano de areia/granizo.
- **Velocidade/CA** (`fieldStatMods` no preparo do Pokémon): Swift Swim, Chlorophyll, Sand Rush, Slush Rush, Surge Surfer (deslocamento ×2), Sand Veil/Snow Cloak (+2 CA e resistências), Slow Start (½). Iniciativa ajustada no início de cada rodada (`adjustFieldInitiative`, marca `fieldInit {applied, at}` no combatente).
- **Ataque**: Protosynthesis/Quark Drive (+1 Ponto), Orichalcum Pulse/Hadron Engine (vantagem), Slow Start (½ corpo a corpo), Flower Gift (aura), Stakeout (×2 contra quem entrou e ainda não terminou o primeiro turno), Grass Pelt (2×Prof no Grassy).
- **Saída**: Regenerator (1,5×nível, mín. 3) e Natural Cure ao recolher; Natural Cure no fim do combate.
- Klutz em `heldKeys` não checa mais Neutralizing Gas (evita percorrer tokens no preparo dos dados).
- Ficam para depois: Opportunist, Harvest, Ripen, Cheek Pouch, Triage, Unnerve bloqueando berries, Booster Energy, Forecast/Mimicry (etapa 5), Trace/Imposter (troca de Passiva à mão).
- 134 testes passam (`tests/battlefield.test.mjs` novo); `npm run check` ok.

## Ficha do Pokémon, etapa 4: efeitos secundários dos Moves automáticos (14/12/2026, v0.3.9)
- **Dados** (`tools/extract/parse_moves.py` `parse_effects`, reescrito frase a frase): condições e estágios têm `target` (self/target) e `trigger` `{kind, min, max}`; kinds `auto` (ao usar), `hit`, `attackNatural` (min), `saveFail`, `saveNatural` (max), `manual` (só botão).
  - Gatilho pela frase (natural → falha/"teste…, ou ter" → acerto); sem gatilho: no alvo, falha (Move com teste) ou acerto (com ataque); no usuário, ao usar. "Além disso…" herda o gatilho da frase anterior.
  - Alvo do estágio: "do alvo"/"dele" depois do atributo; imperativo/"você… sua" = usuário; senão o sujeito mais próximo antes (alvo/criatura × você/este Move). Atributos só com maiúscula (não confundir "ataque").
  - `MANUAL_EFFECTS` (Outrage/Thrash/Petal Dance/Raging Fury/Rage, Alluring Voice, Burning Jealousy, proteções que reagem, Sticky Web, Toxic Spikes, Flower Shield) e frases reativas ("direcionar um ataque", "entrar nessa área") → `manual`. `DROP_CONDITIONS` (Dream Eater, Hail).
  - Revisado à mão: os 69 Moves que mudaram e os grupos alvo+auto / alvo+acerto. Corrigidos, entre outros: Close Combat, Overheat, Draco Meteor, Superpower, V-create, Leaf Storm (no usuário); Acid Spray, Venom Drench (no alvo); Fire Fang, Fire Punch, Poison Jab, Gunk Shot, Incinerate (condições que faltavam); Double Team, Howl, Geomancy (estágios perdidos).
  - Pipeline: `parse_moves.py` → `repair.py output/species.json output/moves.json` → `node tools/build-packs.mjs`. Teste de regressão em `tests/move-effects.test.mjs` lendo `moves.json`.
- **Modelo**: `effects.conditions[].target`, `effects.stages[].trigger` (padrão `manual`), `effects.version` (compêndio = 2, `EFFECTS_VERSION`). Itens antigos nos mundos usam os efeitos do compêndio com o mesmo identificador (`moveEffects`/`moveEffectsSync`, cache do índice carregado no `ready`), sem reescrever o item.
- **Automação** (`src/rules/move-effects.mjs` `dueEffects`/`triggerFires`/`widenTrigger`; configuração `autoMoveEffects`; também respeita `autoMoveConditions` e `autoStages`):
  - Moves sem dano: aplica ao usar (`auto`), após o ataque (`hit`/`attackNatural`) e após os testes (`saveFail`/`saveNatural`).
  - Moves de dano: o devido no ataque vai em `attack.effects` da mensagem de ataque; no teste (se o teste decide o dano, sem ataque) em `saves.effects`; os `auto` também. Tudo aplicado no fim de `rollMoveDamage` (`effectsAfterDamage`), uma vez: `useEffectsDone` no card, `effectsDone` na mensagem de origem. Teste depois do acerto (Nuzzle) aplica na hora.
  - Efeitos no usuário disparam uma vez se algum alvo cumprir. Serene Grace dobra as faixas. Sheer Force, Shield Dust e imunidades (`abilityBlocksEffect`) valem; condição pelo `applyCondition` (liberado no `ownerCall`), estágios por `stagesTo` (com `by`, para Clear Body/Contrary…). Resumo "Efeitos de X" no chat.
  - Card: com automação, botões só para efeitos `manual`; linha com os automáticos e seus gatilhos. Desligada: todos os botões como antes.
  - `hasSecondaryEffect` não conta condição no próprio usuário.
- Não automático: Tri Attack (d6), Secret Power, efeitos fora de condição/estágio (recuo, troca forçada, cura por dano…), Opportunist.
- 140 testes passam; `npm run check` ok.

## Ficha do Pokémon, etapa 5: formas, tipos e lembretes das Passivas (14/12/2026, v0.3.10)
- Regras em `src/rules/forms.mjs` e `src/rules/reminders.mjs`; cola em `src/helpers/forms.mjs` (`registerForms`); configuração `autoForms` (também exige `autoAbilities`). Estado em flags do ator: `form`, `formRest`, `typeOverride`, `proteanUsed`, `hangry`, `truant` (as quatro últimas em `BATTLE_FLAGS`: somem ao recolher e no fim do combate).
- Formas (modificadores do texto da Passiva; Herói tirado da diferença entre as fichas de Palafin), aplicadas no `prepareDerivedData` antes dos modificadores de atributo; ficha criada já na forma alternativa (`FORMS[x].species`) não soma de novo:
  - Zen Mode: PV < 50% (gancho `updateActor` no GM) → +4 CA, FOR ↔ SAB, Fogo/Psíquico (Galar: Gelo/Fogo); volta acima de 50% e no fim do combate.
  - Shields Down: PV < 50% → Núcleo (+6 DES, −4 CA, perde a imunidade a status) até descanso curto ou longo.
  - Schooling: início do turno, nível 5+, PV > 25% → School (+5 CA, +7 FOR/DES/CON, a CON extra não muda PV); < 25% → Solo e `formRest` até descanso.
  - Ice Face: golpe corpo a corpo de Move (`applyDamage` recebe `melee`) não causa dano → Noice Face (−2 CA, −4 FOR, +7 DES); volta quando começa granizo/neve (gancho `updateSetting` do campo) e no fim do combate; persiste na troca.
  - Stance Change: King's Shield → Escudo (CA = maior entre CA e DES); Move de dano → Lâmina (troca CA e DES se a CA for maior); volta a Escudo ao recolher.
  - Zero to Hero: recolhido em combate sem ter desmaiado → Herói até o fim do combate.
- Tipos em batalha (`system.battleTypes`; `typeList` devolve eles, então STAB, defesa e especializações seguem): Forecast (clima), Mimicry (terreno), Protean/Libero (antes do Move, uma vez por entrada), Color Change (depois do dano de Move), Zen Mode. Hunger Switch alterna no fim do turno e deixa Aura Wheel Sombrio (`effectiveMoveType` com `hangry`).
- Ficha: chips mostram os tipos atuais (tracejado quando mudaram) e a forma; clicar na forma desfaz forma e tipos à mão (`resetForm`).
- Lembretes: card do Move (Prankster em Move de Status, Gale Wings com PV cheios, Triage em cura/dreno, Gulp Missile em Surf/Dive); Truant nos turnos pares desde a entrada; Battle Bond ao derrubar; Power Construct abaixo da metade no fim do turno; entrada: Illusion, Hospitality, Stall, Quick Draw, Tera Shift (somados a `ENTRY_NOTES`).
- Não automático (troca de ficha à mão): Power Construct, Battle Bond, Gulp Missile, Tera Shift, Multitype/RKS System (já são fichas por tipo), Flower Gift/Cherrim (só visual).
- 145 testes passam; `npm run check` ok.

## Pendências das Passivas: berries, Opportunist, Booster Energy, tabelas e clima (14/12/2026, v0.3.11)
- **Berries seguradas** (`src/rules/berries.mjs`, `src/helpers/berries.mjs`; dentro da configuração dos itens segurados; Klutz barra). No Pokémon, item `gear` de categoria `berry` no inventário conta como segurado (`heldDocs`).
  - Cura ao cair abaixo do limite (Oran/Sitrus 50%; Figy/Wiki/Mago/Aguav/Iapapa 25%, confundem pela Natureza); estágios a 25% (Liechi, Petaya, Ganlon, Apicot, Salac, Micle +2 Precisão, Lansat +2 Crítico, Starf d6 com 6 = rola de novo); Custap avisa.
  - Status: Cheri, Chesto, Pecha, Rawst, Aspear, Persim, Lum (no fim de `applyCondition`).
  - Resistência (Occa… Roseli, Chilan): metade do dano de Move do tipo, antes da Focus Sash.
  - Ao receber dano: Enigma (super efetivo), Kee (ataque corpo a corpo), Maranga (ataque à distância). Leppa: 10 PP quando o Move zera.
  - Passivas: Ripen dobra cura, resistência (¼ do dano) e estágios (não Lansat/Micle/Custap nem as de status); Cheek Pouch cura 2× nível; Harvest rola d4 no fim do turno (3–4 devolve a berry, cópia guardada em `flags.lastBerry`, some no fim do combate); Unnerve/As One de oponente em campo impede; Gluttony come as de 25% com 50%; Cud Chew avisa.
- **Opportunist**: no `changeStage` com `by`, aumento real de estágio faz oponentes com Opportunist a até 12 m (`nearbyPokemon`) aumentarem o mesmo (`opportunist: true` impede cadeia).
- **Booster Energy**: ao entrar em batalha, Protosynthesis sem sol / Quark Drive fora do Electric Terrain consome o item e marca `boosterEnergy` (em `BATTLE_FLAGS`, some ao recolher). Protosynthesis/Quark Drive ativas dão +2 no atributo mais alto (`highestAbility`, empate = o primeiro) no cálculo da ficha.
- **Tabelas nos efeitos dos Moves**: campo `roll {die,min,max}` em condições e estágios (`EFFECTS_VERSION` 3). Tri Attack (natural 17+, d6: 1–2 queimado, 3–4 congelado, 5–6 paralisado) e Diamond Storm (d4 3–4: +2 Defesa; antes saía sempre). Um dado por tamanho para cada criatura em `applyEffectsDue`; o card mostra "(d6: 1–2)".
- **Clima de batalha** (regras que já existiam em `rules/battlefield.mjs` e não estavam ligadas): `fieldNoSave` (Blizzard em Hail = dano total, o natural ainda congela) em `rollMoveSaves`; `fieldSaveAdvantage` (Pedra na tempestade de areia: vantagem) em `rollSavingThrow`.
- Ficam de fora: Acupressure (a tabela do d8 não veio na extração), Secret Power, berries de EV/Lealdade (Pomeg…), Razz, Berry Juice (sem gatilho), o Harvest fora de combate.
- 152 testes passam; `npm run check` ok.

## Acupressure e Secret Power (14/12/2026, v0.3.12)
- **Secret Power**: os efeitos ganharam `env` (ambientes separados por vírgula; vazio = sempre) e `EFFECTS_VERSION` 4. Tabela do livro com natural 15+: construção/plano e Electric Terrain → paralisado; caverna → atordoado; areia/terra/pedra → Precisão −1; água → Ataque −1; neve/gelo → congelado; vulcão → queimado; grama e Grassy Terrain → sonolento; Misty → At. Especial −1; Psychic → Velocidade −1; Ultra Espaço → Defesa −1.
  - Ambiente efetivo (`secretPowerEnv`/`currentEnv`): terreno de batalha primeiro, senão o ambiente da cena (`scene.flags.pmp.environment`, escolhido pelo Mestre no diálogo Campo de Batalha; não acaba com o combate). Sem ambiente, o card avisa e nada é aplicado.
  - `dueEffects(..., {env})`, o card e o botão de estágios só consideram os efeitos do ambiente.
- **Acupressure**: ao usar (com `autoMoveEffects`), rola d8 até cair num estágio que não esteja em +6 (8 = de novo) e dá +2 em si ou no primeiro aliado marcado como alvo (`acupressurePick`). Tabela tirada do texto (os números das linhas não vieram na extração).
- 154 testes passam; `npm run check` ok.

## Berries fora de combate: atributo, Razz, Berry Juice (14/12/2026, v0.3.13)
- **Pomeg, Kelpsy, Qualot, Hondew, Grepa, Tomato** (`TRAIT_BERRIES`, `addTraitBerry`, `useTraitBerry`): usar o item (configuração `autoMedicine`) pede o Pokémon, gasta 1 e acumula em `flags.traitBerries` {abilities, ac, speed (m), loyalty}. A ficha aplica: atributo −2 (no total, antes dos modificadores), CA −2, deslocamento −3 m, Lealdade +1 (limitada a −3…3; vale nos testes, nos PV e no controle). Some no descanso longo / Centro Pokémon (`onPokemonRest`). Aviso de redistribuição de EV quando havia EV no atributo. Ícone de maçã ao lado da Lealdade.
- **Razz Berry**: +1 na captura quando um Pokémon do Treinador no combate (vivo) a segura (`razzBonus`, no assistente de captura).
- **Berry Juice**: já funcionava pelo uso de remédios ("Restaura 10 PV").
- 155 testes passam; `npm run check` ok.

## Condições de Status: o que faltava do livro (14/12/2026, v0.3.14)
Tudo dentro de `autoStatusTurnEffects`.
- **Paralisado**: deslocamento pela metade (`statusMovementMult` no cálculo da ficha, com o Sonolento); iniciativa pela metade para baixo no início da rodada seguinte (`adjustFieldInitiative`, agora roda também com as Passivas desligadas); d4 = 1 → além de falhar, fica Atordoado (forçado) até o início do próximo turno, sem período de carência depois (`statusTurns.stunnedOwnTurn = 2`).
- **Sonolento**: deslocamento pela metade; ao recolher (`onRecalled`), a alternância recomeça (apaga `statusTurns.drowsy`).
- **Gravemente Envenenado**: ao recolher, o contador recomeça (apaga `statusTurns.badlyPoisoned`).
- **Queimado**: dado de vida no descanso rola 2× e fica com o menor (`hitDieFormula`).
- **Encantado**: `applyCondition(status, {source})` guarda `flags.charmedBy`; Moves (automação e botão) e Cute Charm passam a origem. Termina quando quem encantou desmaia (`faint`) ou é recolhido (`releaseCharms`), e quando o encantado é recolhido (sem carência).
- **Confuso**: Moves com ativação "reação" falham com aviso.
- **Atordoado**: aplicado no próprio turno (o combatente atual) marca `stunnedOwnTurn` e dura até o início do próximo turno (sai em `startOfTurn`); fora do turno, continua saindo no fim do próximo turno.
- 156 testes passam; `npm run check` ok.

## Fechamento das fichas: etapas 1–5 (14/12/2026, v0.3.15)
### Etapa 1: efeitos especiais dos Moves
Configuração `autoMoveSpecial`. Regras em `src/rules/move-special.mjs` (testes `tests/move-special.test.mjs`), Foundry em `src/helpers/move-special.mjs` e `move-workflow.mjs`.
- Recuo (`RECOIL` fração do dano causado; `RECOIL_ROLLED` Light of Ruin; `RECOIL_LEVEL` Chloroblast/Mind Blown/Steel Beam; Struggle ¼ PV máx.); Rock Head e Magic Guard anulam (Struggle não). Dreno (`DRAIN`; Absorb/Bitter Blade/Matcha arredondam para cima; Oblivion Wing ¾; Parabolic Charge até 5×nível), Big Root +1d12, Liquid Ooze inverte. Os dois saem em `applyDamageRows` (`moveId`, `base` nas flags de dano), com o dano de fato (PV + temporários perdidos).
- Golpes múltiplos (`extraHitDamage`): d8/d20 depois do acerto (tabelas do livro; Skill Link = máximo; Loaded Dice = 4 golpes), cada golpe extra rola d20 de crítico e soma os dados do Move sem MOVE. Moves de vários ataques (`FIXED_HITS`: Double Kick, Dual Chop, Triple Dive, Triple Kick/Axel com escalada, Surging Strikes todos críticos, Tachyon Cutter automático): com um alvo, o card de ataque rola os ataques seguintes (`hitSeq`, `extraCrits`); sem o primeiro acerto, tira o MOVE. Parental Bond: 1 dado a cada 4 (mín. 1). Os golpes extras entram no total antes das reduções e da efetividade (uma instância de dano).
- Recarga (`RECHARGE`: Hyper Beam…) e ação perdida (`FORFEIT_ACTION`: Protect e variações, Endure, Counter, Mirror Coat, Metal Burst, Powder): flag `lockout {kind, combat, active}`; ativa no início do próximo turno, sai no fim dele. Recarga bloqueia todos os Moves; ação perdida, os de ação no próprio turno.
- Dois turnos (`CHARGE`): o primeiro uso gasta PP, marca `charging` e termina; o segundo executa sem PP. Sol: Solar Beam/Blade na hora; chuva: Electro Shot; Power Herb (consumido) executa na hora, exceto os invulneráveis. Fly/Dig/Dive/Bounce/Phantom/Shadow Force ficam invulneráveis (No Guard atravessa). Meteor Beam/Skull Bash/Electro Shot sobem os estágios na preparação (`PREP_STAGES`; o card da execução marca `useEffectsDone`).
- Proteções (`PROTECT`): sequência de d6 (`protectChain`), flag `protection` até o início do próximo turno (Mat Block até o fim); Wide Guard (área), Quick Guard (prioridade), Crafty Shield (status) e Mat Block (dano) protegem aliados no raio; King's Shield/Obstruct só Moves danosos. `reachableTargets` tira os protegidos do ataque, testes, dano e efeitos; contato pune (Spiky Shield, Baneful Bunker, Burning Bulwark, King's Shield, Obstruct, Silk Trap). `ignoresProtect`, Unseen Fist/Piercing Drill (corpo a corpo) atravessam. Endure: 1 PV mínimo até o início do próximo turno (`enduring`, no `_applyPokemonDamage`).
- Dano fixo (`FIXED_DAMAGE`, botão de dano mesmo sem dados, `rollFixedDamage`): Dragon Rage, Sonic Boom, Night Shade/Seismic Toss (nível + Prof), Psywave (d6), Super Fang/Ruination, Final Gambit (usuário desmaia), Endeavor, Counter/Mirror Coat/Metal Burst (último dano recebido, flag `lastHit`). Só a imunidade de tipo anula.
- Nocaute (`OHKO`): d20 ≥ 15 (−1 a cada 2 níveis acima), alvo de nível maior = falha, Sturdy resiste. False Swipe/Hold Back deixam 1 PV. Prioridade (`PRIORITY`, Grassy Glide no Grassy Terrain) aparece no card e alimenta o Quick Guard. U-turn/Volt Switch (ao usar), Flip Turn (ao acertar), Parting Shot (falha no teste): aviso com botão "Recolher agora".
- Novas marcas de batalha (limpas ao recolher e no fim do combate): `charging`, `lockout`, `protection`, `protectChain`, `enduring`, `lastHit`, `recoilPaid`, `selfSwitchAsked`.

### Etapa 2: Passivas e itens segurados simples
Regras em `src/rules/extras.mjs` (testes `tests/extras.test.mjs`), Foundry em `src/helpers/extras.mjs`.
- Ao receber condição (`onConditionGained`, no fim do `applyCondition`): Steadfast (+1 Vel. atordoado), Tangled Feet (+1 Evasão confuso), Synchronize (devolve queimadura/paralisia/veneno à origem), Poison Puppeteer (confunde), Mental Herb (tira o encanto). Corrosion: `corrosionTypes` ignora Venenoso/Aço na imunidade. Moves passam a origem (`source`) em todas as condições no alvo.
- Turnos: Early Bird (sono conta 2 e rola 2d6kh), Bad Dreams (fim do turno de quem dorme, inimigo a 15 m), Healer (d20 ≥ 15 para aliados a 6 m), Healing Rain (botão de cura no início do turno, na chuva). Honey Gather no fim do combate (Honey no Treinador).
- Dano de Move (`afterMoveDamage` em `applyDamageRows`): Spicy Spray (CON do atacante a 4,5 m), Emergency Exit/Wimp Out e Eject Button (aviso com "Recolher agora"), Magician/Thief/Covet roubam o item (`stealHeld`; Sticky Hold impede, Mold Breaker ignora; Plates/Drives/Mega Pedras não saem).
- Item consumido (gancho `pmp.heldConsumed`, disparado por `consumeHeld`): Unburden (flag `unburden`: deslocamento ×2, +2×Prof na iniciativa), lembretes de Pickup e Symbiosis.
- Desmaio (`onFaintExtras`): Soul-Heart, Receiver/Power of Alchemy (flag `copiedAbility`, lida em `abilityKeys`/`abilityName`; `NO_COPY`).
- Ao usar Move: lembrete do Dancer (`DANCE_MOVES`), Throat Spray (Moves sonoros). Dazzling/Queenly Majesty (`majestyBlocks` em `preMoveChecks`). Magic Bounce: em `reachableTargets`, Moves de Status voltam para quem usou. Mycelium Might e Covert Cloak em `abilityBlocksEffect`. Armor Tail no `protectionFilter` (Moves de prioridade). Ability Shield: Neutralizing Gas e Mold Breaker não afetam (`defenderKeysFor`). Illuminate em `STAGE_GUARDS`.
- Estágios: Clear Amulet (bloqueia reduções de outros), White Herb (zera negativos), Eject Pack (aviso de troca), Mirror Herb (oponente a 15 m copia aumento).
- Iniciativa (`adjustFieldInitiative`, agora também com só os itens ligados): Quick Feet (×1,5, sem a metade da paralisia), Unburden, Quick Claw (d20 ≥ 17 vai para o topo), Lagging Tail (último). Preparo: Quick Feet (+1,5 m, sem redução), Unburden (×2), Soothe Bell (Lealdade negativa = 0), Paper Thin (1 PV máx.).
- Campo: Damp/Heat/Icy/Smooth Rock e Terrain Extender (+3 rodadas no clima/terreno criado pelo portador, `fieldExtension` em `gmSetField`); Seeds ao surgir o terreno e ao entrar nele. Ball Fetch na falha de captura (1×/combate). Utility Umbrella: só do lado de quem usa o Move (chuva/sol não mudam o dano dele).
- Sem automação (nada a automatizar no sistema): Propeller Tail e Stalwart (não há redirecionamento automático), Heavy/Light Metal e Float Stone (sem Moves por escala de tamanho), Utility Umbrella do lado de quem recebe.

### Etapa 3 — Prender, fugir e trocas forçadas
- `rules/trapping.mjs` (testado) + `helpers/trapping.mjs`. Marca no alvo `flags.pmp.traps` (limpa ao sair, desmaiar, fim do combate; vale enquanto quem prendeu está em batalha).
- **Passivas**: Arena Trap (15 m, só no chão), Shadow Tag (18 m; não prende outro Shadow Tag), Magnet Pull (18 m, só Aço); Fantasma imune. Run Away e Smoke Ball (selvagem) fogem sempre; Suction Cups impede trocas forçadas; Shed Shell deixa o Treinador trocar (não fugir).
- **Moves que prendem**: Mean Look, Block, Spider Web, Thousand Waves, Spirit Shackle, Anchor Shot, Jaw Lock (os dois), Octolock (−1 Def/DefEsp no fim do turno), Snap Trap, Thunder Cage (5 rodadas), Bind/Wrap/Clamp (agarrão + dano de metade do nível, mín. 2), Fairy Lock (12 m, até o próximo turno de quem usou), Ingrain e No Retreat (próprio). Teste de FOR no início do turno do alvo quando o Move permite escapar.
- **Troca do Treinador**: recolher um Pokémon preso avisa no diálogo (o Mestre pode confirmar mesmo assim). Trocas forçadas (Emergency Exit, Eject Button, U-turn…) não são barradas.
- **Trocas forçadas**: Roar (Amedrontado; selvagem de nível ≤ foge), Whirlwind, Dragon Tail, Circle Throw (selvagem de nível < foge; de Treinador, botão "Recolher agora"). Suction Cups e Ingrain impedem.
- **Fuga** (regra "Fugindo"): botão Fugir na ficha do Pokémon selvagem em combate (DES contra a maior DES oponente; empate foge; sucesso tira do combate) e na aba Equipe do Treinador (teste em grupo, maioria vence). API `game.pmp.flee(actor)`.
- **Baton Pass** passa estágios e Confusão para quem entra; Chilly Reception cria Neve e pede a troca; Shed Tail pede a troca (o escudo ainda é manual).
- `stealHeld` (Magician/Thief) agora passa pelo Mestre (`gmRun("stealHeld")`) quando o usuário não é dono dos dois atores.
- Fora: Teleport é manual (o Move sempre escapa); Ally Switch, afastar-se além do alcance (só aviso narrativo).

### Etapa 4 — Barreiras, armadilhas, limitadores, Substitute e dano por turno
- `rules/field-effects.mjs` (testado) + `helpers/field-effects.mjs`. Áreas são MeasuredTemplates com `flags.pmp.field = {kind: barrier|hazard|vortex, …}`; somem quando vencem (nova rodada), quando são limpas e no fim do combate.
- **Barreiras** (Reflect, Light Screen, Aurora Veil): template no usuário, 5 rodadas (Light Clay +3). Sem ampliar, protege só o usuário (½ do dano corpo a corpo/à distância); o botão "Ampliar" do chat estende aos aliados no raio (reduz ⅓). Crítico e Infiltrator ignoram. Aurora Veil só com granizo/neve (Cloud Nine/Air Lock fazem falhar). Não reinicia a duração. Brick Break, Psychic Fangs e Raging Bull desfazem; Screen Cleaner desfaz a 18 m ao entrar.
- **Armadilhas de área**: o template colocado por Spikes, Stealth Rock, Toxic Spikes e Sticky Web vira armadilha (máx. 2 por Pokémon e tipo). Ceaseless Edge (no alvo) e Stone Axe (no usuário) criam a área ao acertar. Quem entra (movendo o token) ou surge nela na troca sofre o efeito: Spikes/Stealth Rock (½ nível, mín. 2; Rocha com efetividade), Toxic Spikes (Envenenado; Venenoso absorve), Sticky Web (−1 Vel). Heavy-Duty Boots, Voador/Levitate (no chão) e Magic Guard conforme o livro.
- **Redemoinhos** (Fire Spin, Whirlpool, Sand Tomb, Infestation, Magma Storm): círculo de 1,5 m sob o alvo, 5 rodadas; dano de ½ nível no fim do turno dentro dele, ao entrar ou ao sair.
- **Limpeza**: Rapid Spin e Mortal Spin (a área em que o usuário está; soltam os agarrões e o Leech Seed), Defog (15 m: áreas, barreiras, redemoinhos e terreno), Tidy Up (15 m: áreas e Substitutes).
- **Limitadores**: Taunt (3 turnos, só Moves de dano), Encore (repete o próximo Move por 3 turnos), Disable (o último Move por 4 turnos), Torment (sem repetir em turnos seguidos), Heal Block (5 turnos sem cura). Bloqueio em `preMoveChecks`; flag `lastMove` gravada a cada uso.
- **Substitute**: custa 25% dos PV máx. e cria escudo do mesmo valor (falha se já tem ou se derrubaria). Absorve o dano de Moves (o excedente some), impede condições e reduções de estágio vindas de outros e a cura. Moves de som, Infiltrator e Moves marcados "ignora Substitute" atravessam. Baton Pass passa o escudo; Shed Tail (½ PV) deixa o escudo para quem entrar.
- **Por turno**: Leech Seed (½ nível, Grama imune; cura o usuário ou outro Pokémon ativo do Treinador; Liquid Ooze inverte; uma semente por usuário), Nightmare (nível, enquanto dormir), Curse de Fantasma (custa 2× nível, mín. 4; falha contra nível maior; nível por turno; sem os estágios do Curse normal). Magic Guard impede.
- Bind/Wrap e afins ficaram na etapa 3 (`traps`).
- Fora: posição exata do Light Screen "atrás do escudo", reposicionar barreira (ação bônus), Court Change, fortalecer Spikes, atravessar a área sem parar nela.

### Etapa 5 — Tipos variáveis e restos do campo de batalha
- `rules/variable-moves.mjs` (testado) + `helpers/variable-moves.mjs`, aplicado em `moveContext` (o card mostra "Tipo (Normal)").
- **Judgment** (Arceus Plate), **Techno Blast** (Genesect Drives), **Multi-Attack** (Memory Disc / tipo atual): os itens do compêndio são genéricos, então o tipo vem do **nome** do item segurado ("Flame Plate", "Placa de Fogo", "Burn Drive", "Fire Memory"…). Sem tipo no nome: Judgment e Multi-Attack usam o 1º tipo do Pokémon; Techno Blast fica Normal.
- **Weather Ball** (sol Fogo, chuva Água, areia Pedra, granizo/neve Gelo, ventos Normal; com clima, dados dobrados) e **Terrain Pulse** (no chão, tipo do terreno e dados dobrados).
- **Natural Gift**: tipo e dados pela tabela de berries (faixas 1–3); falha sem berry; consome a berry ao usar (flag `naturalGift` guarda a berry para a rolagem de dano).
- **Revelation Dance** (Oricorio: 1º tipo), **Tera Blast** (Tera Tipo terastalizado), **Ivy Cudgel** (Ogerpon: 2º tipo), **Raging Bull** (Tauros de Paldea: último tipo).
- **Campo**: Thunder/Hurricane sob sol intenso −5 em vez de −3; Psychic Terrain impede Moves de ação bônus de quem está no chão. Solar Beam/Blade imediatos no sol (etapa 1) e Blizzard no granizo já existiam.
- Fora: Hidden Power (d20 do Mestre), Aura Wheel (Hangry já existia), dano dobrado da Arceus Plate nos Moves do tipo.

## Camada visual dos tokens: etapas 1–5 (14/12/2026, v0.3.16)
Pedido vindo de um prompt de outro projeto (Funcionalidade.txt). Regras: só visual + menus; HP/estágios/condições/troca passam pelos métodos do sistema (`applyDamage`, `changeStage`, `applyCondition`/`removeCondition`, `releasePokemon`/`recallPokemon`); dados só visuais em `flags.pokemon-mundo-perfeito.tokenFx` (token) e `revealed` (ator). Configuração `tokenFx` (mundo, recarrega). Código em `src/canvas/`, CSS em `styles/token-fx.css`. Adaptações combinadas: recolher pelo fluxo do sistema; tamanho do token mantido; menu de condições com todas as condições do sistema; alvo marcado no lugar do ping.

### Etapa 1 — Visual base
- `canvas/fx-common.mjs` (flags, padrões, HP/nível/estágios/condições lidos do sistema, resumos das condições do livro) e `canvas/token-fx.mjs` (filhos PIXI do Token + um ticker).
- Anel ciano tracejado girando (selecionado), anel âmbar pulsando (turno no combate), onda esmeralda (token marcado como alvo).
- Sem transparência: borda circular 3,5 px (cor configurada ou da disposição). Com transparência (padrão nos Pokémon): brilho na silhueta pelo `GlowOverlayFilter` do Foundry (sem filtro, nada).
- Espelhar inverte o mesh (respeita o `texture.scaleX` do documento).
- Nome (+ "Nv. X" no Pokémon) acima do token; abaixo quando selecionado. Barra de HP (verde ≥ 35%, vermelha < 35%, azul para PV temporários), números, opções `showHpBar`, `hideHpBarOutOfCombat`, `showHpText`; respeita `displayBars`/`displayName` do token. Fita de condições (com tooltip do livro) e pílulas de estágios ≠ 0 nos Pokémon.
- Barras, nome e ícones padrão do Foundry ficam ocultos com a camada ligada (ícones só nos Pokémon).

### Etapa 2 — Menus flutuantes e radiais de Estágios/Condições
- `canvas/token-menus.mjs`: menu acima do único token controlado (dono/Mestre), tema escuro, escala pelo zoom (0,6–1,4×), segue o pan/arraste. Treinador: tag, nome (abre a ficha; sem vínculo de ator, campo para renomear o token), HP, Pokébola, configuração, remover token (confirma). Pokémon: tag pulsante, nome + nível (ficha), HP, Pokébola (arco: Recolher/Substituir, só com Treinador), espelhar, estágios, condições, card, configuração.
- HP rápido (`rules/token-fx.mjs#parseHpInput`, testado): "30" absoluto, "+5" cura, "−10" dano, sempre por `actor.applyDamage` (Substitute, Endure, berries, desmaio continuam valendo).
- `canvas/radial.mjs` (sobreposição, ESC/clique fora/centro fecham, rosca SVG) e `canvas/radial-status.mjs`: Estágios em 8 fatias → grade +1…+6 / −1…−6 / remover (leva ao valor escolhido por `changeStage`); Condições em 3 grupos (Não-Voláteis, Voláteis, Outras) → lista com ícone e resumo do livro; confirma ao substituir não-volátil e ao remover; aplica por `applyCondition` (imunidades e carência do sistema valem).

### Etapa 3 — Pokébola no canvas e animações
- `canvas/pokeball.mjs`: roda de 6 fatias com a equipe (`details.trainer` + local "team"); fatias vazias "+ Adicionar Pokémon" abrem a aba Equipe da ficha. Fatia: sprite, nome, nível, lealdade, mini barra de HP, ponto verde + chip "Recolher" quando em campo. Abas Treinador/Outros (selvagens que o usuário vê; `revealed` falso = silhueta e "???"; o Mestre vê o nome). Páginas quando há mais de 6. Engrenagem: cores superior/inferior + 6 presets (flag `pokeball` no Treinador). Centro: Pokébola com botão ciano pulsante (fecha), ESC e clique fora também.
- Escolher um Pokémon: modo posicionamento (fantasma no grid, clique confirma, botão direito/ESC cancela) → `releasePokemon(actor, {at})` (novo parâmetro de posição; tudo do sistema continua: troca, iniciativa, entrada, armadilhas) → `revealed = true` → animação Summon. Selvagem: o Mestre cria o token (`gmRun("pokeballPlace")`, sem duplicar na cena).
- Substituir (menu do Pokémon): Recall no antigo, 350 ms, `releasePokemon(novo, {at: posição do antigo, replace: antigo})` (novo parâmetro de troca direta, sem a pergunta) e Summon.
- Recolher: `recallPokemon` do sistema (avisos e confirmação continuam) e a animação Recall no lugar.
- `canvas/summon-fx.mjs`: Summon (onda vermelha, pilar de luz, flash, sprite subindo) e Recall (vórtice vermelho colapsando a sprite) em PIXI no `canvas.interface`; sincronizados pelo socket do sistema com a ação "fx" (só visual).
- Tamanho do token: o do protótipo do Pokémon (não força 2×).

### Etapa 4 — Card de combate TCG e modal de configuração visual
- `canvas/combat-card.mjs`: card arrastável por Pokémon (botão do menu abre/fecha; X ou clique fora fecha). Cores e brilho pelos tipos; borda foil e reflexo animados; ajustes (Foil, Intensidade, Opacidade) no `localStorage` (`pmp.tcgCard`). Sprite flutuante, tipos, barra de PV, 6 atributos, fita de condições/estágios, abas Moves (detalhes + PP −/+ gravado no Move), Combate (fraquezas/resistências/imunidades de `system.defense`, modificadores e TR) e Estágios (8 estágios + condições com o resumo do livro); rodapé com Passivas e Talentos. Atualiza ao mudar ator/itens/efeitos.
- `canvas/token-config.mjs`: janela arrastável com prévia ao vivo num mini-grid (imagem, borda/PNG, aura aproximada em CSS). Nome, imagem (+ FilePicker), escala 0,25–5× (no `texture.scaleX/Y` do token, mantendo o sinal), cor do indicador, ajustar ao grid. PV: atual por `applyDamage`, temporário no campo do sistema, máximo só leitura (calculado pela ficha). 5 chaves de visibilidade. Seções de aura e de vínculo (catálogo da etapa 5). Salvar grava os campos do token + `flags.tokenFx`.

### Etapa 5 — Auras animadas e vínculo com o Treinador
- `rules/aura-catalog.mjs` (testado): 10 categorias × 10 presets = 100 auras, 10 motores (`ki-aura`, `chakra-flow`, `spiritual-pressure`, `living-shadow`, `elemental-fire`, `elemental-ice`, `elemental-lightning`, `elemental-wind`, `arcane-runes`, `divine-light`), limites dos controles; 20 estilos de vínculo; distância no grid.
- `canvas/auras.mjs`: aura procedural em PIXI no grupo primário, ordenada logo abaixo do mesh do token (mesma elevação/camada, `sort − 1`); sem grupo primário, dentro do token. Escala, intensidade, velocidade, opacidade, partículas (0–120), cores primária e secundária. Some com o token oculto para jogadores.
- Vínculo: linha animada do Pokémon ao token do Treinador (`trainerActor`) no `canvas.interface`, com etiqueta girada mostrando a distância (unidade da cena). Opções: ligar, estilo, intensidade, espessura, cor.
- Não testado no Foundry: a ordenação no grupo primário depende de `elevation/sortLayer/sort` do mesh no v13 — se a aura aparecer na frente ou atrás do mapa, ajustar `placeAura`.

### Refinamento pelo vídeo do protótipo (15/12/2026, v0.3.17)
- Menus refeitos para ficar iguais ao vídeo e caber em qualquer tela (tamanhos por `min()/clamp()` em vw/vh; o círculo usa o menor lado da janela). Conferido com capturas num navegador sem Foundry (stubs) em 320×568, 390×844, 844×390 e 1366×768.
- Pokébola em tela cheia: cabeçalho (logo girando, "POKÉBOLA DE …", abas Treinador/Outros, engrenagem com cores), 6 fatias (verde = em campo com "Recolher", vermelha ao passar = disponível, índigo = vaga vazia), Pokébola grande no centro, "ESC ou centro para sair".
- Posicionar: aviso no topo, fantasma vermelho tracejado com o sprite e etiqueta "NOME (NV. X) / Clique para Conjurar (ESC Cancelar)"; começa no centro da tela (toque no celular).
- Summon: anel vermelho expandindo + sprite branca ganhando cor. Recall: silhueta branca num círculo vermelho que cresce e encolhe. Avisos "invocado com sucesso" / "recolhido de volta" (`fxToast`).
- Estágios: cartão com título, 8 fatias com emoji (sentido horário a partir de Evasão), centro "ATIVO / NOME / STAGES", nível 2 com "← Voltar", positivos/negativos e "Remover modificador"; entrada com giro 3D.
- Condições: círculo em duas metades (esquerda Não-voláteis, direita Voláteis) com as ativas em pílulas; "Outras" num botão abaixo; lista com ícone colorido, descrição e ponto verde na ativa.
- Menus do token em barra (Treinador: tag, nome, HP, Pokébola, engrenagem, lixeira; Pokémon: tag pulsando, nome/nível, HP, Pokébola com 2 botões acima, espelhar, estágios, condições, card, engrenagem). `fitMenu` encolhe/realoca para não sair da tela.
- Acima do token: etiqueta "Nome Nv.X" e caixa de status (ícones pintados na cor da condição + pílulas ATA +3 / DEF −6) com brilho vermelho; tamanho constante na tela; some enquanto o menu está aberto.
- Vínculo: de borda a borda, raio com brilho e núcleo branco, etiqueta "● 25,3 ft" perto do Treinador (régua da cena).
- Modal de configuração no layout do vídeo (coluna única, cartões, sanfonas Visibilidade/Vínculo, escolha de aura por categoria, controle de PV, "Salvar & Concluir").

### Correção: invocar pela Pokébola (15/12/2026, v0.3.18)
- Ao tocar/clicar no mapa nada acontecia: o clique era ouvido em `canvas.stage` (PIXI) e podia ser consumido pelo Foundry antes. Agora é ouvido direto no elemento do mapa (`#board`), na fase de captura da janela, com `canvas.canvasCoordinatesFromClient`; o fantasma é montado sem poder travar a escolha (`safe`).
- A animação de Summon/Recall é isolada (erro nela não interrompe a invocação); falha na invocação mostra aviso de erro.
- Testado na página de stubs: escolher Pokémon → toque no mapa → `releasePokemon` com a casa certa → aviso "invocado com sucesso".

### Arremessar Pokébola pelo menu + todos os tipos de Pokébola (15/12/2026, v0.3.19)
- Centro da roda da Pokébola: agora arremessa (não fecha mais). Fecha o menu → barra "toque no Pokémon selvagem" (retícula ciano no alvo; fora de um Pokémon o mapa segue normal; Cancelar/ESC) → captura automática.
- Engrenagem: em vez das cores, o seletor com as 20 Pokébolas do jogo (`BALLS` em rules/capture.mjs, visual próprio de cada uma); só as do inventário ficam habilitadas, com a quantidade; a escolhida fica na flag `ballType` do Treinador. Pokébolas do inventário fora do catálogo também aparecem.
- helpers/capture.mjs: `performCapture` (usado também pelo botão da ficha, `wizards.throwPokeball`): tira a Pokébola do inventário, calcula o bônus pela situação (`captureContext` + `ballModifier`), vantagem por status, bônus de classe/Razz/Mestre do Tipo, rola contra a CD, anima, posta no chat. Sucesso → GM handler `captureFinalize`: token sem vínculo vira ator novo do Treinador (keepId), equipe ou PC (6+), dono = donos do Treinador, sai do combate e do mapa. Depois: Heal Ball/Especialista curam, Premier +2 CAR, Luxury Lealdade ≥ +1, Comandante, Ataques Disciplinados, Alola. Falha: Ball Fetch / recuperação do Colecionador.
- Contexto dos efeitos: Net (Inseto/Água), Dive (terreno oceano/rio, elevação < 0 ou pescado), Dusk (escuridão ≥ 0,5 ou caverna), Quick (rodada 1), Timer (+2/rodada), Nest (nível ≤ 5), Heavy (tamanho), Level (Pokémon ativo do Treinador na cena), Love (ativo da mesma espécie e gênero oposto), Repeat (Treinador já tem a espécie), Lure (flag `fishedBy`, gravada pela pesca), Moon (evolução da espécie com Moon Stone), Beast (lista de Ultra Beasts), Master (sucesso automático).
- Animação "throw" (summon-fx.mjs): voo em arco, abre e puxa o Pokémon, cai, balança 0–3 vezes (`captureShakes`) e prende (estrelas) ou estoura.
- Configuração nova `autoBallEffects` (desligada: só o "+N" fixo do texto do item). Testes em tests/capture.test.mjs.

### Invocar pela Pokébola, 2ª tentativa (15/12/2026, v0.3.20)
- Usuário relatou na v0.3.19 que ainda não invoca ao tocar no mapa. Não reproduz fora do Foundry. Mudanças: "no mapa" agora = o ponto está sobre o #board (`document.elementsFromPoint`) e não sobre botão/janela/barra, sem depender do `ev.target` (camadas transparentes por cima do mapa); mesma regra no arremesso. Sem Mestre conectado, releasePokemon avisa e para. Registros `PMP | Pokébola: …` no console (toque, posição, liberando, resultado) para diagnosticar no Foundry real.

### Invocar pela Pokébola, 3ª tentativa (15/12/2026, v0.3.21)
- Usuário relatou na v0.3.20: invoca só tocando em cima do token do Treinador (onde há etiquetas nossas); em outro ponto do mapa não. Provável: camada transparente de tela cheia do Foundry/módulo com classe da lista de UI (`.app`/`.application`…) recusava o toque pelo `ev.target.closest(UI)`.
- Agora `mapHit` (pokeball.mjs, usada na invocação e no arremesso): percorre `elementsFromPoint` de cima para baixo, ignora elementos que cobrem ≥ 90% da tela e só recusa se um elemento de UI menor que a tela vier antes do mapa; loga `PMP | Pokébola: toque fora do mapa` com o elemento e a pilha.

### Invocar pela Pokébola, 4ª tentativa (15/12/2026, v0.3.22)
- v0.3.21 ainda falhava. Usuário testa no **celular/tablet**: tocar longe do Treinador não faz nada; perto dele (sobre as nossas etiquetas DOM) funciona; o fantasma não se move (normal no toque).
- Diagnóstico: no toque, o Foundry ou um módulo de toque (ex.: Touch VTT) ouve os eventos do canvas na janela em captura e os consome antes de nós; só toques fora do canvas (nossas etiquetas) chegavam.
- Correção (pokeball.mjs): interceptador global `installPicker` registrado uma vez no carregamento do módulo; ouve pointerdown/touchstart/mousedown e pointerup/touchend/mouseup (+ move e contextmenu), normaliza toque/mouse (`norm`) e repassa ao seletor ativo (`setPicker`); o primeiro evento usado engole os demais do mesmo toque por 450 ms. Usado na invocação e no arremesso. Simulado com bloqueador antes/depois e com todo o início do toque bloqueado: invoca no ponto tocado.

### Ajustes pedidos após o teste no celular (15/12/2026, v0.3.23)
- Silhueta do selvagem: `applySilhouette` (token-fx.mjs) usava o GlowOverlayFilter com `knockout` padrão (true), que apaga a imagem; agora `knockout: false`.
- Menus (radial.mjs): fecham com toque em qualquer área que não seja controle (`KEEP_OPEN`); cabeçalho comum `menuHead` (logo, título, abas, engrenagem) + painel de escala (`scalePanelHTML`/`bindHead`), configuração do cliente `menuScale` (0,6–1,6) em `--pmp-menu-scale`; círculo maior (até 700 px) e sempre dentro da tela; no celular as abas vão para uma segunda linha.
- Pokébola: abas "Treinador" e "Pokébolas" (a aba "Outros" saiu; selvagens agora só arrastando da barra de Atores); a escolha da Pokébola virou a aba (grade `.pmp-ball-grid`); engrenagem = escala.
- Estágios e Condições reescritos no estilo da Pokébola (radial-status.mjs): Estágios com − / + em cada fatia, "Zerar todos" e o nível 2 de valor exato; Condições com abas Não-voláteis/Voláteis/Outras (contadores), uma fatia por condição com imagem própria (assets/icons/conditions/*.svg, `CONFIG.PMP.conditions[k].art`), toque aplica/remove, retrato no centro, páginas de 9.
- Card de combate: escala no painel de ajustes (configuração `cardScale`), ajuste automático à tela (85% e menor se não couber), `zoom` CSS; o painel de ajustes ficava sempre aberto (CSS sobrepunha `hidden`), corrigido.
- Inventário: loja (helpers/item-shop.mjs, `openItemShop`) no "+" do inventário: todos os itens do compêndio com imagem, filtro por categoria e busca, quantidade, "Descontar do dinheiro" (padrão marcado; bloqueia sem dinheiro), soma à pilha existente; "Criar em branco" mantém o fluxo antigo.
- Imagens dos itens: 387 sprites oficiais PokeAPI em assets/items/*.png (mapa id → sprite em tools/item-sprites.json) + 27 ícones próprios gear-*.svg (equipamentos, roupas, pacotes e 6 sem sprite); build-packs.mjs `itemArt`. Itens já existentes nas fichas mantêm a imagem antiga.

### Imagens dos itens já nas fichas (15/12/2026, v0.3.24)
- Migração `migrateItemArt` (helpers/item-shop.mjs), em `migrateWorld` para schema < 0.3.24 (roda uma vez, Mestre ativo): itens `gear` de Atores, tokens sem vínculo e da aba Itens com imagem vazia ou ícone do core (`icons/…`) recebem a imagem do compêndio (por identificador, senão pelo nome). Imagens personalizadas não são tocadas. Aviso com a contagem. Teste em tests/item-art.test.mjs.

### Gestos do menu e card de combate (15/12/2026, v0.3.25)
- Menu do token (token-menus.mjs): abre só em toque/clique simples (< 450 ms e < 10 px); segurar ou arrastar não abre e fecha o aberto; o HUD do Foundry (`renderTokenHUD`) fecha o menu; seleção sem gesto (teclado/lista) abre como antes. Ouvintes de ponteiro/toque registrados no carregamento.
- Card: escala aplicada só ao soltar o controle; arrastar com dedo ou mouse pelo cabeçalho, arte, tipos, PV e atributos (`setPointerCapture`, `touch-action: none`).
- Moves no card: toque = janela central com a descrição (fecha ao tocar fora; botão "Atacar"); toque duplo = `pickMapToken` (pokeball.mjs, seletor genérico de token, também usado no arremesso) → alvo marcado → `item.use()` (PP e verificações) → `rollMoveAttack`/`rollMoveSaves` sem diálogo → `rollMoveDamage` só nos atingidos (aplicação conforme "autoApplyDamage").

### Escala do círculo, menu do token, Megas pendentes, 18 artes e detalhes narrativos (16/12/2026, v0.3.26)
- **Escala**: engrenagem dos menus com dois controles (radial.mjs `SCALES`): "Menus" (`menuScale`, cabeçalho/abas/rodapé/grade) e "Círculo" (`ringScale`, 50–160%, configuração do cliente nova). `--ring` = min(100vw, 100dvh − 96px, min(92vw, 68vh, 690px) × `--pmp-ring-scale`); Estágios/Condições (`.pmp-rcard`) também usam. Antes o círculo batia no teto da tela no celular e nos Estágios/Condições era fixo.
- **Menu do token** (token-menus.mjs): toque fora do mapa fecha (barra lateral, chat, combate, janelas, painéis de módulos de celular); `overBoard` agora percorre `elementsFromPoint` e qualquer elemento menor que a tela por cima do mapa é interface; `OWN_UI` (menus do sistema) não fecha; ganchos `changeSidebarTab`/`collapseSidebar`/`activateSidebarTab` fecham. Simulado no harness (toque na barra, no painel de um módulo e troca de aba).
- **Megas com Passiva "[ainda a ser lançada]"** (Heatran, Darkrai, Zeraora, Magearna, Tatsugiri, Zygarde): ao Mega Evoluir, diálogo `pickPendingMegaAbility` (battle-forms.mjs) com "Manter a Passiva atual", "Sugestões dos jogos" (`PENDING_MEGA_ABILITY` em rules/forms.mjs: Filter/Flash Fire/Flame Body/Water Compaction; Dark Aura/Bad Dreams; Volt Absorb; Soul-Heart; Drizzle/Commander; Aura Break/Power Construct — fontes dos jogos divergem) e todas as 321 Passivas; vira item `megaAbility` (automação vale). Última escolha em `flags.megaAbilityPick.<pedra>`. Compêndio: nota no texto da Mega. Decisão do usuário: escolher na hora até o autor lançar.
- **18 artes** que o livro não tem: arte oficial da PokeAPI (official-artwork), recortada e centrada em 320×320 webp (`assets/pokemon/<id>.webp`). Migração 0.3.26 `migrateNewSpeciesArt` (pmp.mjs) troca a imagem padrão dos Pokémon já criados dessas espécies. Conferido: a arte do Iron Boulder está certa (não é a do Iron Crown).
- **Treinador** (helpers/trainer-narrative.mjs, regras em rules/narrative.mjs, entram em `HANDLERS` de trainer-options): Místico (concentração 1 min, Fantasma a 15 m) e Domador de Dragões (Dragão a 60 m) dizem só se há presença (sussurro ao jogador e Mestre); Psíquico liga a telepatia a um Pokémon (flag `telepathy`, troca livre após descanso longo); Acrobata (Acrobacia CD 15) e Dedos Rápidos (Prestidigitação) como ação bônus; Mente Afiada (norte, horas até nascer/pôr do sol pelo relógio do mundo, sol às 6 h e 18 h); cartões de Sorrateiro, Esquivo, Musculoso, Atenção Aguçada; aviso de Atenção Aguçada no `combatStart`; Ligação Forte ganhou o botão "Assobio" (lista e marca no mapa os Pokémon do Treinador a até 200 m). Troca Rápida, Melhores Amigos e Espírito já eram automáticos.
- **Moves**: Teleport (`pickMapPoint` novo em pokeball.mjs, alcance 9 m + 1,5 m × mod. SAB, move sem ativar áreas no caminho, botão "Fugir agora" para selvagem); Ally Switch (`pickMapToken` a 15 m, troca as posições; GM handler `swapTokens`); Court Change (toma barreiras inimigas a 18 m e botões para reposicionar cada área no mapa); Hidden Power (d20 da tabela do livro, 19–20 rolam de novo, `beforeVariableMove`, flag `hiddenPower`); Arceus Plate (Moves do tipo da Placa: +1 Ponto de Amplificação = rolar 2× e ficar com o maior; `plateTypeOf`). Shed Tail já passava o escudo (nota antiga desatualizada).
- **Barreiras e áreas**: botão "Reposicionar (ação bônus)" (escudo vai para o usuário ou para quem o substituiu); Light Screen ampliado protege o aliado "atrás" do escudo (segmento atacante→alvo cruza o círculo, `segmentCrossesCircle`); botão "Fortalecer (ação)" em Spikes (+3 m, +½ do dano até 2×, `spikesDamage`) e Toxic Spikes (+3 m, Gravemente Envenenado), `field.power`; atravessar uma área sem parar nela conta como entrar. `fieldUpdate` (GM) aceita x/y/distance de templates do sistema.

### Fichas repaginadas no padrão dos menus do token (16/12/2026, v0.3.27)
- **styles/pmp.css reescrito na parte das fichas** (`.pmp.sheet …`): fundo escuro #070b16, painéis #0f1420 com borda #1f2937, títulos mono em caixa alta com traço vermelho (Treinador) ou índigo (Pokémon), abas em pílula (ativa vermelha/índigo), chips de tipo escuros com borda da cor, barras de PV verdes que ficam vermelhas abaixo de 35% (`.low`). Colunas por *container query* (`pmpsheet`: ≤760 px duas colunas, ≤560 px uma). Chat, diálogos de escolha e loja ficaram como estavam (regras sem `.pmp.sheet` mantidas).
- Cabeçalhos: etiqueta "Treinador"/"Pokémon" e barra de PV (`.pmp-header-hp`) nova.
- **Bug da aba Equipe**: `.pmp-team-slot` (estilo de vaga vazia, 110 px e fonte 2,5em) valia também nas cheias → texto gigante. Agora as vagas são cartões (etiqueta Em campo/Na Pokébola/Desmaiado, sprite, nível, tipos, barra de PV, botões); vagas vazias `.empty`. i18n `PMP.Team.fainted/onField/inBall/emptySlot`.
- **Card do token**: Passivas e Talentos viram chips; um toque abre `openItemInfo` (janela igual à do Move). Antes ficavam num `<details>` que não abria no toque.
- Prévia sem Foundry: renderizador Handlebars com dados de exemplo + Playwright (scratchpad, não versionado). Não testado no Foundry real.

### Auditoria das automações de batalha (16/12/2026, v0.3.28, não commitado)
Pedido: revisar tudo que influencia o combate. Decisões do usuário: Treinador **segue o livro** (sem turno próprio; age numa "janela" no turno de um Pokémon dele) e ações compartilhadas **controladas com aviso** (o Mestre decide).
- **Turnos** (helpers/combat.mjs): uma fila única (`enqueue`) para toda troca de turno; os `updateCombat` de ability-battle e switching foram removidos. A nova rodada roda na ordem: campo, ações, trocas, Moves contínuos, iniciativa. Se a ordem mudou, o turno volta ao primeiro da fila nova sem repetir efeitos (`pmpSkipTurnEffects`). Antes, os efeitos de início de turno caíam no combatente errado. O fim de turno segue o livro: cura → dano → contadores → status não voláteis (só os que existiam no fim do turno).
- **Iniciativa**: `PMPCombat` (documents/combat.mjs) desempata por DES e depois por um d20 sorteado (flag `tiebreak`); Trick Room inverte a ordem. Os estágios de Velocidade mudam a iniciativa na rodada seguinte (`rollSpe` + `speedStageInitiative`). Fórmula sem decimais.
- **Janela do Treinador** (helpers/trainer-window.mjs, configuração `autoTrainerWindow`): o Treinador sai da ordem quando um Pokémon dele entra. Cartão sussurrado com botão "Abrir janela"; sem escolha, a janela é o último turno dos Pokémon dele na rodada. Na janela: teste de morte com 0 PV, sangramento, anel de turno no token.
- **Ações compartilhadas** (helpers/actions.mjs, rules/actions.mjs, configuração `autoSharedActions`): bolinhas P/B/R por Pokémon no rastreador de combate (o dono pode clicar). Gastas por Moves (pelo texto de ativação; escolhe entre padrão e bônus quando dá), itens, captura, recolher/liberar e as reações de Classe (Sabotagem, Evasão Sinistra, Aumente Suas Defesas). Padrão e bônus voltam a cada rodada; a reação volta no turno do Pokémon. Quem entra no meio da rodada só age na próxima; a substituição mantém as ações gastas. Atordoado perde as ações. Uso a mais só avisa.
- **Condições** (rules/condition-effects.mjs, helpers/condition-effects.mjs): vantagem e desvantagem por alvo no ataque (uma rolagem por modo). Caído, cego, impedido (também dentro de congelado, dormindo e atordoado), invisível, amedrontado, agarrado e petrificado. Para humanos: falha automática em FOR/DES e crítico automático a até 1,5 m. Testes e perícias usam `sources` em d20Roll (o diálogo continua aparecendo). Exaustão em níveis de 0 a 6 (toque no radial; nível 4 corta o PV máximo pela metade, nível 6 mata humano). Deslocamento pelas condições. Sangrando: CON CD 15 no início do turno. Sleep Talk e Snore podem ser usados dormindo. Fascinado, petrificado e incapacitado bloqueiam Moves.
- **Posição** (rules/position.mjs): condições novas no radial: Esquivando, Submerso, Meia-cobertura, Cobertura de ¾, Cobertura total (artes em assets/icons/conditions). Cobertura dá +2/+5 na CA e nos testes de DES; com cobertura total, só Moves de área atingem. Esquivando acaba no início do próximo turno. Ataque à distância com inimigo a até 1,5 m tem desvantagem. Voo (elevação > 3 m com deslocamento de voo) dá desvantagem além da metade do alcance, e Moves de Terra não afetam o alvo voando. Submerso: desvantagem sem natação, à distância contra ele há desvantagem (e ele tem vantagem no teste), Fogo pela metade.
- **Moves contínuos** (rules/continuous-moves.mjs, helpers/continuous-moves.mjs, configuração `autoMoveSpecial`; flags `cont` no ator, limpas na troca e no fim, e no combate):
  - Campo inteiro: Trick Room, Gravity, Magic Room e Wonder Room. Usar de novo desfaz; Wonder Room só avisa.
  - Por lado: Safeguard, Mist, Lucky Chant e Tailwind (iniciativa ×2 a partir da rodada seguinte).
  - Cura no fim do turno: Aqua Ring, Ingrain e Wish.
  - Contagens: Perish Song (desmaio, ou −5×nível) e Yawn (dorme no início da rodada r+2).
  - Ataques adiados: Future Sight e Doom Desire (rolados automaticamente no início do turno do alvo).
  - Multiplicadores de dados (`diceMult` em buildDamage): Stockpile com Spit Up/Swallow, Fury Cutter, Echoed Voice, Charge e Defense Curl.
  - Crítico e acerto: Laser Focus e Lock-On/Mind Reader.
  - No chão ou no ar: Magnet Rise, Telekinesis, Smack Down e Roost (Roost também tira o tipo Voador).
  - Outros: Embargo (sem itens), Throat Chop (sem Moves de som), Rage (+1 Atq ao ser atingido) e frenesi (Outrage/Thrash/Petal Dance: confuso no fim).
- **Itens-X** (rules/x-items.mjs, helpers/x-items.mjs): X Attack/Defense/Sp. Atk/Sp. Def/Speed/Accuracy dão +2, Dire Hit dá +1 de crítico, Guard Spec bloqueia reduções por 5 rodadas. Itens iguais não acumulam; avisa se o Treinador não estiver corpo a corpo.
- **Passivas**: Aroma Veil (limitadores e encantamento a até 4,5 m); Heavy/Light Metal e os Moves de tamanho (rules/size-moves.mjs: Heavy Slam, Heat Crash, Low Kick, Grass Knot; dados negativos têm mínimo de 1); Mega Sol (os Moves dele agem como sob sol); Embody Aspect (Ogerpon terastalizado, +1 conforme a máscara). Correção: Flower/Pastel/Sweet Veil dos aliados agora valem também para quem não tem Passiva.
- Ficam manuais: Teraform Zero, Transformer, Propeller Tail/Stalwart (não existe redirecionamento automático), Helping Hand, Destiny Bond, Grudge, Bide, Rollout (a sequência), Quash, After You, Instruct, Minimize (tamanho), surpresa, sufocamento, humano confuso, ações Esquivar/Ajudar (o Esquivando é marcado à mão no radial), e as Passivas "quinto Move" (Air Slash, Hydro Pump…: provável erro de extração).
- Validação: `npm run check` ok, `npm test` 211 ok. **Nada disso foi testado no Foundry real.** Pontos de risco: a fila de turnos com cliques rápidos, a reordenação da Trick Room nos outros clientes (toca os combatentes com `sortRound`), e a ordem dos imports circulares (battlefield ↔ continuous-moves ↔ abilities).

## Plano para concluir TODA a automação de combate (16/12/2026, depois da v0.3.28)
Pedido do usuário: **toda regra de combate do livro automatizada**. Esta lista saiu da leitura completa do Livro de Regras: Batalhando (p. 48–54), Dano e Cura (p. 55–59), Moves (p. 59–60), Ambiente (p. 62–63), Clima e Chefes (p. 68–69), Condições, Status e Mudanças de Status (p. 70–73), mais o que falta dos Moves e Passivas.
- Quando a regra depende de julgamento do Mestre (ação improvisada, "o Mestre determina"), a automação é **assistida**: botão, diálogo ou teste resistido já montado, e o Mestre confirma. Nada fica sem ferramenta.
- Um bloco por versão: implementar, `npm run check` + `npm test`, marcar aqui ✅, e **perguntar antes de commit/Release**. Tudo desligável nas Configurações.
- Regras puras em `src/rules/` com teste, Foundry em `src/helpers/`.
- Legenda: ✅ já automatizado · ⬜ falta · 🔎 existe, mas conferir contra o livro.

### Etapa 0 — Teste da v0.3.28 no Foundry real (usuário)
Cliques rápidos no rastreador; Trick Room visto por um jogador; janela do Treinador; bolinhas P/B/R; Future Sight; Itens-X; cobertura/Esquivando no radial. Corrigir o que aparecer antes de seguir.

### Etapa 1 — Correções da v0.3.28 (v0.3.29) ✅ (16/12/2026, não testada no Foundry)
- ✅ **Baton Pass**: `batonPassStore`/`batonPassApply` (helpers/trapping.mjs) passam:
  - `cont` (aquaRing, ingrain, magnetRise, perish, embargo, lockOn: `BATON_CONT`/`batonPassCont` em rules/trapping.mjs);
  - Curse, Leech Seed, Heal Block;
  - as prisões no usuário;
  - as prisões que ele impôs, reatribuídas a quem entra.
  - Risco: corrida com a liberação das prisões no recolher, quando o jogador não é o Mestre.
- ✅ **Tailwind**: deslocamento ×2 (`contSpeedMult` em data/actor/pokemon.mjs). Simplificado: vale para o lado todo, não só para quem começa o turno a 15 m.
- ✅ **Ingrain**: deslocamento 0 e desvantagem em DES (`ingrainDexDis` em saveConditions).
- ✅ **Telekinesis**: aplica Impedido, que sai quando o efeito acaba (só se foi ele que pôs).
- ✅ **Perish Song**: Soundproof fica de fora.
- ✅ **Smack Down**: elevação do token vai a 0.
- ✅ **Future Sight / Doom Desire**: `ctx.delayed`. O card do uso esconde o ataque (Future Sight) e o dano (os dois), com aviso.

### Etapa 2 — Menus flutuantes e radiais de Estágios/Condições
- `canvas/token-menus.mjs`: menu acima do único token controlado (dono/Mestre), tema escuro, escala pelo zoom (0,6–1,4×), segue o pan/arraste. Treinador: tag, nome (abre a ficha; sem vínculo de ator, campo para renomear o token), HP, Pokébola, configuração, remover token (confirma). Pokémon: tag pulsante, nome + nível (ficha), HP, Pokébola (arco: Recolher/Substituir, só com Treinador), espelhar, estágios, condições, card, configuração.
- HP rápido (`rules/token-fx.mjs#parseHpInput`, testado): "30" absoluto, "+5" cura, "−10" dano, sempre por `actor.applyDamage` (Substitute, Endure, berries, desmaio continuam valendo).
- `canvas/radial.mjs` (sobreposição, ESC/clique fora/centro fecham, rosca SVG) e `canvas/radial-status.mjs`: Estágios em 8 fatias → grade +1…+6 / −1…−6 / remover (leva ao valor escolhido por `changeStage`); Condições em 3 grupos (Não-Voláteis, Voláteis, Outras) → lista com ícone e resumo do livro; confirma ao substituir não-volátil e ao remover; aplica por `applyCondition` (imunidades e carência do sistema valem).

### Etapa 3 — Pokébola no canvas e animações
- `canvas/pokeball.mjs`: roda de 6 fatias com a equipe (`details.trainer` + local "team"); fatias vazias "+ Adicionar Pokémon" abrem a aba Equipe da ficha. Fatia: sprite, nome, nível, lealdade, mini barra de HP, ponto verde + chip "Recolher" quando em campo. Abas Treinador/Outros (selvagens que o usuário vê; `revealed` falso = silhueta e "???"; o Mestre vê o nome). Páginas quando há mais de 6. Engrenagem: cores superior/inferior + 6 presets (flag `pokeball` no Treinador). Centro: Pokébola com botão ciano pulsante (fecha), ESC e clique fora também.
- Escolher um Pokémon: modo posicionamento (fantasma no grid, clique confirma, botão direito/ESC cancela) → `releasePokemon(actor, {at})` (novo parâmetro de posição; tudo do sistema continua: troca, iniciativa, entrada, armadilhas) → `revealed = true` → animação Summon. Selvagem: o Mestre cria o token (`gmRun("pokeballPlace")`, sem duplicar na cena).
- Substituir (menu do Pokémon): Recall no antigo, 350 ms, `releasePokemon(novo, {at: posição do antigo, replace: antigo})` (novo parâmetro de troca direta, sem a pergunta) e Summon.
- Recolher: `recallPokemon` do sistema (avisos e confirmação continuam) e a animação Recall no lugar.
- `canvas/summon-fx.mjs`: Summon (onda vermelha, pilar de luz, flash, sprite subindo) e Recall (vórtice vermelho colapsando a sprite) em PIXI no `canvas.interface`; sincronizados pelo socket do sistema com a ação "fx" (só visual).
- Tamanho do token: o do protótipo do Pokémon (não força 2×).

### Etapa 4 — Card de combate TCG e modal de configuração visual
- `canvas/combat-card.mjs`: card arrastável por Pokémon (botão do menu abre/fecha; X ou clique fora fecha). Cores e brilho pelos tipos; borda foil e reflexo animados; ajustes (Foil, Intensidade, Opacidade) no `localStorage` (`pmp.tcgCard`). Sprite flutuante, tipos, barra de PV, 6 atributos, fita de condições/estágios, abas Moves (detalhes + PP −/+ gravado no Move), Combate (fraquezas/resistências/imunidades de `system.defense`, modificadores e TR) e Estágios (8 estágios + condições com o resumo do livro); rodapé com Passivas e Talentos. Atualiza ao mudar ator/itens/efeitos.
- `canvas/token-config.mjs`: janela arrastável com prévia ao vivo num mini-grid (imagem, borda/PNG, aura aproximada em CSS). Nome, imagem (+ FilePicker), escala 0,25–5× (no `texture.scaleX/Y` do token, mantendo o sinal), cor do indicador, ajustar ao grid. PV: atual por `applyDamage`, temporário no campo do sistema, máximo só leitura (calculado pela ficha). 5 chaves de visibilidade. Seções de aura e de vínculo (catálogo da etapa 5). Salvar grava os campos do token + `flags.tokenFx`.

### Etapa 5 — Auras animadas e vínculo com o Treinador
- `rules/aura-catalog.mjs` (testado): 10 categorias × 10 presets = 100 auras, 10 motores (`ki-aura`, `chakra-flow`, `spiritual-pressure`, `living-shadow`, `elemental-fire`, `elemental-ice`, `elemental-lightning`, `elemental-wind`, `arcane-runes`, `divine-light`), limites dos controles; 20 estilos de vínculo; distância no grid.
- `canvas/auras.mjs`: aura procedural em PIXI no grupo primário, ordenada logo abaixo do mesh do token (mesma elevação/camada, `sort − 1`); sem grupo primário, dentro do token. Escala, intensidade, velocidade, opacidade, partículas (0–120), cores primária e secundária. Some com o token oculto para jogadores.
- Vínculo: linha animada do Pokémon ao token do Treinador (`trainerActor`) no `canvas.interface`, com etiqueta girada mostrando a distância (unidade da cena). Opções: ligar, estilo, intensidade, espessura, cor.
- Não testado no Foundry: a ordenação no grupo primário depende de `elevation/sortLayer/sort` do mesh no v13 — se a aura aparecer na frente ou atrás do mapa, ajustar `placeAura`.

### Refinamento pelo vídeo do protótipo (15/12/2026, v0.3.17)
- Menus refeitos para ficar iguais ao vídeo e caber em qualquer tela (tamanhos por `min()/clamp()` em vw/vh; o círculo usa o menor lado da janela). Conferido com capturas num navegador sem Foundry (stubs) em 320×568, 390×844, 844×390 e 1366×768.
- Pokébola em tela cheia: cabeçalho (logo girando, "POKÉBOLA DE …", abas Treinador/Outros, engrenagem com cores), 6 fatias (verde = em campo com "Recolher", vermelha ao passar = disponível, índigo = vaga vazia), Pokébola grande no centro, "ESC ou centro para sair".
- Posicionar: aviso no topo, fantasma vermelho tracejado com o sprite e etiqueta "NOME (NV. X) / Clique para Conjurar (ESC Cancelar)"; começa no centro da tela (toque no celular).
- Summon: anel vermelho expandindo + sprite branca ganhando cor. Recall: silhueta branca num círculo vermelho que cresce e encolhe. Avisos "invocado com sucesso" / "recolhido de volta" (`fxToast`).
- Estágios: cartão com título, 8 fatias com emoji (sentido horário a partir de Evasão), centro "ATIVO / NOME / STAGES", nível 2 com "← Voltar", positivos/negativos e "Remover modificador"; entrada com giro 3D.
- Condições: círculo em duas metades (esquerda Não-voláteis, direita Voláteis) com as ativas em pílulas; "Outras" num botão abaixo; lista com ícone colorido, descrição e ponto verde na ativa.
- Menus do token em barra (Treinador: tag, nome, HP, Pokébola, engrenagem, lixeira; Pokémon: tag pulsando, nome/nível, HP, Pokébola com 2 botões acima, espelhar, estágios, condições, card, engrenagem). `fitMenu` encolhe/realoca para não sair da tela.
- Acima do token: etiqueta "Nome Nv.X" e caixa de status (ícones pintados na cor da condição + pílulas ATA +3 / DEF −6) com brilho vermelho; tamanho constante na tela; some enquanto o menu está aberto.
- Vínculo: de borda a borda, raio com brilho e núcleo branco, etiqueta "● 25,3 ft" perto do Treinador (régua da cena).
- Modal de configuração no layout do vídeo (coluna única, cartões, sanfonas Visibilidade/Vínculo, escolha de aura por categoria, controle de PV, "Salvar & Concluir").

### Correção: invocar pela Pokébola (15/12/2026, v0.3.18)
- Ao tocar/clicar no mapa nada acontecia: o clique era ouvido em `canvas.stage` (PIXI) e podia ser consumido pelo Foundry antes. Agora é ouvido direto no elemento do mapa (`#board`), na fase de captura da janela, com `canvas.canvasCoordinatesFromClient`; o fantasma é montado sem poder travar a escolha (`safe`).
- A animação de Summon/Recall é isolada (erro nela não interrompe a invocação); falha na invocação mostra aviso de erro.
- Testado na página de stubs: escolher Pokémon → toque no mapa → `releasePokemon` com a casa certa → aviso "invocado com sucesso".

### Arremessar Pokébola pelo menu + todos os tipos de Pokébola (15/12/2026, v0.3.19)
- Centro da roda da Pokébola: agora arremessa (não fecha mais). Fecha o menu → barra "toque no Pokémon selvagem" (retícula ciano no alvo; fora de um Pokémon o mapa segue normal; Cancelar/ESC) → captura automática.
- Engrenagem: em vez das cores, o seletor com as 20 Pokébolas do jogo (`BALLS` em rules/capture.mjs, visual próprio de cada uma); só as do inventário ficam habilitadas, com a quantidade; a escolhida fica na flag `ballType` do Treinador. Pokébolas do inventário fora do catálogo também aparecem.
- helpers/capture.mjs: `performCapture` (usado também pelo botão da ficha, `wizards.throwPokeball`): tira a Pokébola do inventário, calcula o bônus pela situação (`captureContext` + `ballModifier`), vantagem por status, bônus de classe/Razz/Mestre do Tipo, rola contra a CD, anima, posta no chat. Sucesso → GM handler `captureFinalize`: token sem vínculo vira ator novo do Treinador (keepId), equipe ou PC (6+), dono = donos do Treinador, sai do combate e do mapa. Depois: Heal Ball/Especialista curam, Premier +2 CAR, Luxury Lealdade ≥ +1, Comandante, Ataques Disciplinados, Alola. Falha: Ball Fetch / recuperação do Colecionador.
- Contexto dos efeitos: Net (Inseto/Água), Dive (terreno oceano/rio, elevação < 0 ou pescado), Dusk (escuridão ≥ 0,5 ou caverna), Quick (rodada 1), Timer (+2/rodada), Nest (nível ≤ 5), Heavy (tamanho), Level (Pokémon ativo do Treinador na cena), Love (ativo da mesma espécie e gênero oposto), Repeat (Treinador já tem a espécie), Lure (flag `fishedBy`, gravada pela pesca), Moon (evolução da espécie com Moon Stone), Beast (lista de Ultra Beasts), Master (sucesso automático).
- Animação "throw" (summon-fx.mjs): voo em arco, abre e puxa o Pokémon, cai, balança 0–3 vezes (`captureShakes`) e prende (estrelas) ou estoura.
- Configuração nova `autoBallEffects` (desligada: só o "+N" fixo do texto do item). Testes em tests/capture.test.mjs.

### Invocar pela Pokébola, 2ª tentativa (15/12/2026, v0.3.20)
- Usuário relatou na v0.3.19 que ainda não invoca ao tocar no mapa. Não reproduz fora do Foundry. Mudanças: "no mapa" agora = o ponto está sobre o #board (`document.elementsFromPoint`) e não sobre botão/janela/barra, sem depender do `ev.target` (camadas transparentes por cima do mapa); mesma regra no arremesso. Sem Mestre conectado, releasePokemon avisa e para. Registros `PMP | Pokébola: …` no console (toque, posição, liberando, resultado) para diagnosticar no Foundry real.

### Invocar pela Pokébola, 3ª tentativa (15/12/2026, v0.3.21)
- Usuário relatou na v0.3.20: invoca só tocando em cima do token do Treinador (onde há etiquetas nossas); em outro ponto do mapa não. Provável: camada transparente de tela cheia do Foundry/módulo com classe da lista de UI (`.app`/`.application`…) recusava o toque pelo `ev.target.closest(UI)`.
- Agora `mapHit` (pokeball.mjs, usada na invocação e no arremesso): percorre `elementsFromPoint` de cima para baixo, ignora elementos que cobrem ≥ 90% da tela e só recusa se um elemento de UI menor que a tela vier antes do mapa; loga `PMP | Pokébola: toque fora do mapa` com o elemento e a pilha.

### Invocar pela Pokébola, 4ª tentativa (15/12/2026, v0.3.22)
- v0.3.21 ainda falhava. Usuário testa no **celular/tablet**: tocar longe do Treinador não faz nada; perto dele (sobre as nossas etiquetas DOM) funciona; o fantasma não se move (normal no toque).
- Diagnóstico: no toque, o Foundry ou um módulo de toque (ex.: Touch VTT) ouve os eventos do canvas na janela em captura e os consome antes de nós; só toques fora do canvas (nossas etiquetas) chegavam.
- Correção (pokeball.mjs): interceptador global `installPicker` registrado uma vez no carregamento do módulo; ouve pointerdown/touchstart/mousedown e pointerup/touchend/mouseup (+ move e contextmenu), normaliza toque/mouse (`norm`) e repassa ao seletor ativo (`setPicker`); o primeiro evento usado engole os demais do mesmo toque por 450 ms. Usado na invocação e no arremesso. Simulado com bloqueador antes/depois e com todo o início do toque bloqueado: invoca no ponto tocado.

### Ajustes pedidos após o teste no celular (15/12/2026, v0.3.23)
- Silhueta do selvagem: `applySilhouette` (token-fx.mjs) usava o GlowOverlayFilter com `knockout` padrão (true), que apaga a imagem; agora `knockout: false`.
- Menus (radial.mjs): fecham com toque em qualquer área que não seja controle (`KEEP_OPEN`); cabeçalho comum `menuHead` (logo, título, abas, engrenagem) + painel de escala (`scalePanelHTML`/`bindHead`), configuração do cliente `menuScale` (0,6–1,6) em `--pmp-menu-scale`; círculo maior (até 700 px) e sempre dentro da tela; no celular as abas vão para uma segunda linha.
- Pokébola: abas "Treinador" e "Pokébolas" (a aba "Outros" saiu; selvagens agora só arrastando da barra de Atores); a escolha da Pokébola virou a aba (grade `.pmp-ball-grid`); engrenagem = escala.
- Estágios e Condições reescritos no estilo da Pokébola (radial-status.mjs): Estágios com − / + em cada fatia, "Zerar todos" e o nível 2 de valor exato; Condições com abas Não-voláteis/Voláteis/Outras (contadores), uma fatia por condição com imagem própria (assets/icons/conditions/*.svg, `CONFIG.PMP.conditions[k].art`), toque aplica/remove, retrato no centro, páginas de 9.
- Card de combate: escala no painel de ajustes (configuração `cardScale`), ajuste automático à tela (85% e menor se não couber), `zoom` CSS; o painel de ajustes ficava sempre aberto (CSS sobrepunha `hidden`), corrigido.
- Inventário: loja (helpers/item-shop.mjs, `openItemShop`) no "+" do inventário: todos os itens do compêndio com imagem, filtro por categoria e busca, quantidade, "Descontar do dinheiro" (padrão marcado; bloqueia sem dinheiro), soma à pilha existente; "Criar em branco" mantém o fluxo antigo.
- Imagens dos itens: 387 sprites oficiais PokeAPI em assets/items/*.png (mapa id → sprite em tools/item-sprites.json) + 27 ícones próprios gear-*.svg (equipamentos, roupas, pacotes e 6 sem sprite); build-packs.mjs `itemArt`. Itens já existentes nas fichas mantêm a imagem antiga.

### Imagens dos itens já nas fichas (15/12/2026, v0.3.24)
- Migração `migrateItemArt` (helpers/item-shop.mjs), em `migrateWorld` para schema < 0.3.24 (roda uma vez, Mestre ativo): itens `gear` de Atores, tokens sem vínculo e da aba Itens com imagem vazia ou ícone do core (`icons/…`) recebem a imagem do compêndio (por identificador, senão pelo nome). Imagens personalizadas não são tocadas. Aviso com a contagem. Teste em tests/item-art.test.mjs.

### Gestos do menu e card de combate (15/12/2026, v0.3.25)
- Menu do token (token-menus.mjs): abre só em toque/clique simples (< 450 ms e < 10 px); segurar ou arrastar não abre e fecha o aberto; o HUD do Foundry (`renderTokenHUD`) fecha o menu; seleção sem gesto (teclado/lista) abre como antes. Ouvintes de ponteiro/toque registrados no carregamento.
- Card: escala aplicada só ao soltar o controle; arrastar com dedo ou mouse pelo cabeçalho, arte, tipos, PV e atributos (`setPointerCapture`, `touch-action: none`).
- Moves no card: toque = janela central com a descrição (fecha ao tocar fora; botão "Atacar"); toque duplo = `pickMapToken` (pokeball.mjs, seletor genérico de token, também usado no arremesso) → alvo marcado → `item.use()` (PP e verificações) → `rollMoveAttack`/`rollMoveSaves` sem diálogo → `rollMoveDamage` só nos atingidos (aplicação conforme "autoApplyDamage").

### Escala do círculo, menu do token, Megas pendentes, 18 artes e detalhes narrativos (16/12/2026, v0.3.26)
- **Escala**: engrenagem dos menus com dois controles (radial.mjs `SCALES`): "Menus" (`menuScale`, cabeçalho/abas/rodapé/grade) e "Círculo" (`ringScale`, 50–160%, configuração do cliente nova). `--ring` = min(100vw, 100dvh − 96px, min(92vw, 68vh, 690px) × `--pmp-ring-scale`); Estágios/Condições (`.pmp-rcard`) também usam. Antes o círculo batia no teto da tela no celular e nos Estágios/Condições era fixo.
- **Menu do token** (token-menus.mjs): toque fora do mapa fecha (barra lateral, chat, combate, janelas, painéis de módulos de celular); `overBoard` agora percorre `elementsFromPoint` e qualquer elemento menor que a tela por cima do mapa é interface; `OWN_UI` (menus do sistema) não fecha; ganchos `changeSidebarTab`/`collapseSidebar`/`activateSidebarTab` fecham. Simulado no harness (toque na barra, no painel de um módulo e troca de aba).
- **Megas com Passiva "[ainda a ser lançada]"** (Heatran, Darkrai, Zeraora, Magearna, Tatsugiri, Zygarde): ao Mega Evoluir, diálogo `pickPendingMegaAbility` (battle-forms.mjs) com "Manter a Passiva atual", "Sugestões dos jogos" (`PENDING_MEGA_ABILITY` em rules/forms.mjs: Filter/Flash Fire/Flame Body/Water Compaction; Dark Aura/Bad Dreams; Volt Absorb; Soul-Heart; Drizzle/Commander; Aura Break/Power Construct — fontes dos jogos divergem) e todas as 321 Passivas; vira item `megaAbility` (automação vale). Última escolha em `flags.megaAbilityPick.<pedra>`. Compêndio: nota no texto da Mega. Decisão do usuário: escolher na hora até o autor lançar.
- **18 artes** que o livro não tem: arte oficial da PokeAPI (official-artwork), recortada e centrada em 320×320 webp (`assets/pokemon/<id>.webp`). Migração 0.3.26 `migrateNewSpeciesArt` (pmp.mjs) troca a imagem padrão dos Pokémon já criados dessas espécies. Conferido: a arte do Iron Boulder está certa (não é a do Iron Crown).
- **Treinador** (helpers/trainer-narrative.mjs, regras em rules/narrative.mjs, entram em `HANDLERS` de trainer-options): Místico (concentração 1 min, Fantasma a 15 m) e Domador de Dragões (Dragão a 60 m) dizem só se há presença (sussurro ao jogador e Mestre); Psíquico liga a telepatia a um Pokémon (flag `telepathy`, troca livre após descanso longo); Acrobata (Acrobacia CD 15) e Dedos Rápidos (Prestidigitação) como ação bônus; Mente Afiada (norte, horas até nascer/pôr do sol pelo relógio do mundo, sol às 6 h e 18 h); cartões de Sorrateiro, Esquivo, Musculoso, Atenção Aguçada; aviso de Atenção Aguçada no `combatStart`; Ligação Forte ganhou o botão "Assobio" (lista e marca no mapa os Pokémon do Treinador a até 200 m). Troca Rápida, Melhores Amigos e Espírito já eram automáticos.
- **Moves**: Teleport (`pickMapPoint` novo em pokeball.mjs, alcance 9 m + 1,5 m × mod. SAB, move sem ativar áreas no caminho, botão "Fugir agora" para selvagem); Ally Switch (`pickMapToken` a 15 m, troca as posições; GM handler `swapTokens`); Court Change (toma barreiras inimigas a 18 m e botões para reposicionar cada área no mapa); Hidden Power (d20 da tabela do livro, 19–20 rolam de novo, `beforeVariableMove`, flag `hiddenPower`); Arceus Plate (Moves do tipo da Placa: +1 Ponto de Amplificação = rolar 2× e ficar com o maior; `plateTypeOf`). Shed Tail já passava o escudo (nota antiga desatualizada).
- **Barreiras e áreas**: botão "Reposicionar (ação bônus)" (escudo vai para o usuário ou para quem o substituiu); Light Screen ampliado protege o aliado "atrás" do escudo (segmento atacante→alvo cruza o círculo, `segmentCrossesCircle`); botão "Fortalecer (ação)" em Spikes (+3 m, +½ do dano até 2×, `spikesDamage`) e Toxic Spikes (+3 m, Gravemente Envenenado), `field.power`; atravessar uma área sem parar nela conta como entrar. `fieldUpdate` (GM) aceita x/y/distance de templates do sistema.

### Fichas repaginadas no padrão dos menus do token (16/12/2026, v0.3.27)
- **styles/pmp.css reescrito na parte das fichas** (`.pmp.sheet …`): fundo escuro #070b16, painéis #0f1420 com borda #1f2937, títulos mono em caixa alta com traço vermelho (Treinador) ou índigo (Pokémon), abas em pílula (ativa vermelha/índigo), chips de tipo escuros com borda da cor, barras de PV verdes que ficam vermelhas abaixo de 35% (`.low`). Colunas por *container query* (`pmpsheet`: ≤760 px duas colunas, ≤560 px uma). Chat, diálogos de escolha e loja ficaram como estavam (regras sem `.pmp.sheet` mantidas).
- Cabeçalhos: etiqueta "Treinador"/"Pokémon" e barra de PV (`.pmp-header-hp`) nova.
- **Bug da aba Equipe**: `.pmp-team-slot` (estilo de vaga vazia, 110 px e fonte 2,5em) valia também nas cheias → texto gigante. Agora as vagas são cartões (etiqueta Em campo/Na Pokébola/Desmaiado, sprite, nível, tipos, barra de PV, botões); vagas vazias `.empty`. i18n `PMP.Team.fainted/onField/inBall/emptySlot`.
- **Card do token**: Passivas e Talentos viram chips; um toque abre `openItemInfo` (janela igual à do Move). Antes ficavam num `<details>` que não abria no toque.
- Prévia sem Foundry: renderizador Handlebars com dados de exemplo + Playwright (scratchpad, não versionado). Não testado no Foundry real.

### Auditoria das automações de batalha (16/12/2026, v0.3.28, não commitado)
Pedido: revisar tudo que influencia o combate. Decisões do usuário: Treinador **segue o livro** (sem turno próprio; age numa "janela" no turno de um Pokémon dele) e ações compartilhadas **controladas com aviso** (o Mestre decide).
- **Turnos** (helpers/combat.mjs): uma fila única (`enqueue`) para toda troca de turno; os `updateCombat` de ability-battle e switching foram removidos. A nova rodada roda na ordem: campo, ações, trocas, Moves contínuos, iniciativa. Se a ordem mudou, o turno volta ao primeiro da fila nova sem repetir efeitos (`pmpSkipTurnEffects`). Antes, os efeitos de início de turno caíam no combatente errado. O fim de turno segue o livro: cura → dano → contadores → status não voláteis (só os que existiam no fim do turno).
- **Iniciativa**: `PMPCombat` (documents/combat.mjs) desempata por DES e depois por um d20 sorteado (flag `tiebreak`); Trick Room inverte a ordem. Os estágios de Velocidade mudam a iniciativa na rodada seguinte (`rollSpe` + `speedStageInitiative`). Fórmula sem decimais.
- **Janela do Treinador** (helpers/trainer-window.mjs, configuração `autoTrainerWindow`): o Treinador sai da ordem quando um Pokémon dele entra. Cartão sussurrado com botão "Abrir janela"; sem escolha, a janela é o último turno dos Pokémon dele na rodada. Na janela: teste de morte com 0 PV, sangramento, anel de turno no token.
- **Ações compartilhadas** (helpers/actions.mjs, rules/actions.mjs, configuração `autoSharedActions`): bolinhas P/B/R por Pokémon no rastreador de combate (o dono pode clicar). Gastas por Moves (pelo texto de ativação; escolhe entre padrão e bônus quando dá), itens, captura, recolher/liberar e as reações de Classe (Sabotagem, Evasão Sinistra, Aumente Suas Defesas). Padrão e bônus voltam a cada rodada; a reação volta no turno do Pokémon. Quem entra no meio da rodada só age na próxima; a substituição mantém as ações gastas. Atordoado perde as ações. Uso a mais só avisa.
- **Condições** (rules/condition-effects.mjs, helpers/condition-effects.mjs): vantagem e desvantagem por alvo no ataque (uma rolagem por modo). Caído, cego, impedido (também dentro de congelado, dormindo e atordoado), invisível, amedrontado, agarrado e petrificado. Para humanos: falha automática em FOR/DES e crítico automático a até 1,5 m. Testes e perícias usam `sources` em d20Roll (o diálogo continua aparecendo). Exaustão em níveis de 0 a 6 (toque no radial; nível 4 corta o PV máximo pela metade, nível 6 mata humano). Deslocamento pelas condições. Sangrando: CON CD 15 no início do turno. Sleep Talk e Snore podem ser usados dormindo. Fascinado, petrificado e incapacitado bloqueiam Moves.
- **Posição** (rules/position.mjs): condições novas no radial: Esquivando, Submerso, Meia-cobertura, Cobertura de ¾, Cobertura total (artes em assets/icons/conditions). Cobertura dá +2/+5 na CA e nos testes de DES; com cobertura total, só Moves de área atingem. Esquivando acaba no início do próximo turno. Ataque à distância com inimigo a até 1,5 m tem desvantagem. Voo (elevação > 3 m com deslocamento de voo) dá desvantagem além da metade do alcance, e Moves de Terra não afetam o alvo voando. Submerso: desvantagem sem natação, à distância contra ele há desvantagem (e ele tem vantagem no teste), Fogo pela metade.
- **Moves contínuos** (rules/continuous-moves.mjs, helpers/continuous-moves.mjs, configuração `autoMoveSpecial`; flags `cont` no ator, limpas na troca e no fim, e no combate):
  - Campo inteiro: Trick Room, Gravity, Magic Room e Wonder Room. Usar de novo desfaz; Wonder Room só avisa.
  - Por lado: Safeguard, Mist, Lucky Chant e Tailwind (iniciativa ×2 a partir da rodada seguinte).
  - Cura no fim do turno: Aqua Ring, Ingrain e Wish.
  - Contagens: Perish Song (desmaio, ou −5×nível) e Yawn (dorme no início da rodada r+2).
  - Ataques adiados: Future Sight e Doom Desire (rolados automaticamente no início do turno do alvo).
  - Multiplicadores de dados (`diceMult` em buildDamage): Stockpile com Spit Up/Swallow, Fury Cutter, Echoed Voice, Charge e Defense Curl.
  - Crítico e acerto: Laser Focus e Lock-On/Mind Reader.
  - No chão ou no ar: Magnet Rise, Telekinesis, Smack Down e Roost (Roost também tira o tipo Voador).
  - Outros: Embargo (sem itens), Throat Chop (sem Moves de som), Rage (+1 Atq ao ser atingido) e frenesi (Outrage/Thrash/Petal Dance: confuso no fim).
- **Itens-X** (rules/x-items.mjs, helpers/x-items.mjs): X Attack/Defense/Sp. Atk/Sp. Def/Speed/Accuracy dão +2, Dire Hit dá +1 de crítico, Guard Spec bloqueia reduções por 5 rodadas. Itens iguais não acumulam; avisa se o Treinador não estiver corpo a corpo.
- **Passivas**: Aroma Veil (limitadores e encantamento a até 4,5 m); Heavy/Light Metal e os Moves de tamanho (rules/size-moves.mjs: Heavy Slam, Heat Crash, Low Kick, Grass Knot; dados negativos têm mínimo de 1); Mega Sol (os Moves dele agem como sob sol); Embody Aspect (Ogerpon terastalizado, +1 conforme a máscara). Correção: Flower/Pastel/Sweet Veil dos aliados agora valem também para quem não tem Passiva.
- Ficam manuais: Teraform Zero, Transformer, Propeller Tail/Stalwart (não existe redirecionamento automático), Helping Hand, Destiny Bond, Grudge, Bide, Rollout (a sequência), Quash, After You, Instruct, Minimize (tamanho), surpresa, sufocamento, humano confuso, ações Esquivar/Ajudar (o Esquivando é marcado à mão no radial), e as Passivas "quinto Move" (Air Slash, Hydro Pump…: provável erro de extração).
- Validação: `npm run check` ok, `npm test` 211 ok. **Nada disso foi testado no Foundry real.** Pontos de risco: a fila de turnos com cliques rápidos, a reordenação da Trick Room nos outros clientes (toca os combatentes com `sortRound`), e a ordem dos imports circulares (battlefield ↔ continuous-moves ↔ abilities).

## Plano para concluir TODA a automação de combate (16/12/2026, depois da v0.3.28)
Pedido do usuário: **toda regra de combate do livro automatizada**. Esta lista saiu da leitura completa do Livro de Regras: Batalhando (p. 48–54), Dano e Cura (p. 55–59), Moves (p. 59–60), Ambiente (p. 62–63), Clima e Chefes (p. 68–69), Condições, Status e Mudanças de Status (p. 70–73), mais o que falta dos Moves e Passivas.
- Quando a regra depende de julgamento do Mestre (ação improvisada, "o Mestre determina"), a automação é **assistida**: botão, diálogo ou teste resistido já montado, e o Mestre confirma. Nada fica sem ferramenta.
- Um bloco por versão: implementar, `npm run check` + `npm test`, marcar aqui ✅, e **perguntar antes de commit/Release**. Tudo desligável nas Configurações.
- Regras puras em `src/rules/` com teste, Foundry em `src/helpers/`.
- Legenda: ✅ já automatizado · ⬜ falta · 🔎 existe, mas conferir contra o livro.

### Etapa 0 — Teste da v0.3.28 no Foundry real (usuário)
Cliques rápidos no rastreador; Trick Room visto por um jogador; janela do Treinador; bolinhas P/B/R; Future Sight; Itens-X; cobertura/Esquivando no radial. Corrigir o que aparecer antes de seguir.

### Etapa 1 — Correções da v0.3.28 (v0.3.29)
- ⬜ **Baton Pass** passa `cont` (aquaRing, ingrain, magnetRise, perish, embargo, lockOn): `batonPassStore`/`batonPassApply` em helpers/trapping.mjs. Hoje `clearBattleFlags` apaga esses efeitos.
- ⬜ **Tailwind** dobra o deslocamento; **Ingrain** zera o deslocamento e dá desvantagem em DES; **Telekinesis** aplica Impedido; **Perish Song** respeita Soundproof; **Smack Down** zera a elevação.
- ⬜ **Future Sight / Doom Desire**: tirar o botão de dano do card do uso.

### Etapa 2 — Turno, ações e iniciativa (p. 48–50) (v0.3.30) ✅
- ✅ Iniciativa por DES com desempate; ✅ fim de turno cura→dano→contadores; ✅ janela do Treinador; ✅ ações padrão/bônus/reação compartilhadas.
- ✅ **Ação de movimento**: individual (p. 47), medida em metros. Botão no rastreador (`usado/limite m`) na vez do Pokémon e na janela do Treinador; abre as Ações de Combate. Disparada gasta a padrão e soma o deslocamento outra vez. **Ação completa**: nenhum Move dos dados tem "ação completa" na ativação (verificado em moves.json); `actionOptions` já a trata como padrão.
- ✅ **Deslocamento usado no turno** (`helpers/combat-actions.mjs`): gancho `moveToken` (v13), só movimentos voluntários (arrastar/teclado/colar), custo do caminho em metros. Flag `turnMove` {combat, round, used, dashes, disengaged, warned}. Aviso sussurrado ao Mestre ao passar do limite e ao mover fora da vez. Na troca no mesmo turno, `carryMoveState` desconta o que o anterior andou.
- ✅ **Surpresa** (`surpriseAtStart`, ao começar o combate): o Mestre marca os furtivos, rola Furtividade; `isSurprised` contra a Percepção passiva dos inimigos; o Mestre confirma. Condição **Surpreso** (deslocamento 0; `spendAction` avisa e recusa). Acaba no fim do 1º turno (Pokémon) ou da 1ª janela (Treinador). Alerta: +5 de iniciativa (compêndio, `benefits.init`), não pode ser surpreso e anula a vantagem de Escondido contra ele.
- ✅ **Pokémon inicial**: botão "Ordem de lançamento" no rastreador (Mestre, antes de começar). Cada Treinador rola 1d20+iniciativa e a ordem sai no chat.
- ✅ **Ações de Combate** (`combatAction`/`openCombatActions`, também em `pmp.combatAction`):
  - Ajudar: flag `helped` no aliado. Modo teste: vantagem no próximo teste de atributo/perícia. Modo ataque (inimigo a 1,5 m): vantagem no 1º ataque contra ele, ou desvantagem na resistência dele. Vence no início do próximo turno de quem ajudou.
  - Desengajar: sem ataques de oportunidade nesta rodada.
  - Disparada.
  - Esconder: Furtividade e condição **Escondido**. Ataques dele têm vantagem e contra ele desvantagem; atacar revela.
  - Esquivar.
  - Preparar: escolhe o Move, paga o PP e anota o gatilho; o botão no chat usa como reação sem PP. Vence no início do próximo turno. ⬜ A concentração (perder o PP se quebrar) fica na etapa 3.
  - Procurar: Percepção ou Investigação.
- ✅ **Ataque de oportunidade**: o Mestre ativo verifica cada movimento voluntário. Quem sai do alcance (`reachOf`: 1,5 m; 3 m para Enorme/Imenso) de um inimigo hostil que não está cego, confuso nem incapacitado (e o que se move não está invisível nem escondido) dispara um card sussurrado ao dono do inimigo. O botão escolhe um Move corpo a corpo danoso de "1 ação" com PP (ou Struggle), mira e usa como reação. Não dispara com Desengajar nem com teleporte/forçado/recolher (não são voluntários).
- ✅ Confuso não reage (`spendAction`). ✅ Alcance de comando de 30 m: aviso no início do turno do Pokémon.

### Etapa 3 — Concentração (p. 60) (v0.3.31) ✅
- ✅ `rules/concentration.mjs` (testado): `concentrationDC` (10 ou metade do dano), `breaksConcentration` (incapacitantes; humano paralisado), `concentrationRounds` (pela duração do Move), `concentrationExpired`, raio do Uproar.
- ✅ `helpers/concentration.mjs`, configuração `autoConcentration`.
  - Flag `concentration` {id, name, itemId, kind, combat, round, rounds} e a condição visível **Concentrando**: tirar o ícone encerra à vontade.
  - Começa em `useMove` para todo Move com `system.concentration` (os 16 do livro). Nos Moves de carga, começa na preparação e não quando o sol ou a Power Herb fazem o Move sair na hora. Executar a carga encerra (`finishConcentration`).
  - Outro Move de concentração quebra o anterior; repetir o mesmo (Uproar) mantém.
- ✅ **Dano**: `preUpdateActor`/`updateActor` no cliente que aplicou o dano. Um teste de CON por aplicação, ou seja, por fonte, e Sufocado testa com desvantagem. Falha quebra. Teste de distração do Mestre (CD 10): `pmp.concentrationCheck(actor)`.
- ✅ **Quebra**: incapacitante criado, 0 PV, recolher (`onRecalled`), confusão 5–6 (antes do dano), fim do combate. Duração vencida no início do turno de quem concentra.
- ✅ **Ao quebrar**: o Move em preparo (flag `charging`) e o preparado (Preparar, kind "readied") se perdem com o PP. Laser Focus e Uproar saem do usuário; Telekinesis (sai o Impedido que ele pôs) e Spotlight saem dos alvos (`by`).
- ✅ **Spotlight** (novo): na falha do teste, o alvo recebe ataques com vantagem e resiste com desvantagem, até o início do próximo turno de quem usou e enquanto ele se concentra.
- ✅ **Uproar** (novo): card no início dos 2 turnos seguintes para repetir sem PP. Acorda quem está Dormindo ou Sonolento a até 9 m e impede essas condições enquanto dura (`applyCondition`).
- ✅ Preparar (etapa 2) agora concentra: se quebrar, o Move e o PP se perdem.
- ⬜ Sky Drop concentra, mas o agarrão no ar entra na etapa 5 (agarrar).

### Etapa 4 — Movimento, terreno e posição (p. 50–53) (v0.3.32) ✅
- ✅ `rules/terrain.mjs` (testado): `segmentExtra` (difícil, rastejar, nadar e escalar sem deslocamento próprio somam +1× cada; voo ignora o difícil), `sizeGapFree`, `flightDistance`, `standCost`, `hazardDamage`, `quicksandStuck`, `jumpDistances`, `fallDice` (p. 62), `mudFactor`, `WET`.
- ✅ **Terrenos**: comportamento de Região `pokemon-mundo-perfeito.terrain` (declarado em `system.json` → `documentTypes.RegionBehavior`, nome em `TYPES.RegionBehavior`). Campos: `kinds` (difícil, perigoso, macio, sólido, escorregadio, oculto, molhado, lamacento, movediço, água, escalada) e `damageType`. Sem eventos: `terrainAt(scene, ponto)` lê as Regiões (`testPoint`). Configuração `autoTerrain`.
  - Custo (`pathCost` no `moveToken`): amostra o trajeto a cada meio quadrado e conta o terreno difícil, o rastejar, o nadar e escalar sem deslocamento e o espaço de criaturas (difícil, salvo 2 categorias de diferença). A ação "blink" (teleporte) e "displace" (forçado) não pagam terreno. Usa a distância, não o `cost` do Foundry: o "Terreno difícil" nativo do Foundry não deve ser usado junto.
  - Perigoso: dano igual ao nível, uma vez por turno (`turnMove.hazard`), com o tipo do terreno.
  - Macio: queda pela metade.
  - Sólido: Dig recusado.
  - Escorregadio: aviso ao mudar de direção; o corpo a corpo afasta os dois 1,5 m se não houver parede; Disparada pede Acrobacia CD 15 no fim do turno, ou Caído.
  - Oculto: dica no Esconder.
  - Molhado: o Elétrico de alvo único gera um card para o Mestre espalhar a 1,5 m (DES CD 10, metade); o Gelo pede FOR CD 10 ou deixa Impedido até o fim do próximo turno, e o Fogo solta.
  - Lamacento: Elétrico pela metade (`applyDamageRows`).
  - Movediço: quem andou menos de 1,5 m no turno fica Impedido; card com ação + FOR CD 10 para sair.
- ✅ **Caído**: tirar a condição na própria vez cobra metade do deslocamento (talento Atleta: 1,5 m), com aviso se faltar. Rastejar custa o dobro.
- ✅ **Espaço de criaturas**: difícil; avisos ao atravessar hostil e ao terminar em espaço ocupado.
- ✅ **Voo**: no início do turno e ao ganhar uma condição, quem voa (deslocamento de voo base) com elevação > 0 e voo atual 0 cai. Agarrado, Magnet Rise, Telekinesis e Levitate não caem. `fall(actor, altura)`: dano de queda, macio pela metade, Caído (salvo Levitate/Magnet Rise), elevação 0. Também na API `pmp.fall`.
- ✅ **Distância com altura** em `edgeMeters`: maior (horizontal, vertical) + metade da menor.
- ✅ **Escavação**: condição Escavado.
  - Ataques contra ele têm desvantagem; ele resiste com vantagem, exceto contra Moves de Terra.
  - Usar Move com linha de visão escavado gera aviso.
  - Emergir (tirar a condição) e atacar no mesmo turno: desvantagem contra quem não toca o solo, e esses alvos resistem com vantagem.
- ✅ Nadar e escalar sem deslocamento próprio custam o dobro (Regiões água/escalada ou ação swim/climb do v13).
- ✅ **Montaria**: "Montar/Desmontar" nas Ações do Treinador; o token do Treinador acompanha o Pokémon sem gastar o próprio deslocamento. Capacidade de carga: o Mestre decide.
- ✅ **Salto**: calculadora nas Ações (distância e altura, com e sem corrida).
- ✅ Cobertura, engajado, voo além da metade do alcance, submerso, Elevado/No Chão.
- A queda de altura (p. 62) já fica pronta aqui; na etapa 7 faltam queda livre, frear no ar e arremesso em queda.

### Etapa 5 — Agarrão, Empurrão e Arremesso (p. 53–54) (v0.3.33) ✅
- ✅ `rules/grapple.mjs` (testado): `sizeAllows`, `ghostImmune`, `contestWon` (empate não muda nada), `dragLimit`, `grappleSlots`, `throwDistance`, `throwDice`, `UNARMED_DIE`.
- ✅ `helpers/grapple.mjs`. Nas Ações de Combate entram Agarrar, Empurrão e Arremessar. Escapar aparece só para quem está agarrado; Soltar e Perigo, só para quem agarra; Ataque desarmado, só no Treinador. Também por `pmp.combatAction(ator, "grapple")` etc.
  - **Agarrar**: marca `{id: "grapple"}` em `flags.traps` do alvo (reaproveita `addTrap`/`removeTraps`, agora exportados). Recolher, desmaiar e o fim do combate soltam, e `releaseTrapsBy` passou a incluir Treinadores. Alvo a alcance, até 1 categoria maior; Fantasma imune salvo Fantasma/Sombrio. Atletismo contra o melhor entre Atletismo e Acrobacia do alvo. Aviso acima de 1 agarrado (2 só se ambos forem 2 categorias menores). O Disputador (`grappledBy`) reconhece a marca nova.
  - **Escapar**: um teste contra o agarrador de maior Atletismo; vencer solta todos os agarrões gerais. Os de Moves usam a fuga do Move.
  - **Soltar**: livre na própria vez; fora dela, gasta a reação.
  - **Perigo**: ação padrão e novo teste; o chat diz se pode erguer, derrubar do voo ou levar a queda/água/dano.
  - **Mover**: no `moveToken`, quem agarra arrasta os agarrados (mesmo deslocamento; teleporte não arrasta). `moveBudget` usa o `dragLimit`; Disparada arrastando avisa. Sair do alcance ou o agarrador ficar incapacitado solta.
  - **Empurrão**: mesmas checagens; vencer dá a escolha entre derrubar (Caído) e empurrar 1,5 m (move o token se não houver parede; forçado não provoca ataque de oportunidade).
  - **Arremessar**: um agarrado (novo teste, metade da distância), uma criatura voluntária ou inconsciente na mão, ou um objeto de qualquer tamanho. Distância de salto em distância. Contra um alvo: 1d20+FOR contra a CA; (1+categorias acima)d6+FOR sem tipo; Fantasma imune salvo arremessado Fantasma/Sombrio. O agarrão termina e o arremessado para ao lado do alvo.
  - **Treinador desarmado**: FOR + proficiência; 1d4+FOR (crítico 2d4); aviso ao atacar Treinador ou Pokémon de Treinador.
- ⬜ Capacidade de carga (Erguendo e Carregando): fica para a etapa 7.

### Etapa 6 — Ataque, dano e cura: conferência (p. 53–59) (v0.3.34) ✅
- ✅ 20 acerta/crita, 1 erra; 20 no teste anula o dano, 1 vira crítico; crítico dobra os dados e ignora estágios negativos do atacante, positivos do alvo e barreiras; Pontos de Amplificação e de Redução; resistência/vulnerabilidade ×2/×4 depois dos modificadores; testes contra a morte e estabilizado.
- ✅ Ordem do dano (p. 55) conferida em `buildDamage` + `resolveDamage`: dados/crítico/efeitos e Pontos → estágio do atacante → queimado → estágio do alvo → redução fixa → efetividade.
- ✅ Golpes múltiplos conferidos: os golpes extras somam dados ao mesmo dano. MOVE, STAB, itens, estágios e Pontos entram uma vez; o crítico dobra todos os dados e a efetividade vale para o total.
- ✅ PV temporários conferidos: medicina e classes mantêm o maior; a cura (dano negativo) não mexe neles; a 0 PV eles não acordam (consciência = PV atual). 20 no teste contra a morte = 1 PV; dano a 0 PV = 1 falha (2 no crítico).
- ✅ **Morte instantânea corrigida**: `isInstantDeath` não era usada. Agora, quando o dano leva o Treinador a 0 PV e a sobra é ≥ PV máximo, ele morre (3 falhas + condição Morto).
- ✅ **Regra opcional de morte** (p. 59): configuração `optionalNoDeath` (desligada). Ligada, não há falhas, morte instantânea nem botão de teste na janela do Treinador.
- ✅ **Alvos ocultos**: nos ataques já valia (escondido/invisível/cego). Na resistência, `saveConditionMods` com `sourceStatuses`: quem não é visto pela fonte (escondido, invisível, ou fonte cega) resiste com vantagem. Atacar e usar Move de teste revelam o escondido.
- ✅ **Dano fora de Moves**: `applyDamage(..., {nonMove, envType})` + `nonMoveImmunity`. Fantasma imune a Treinador (desarmado), objeto (arremesso) e cenário (terreno perigoso, queda); imunidade ao cenário do próprio tipo (terreno perigoso com tipo).
- ✅ **Estabilizar**: ação "Primeiros socorros" nas Ações de Combate (Treinador a 0 PV a 1,5 m; Medicina CD 10; Curandeiro: 1 PV). O Kit de Primeiros Socorros (sem teste) já existia.
- ✅ Pokémon a 0 PV não recebe cura comum (já bloqueado em `_applyPokemonDamage`; Revive e Centro passam direto).

### Etapa 7 — Ambiente: queda, asfixia, luz e clima (p. 62–63, 68) (v0.3.36) ✅
- Configuração `autoEnvironment`. A regra pura está em `rules/environment.mjs` e a integração em `helpers/environment.mjs`.
- ✅ **Queda** (`terrain.fall`):
  - Levitate, Eelevate e Magnet Rise anulam a queda.
  - Líquido profundo (terreno água): a altura segura triplica (`fallDiceIn`) e o chat mostra a profundidade (`sinkDepth`).
  - Reações: Amortecer Queda (proficiente em Acrobacia, CD 15) e entrada no líquido (Atletismo/Acrobacia CD 10). Tiram −1d6, mais 1d6 a cada 5 acima da CD (`cushionDice`). Com dano zerado, a criatura aterrissa de pé.
  - Terreno macio: metade. Caído só fora do líquido.
  - **Correção**: Levitate não funcionava na queda nem no terreno difícil (o código procurava itens do tipo "ability"; o certo é `pokemonAbility`, via `abilityKeys`).
  - A queda livre voluntária e o arremesso para baixo ficam com o Mestre: ele baixa a elevação e informa a altura.
- ✅ **Asfixia**: "Prender o fôlego" nas Ações de Combate, em `flags.breath`.
  - Tempo de jogo de 1 + mod. CON minutos (mínimo 30 s), conferido no `updateWorldTime`.
  - Sem ar: rodadas = mod. CON (mínimo 1), contadas no início do turno; depois, 0 PV.
  - Sem ar ou Sufocado, não recupera PV (`applyDamage` negativo bloqueado).
- ✅ **Sufocado**: ao ganhar a condição, o Mestre informa a CD.
  - CON no início do turno; a falha gasta a ação padrão.
  - Nota de olfato na Percepção.
  - Exaustão a cada 1 + mod. CON minutos de exposição.
  - A concentração já tinha (etapa 3).
- ✅ **Luz e visão**:
  - `lightAt`: escuridão da cena + fontes de luz do Foundry (claro/penumbra/escuro).
  - Os sentidos são lidos do texto `senses` (`parseSenses`): Visão no Escuro (escuro → penumbra), Visão Verdadeira e Percepção às Cegas (claro no alcance, veem o Invisível; às cegas o Cego não atrapalha), Sentido Sísmico.
  - Ataques: desvantagem se o atacante não enxerga o alvo; vantagem se o alvo não enxerga o atacante.
  - Percepção: penumbra dá desvantagem; escuridão, nota de falha.
  - Token novo de Pokémon: os sentidos viram visão e detecção do Foundry (darkvision, seeAll, senseAll, feelTremor), se o token ainda não tiver visão.
- ✅ **Clima natural** (conferido):
  - sem dano no fim do turno (`weatherStartOfTurn` só lê o clima de batalha);
  - desvantagem à distância;
  - vantagem nos dados de dano dos tipos da tabela.
  - Ficam com o Mestre: a visibilidade de 9/6/3 m e o dano 1d4 por 30 min de exposição extrema.
  - `naturalWeatherSaveAdv` está pronto para quando houver teste contra o clima.

### Etapa 8 — Condições e Status: o que falta (p. 70–72) (v0.3.35) ✅
- ✅ Condições novas:
  - **Desanimado** (`dispirited`) e **Fraco** (`weakened`): `checkConditionDis` dá desvantagem nos testes de atributo (`rollAbilityCheck`, que antes não lia condições) e nas perícias desses atributos. Leitura: "testes" = testes de atributo e perícias, não os de resistência (o livro nomeia "resistência" quando é o caso).
  - **Em Chamas** (`onFire`): 1d6 de fogo no fim do turno/janela; "Apagar as chamas" (ação padrão); terreno água ou Submerso apaga.
  - **Enfeitiçado** (`bewitched`): o `applyCondition` converte o Encantado (charmed/infatuated) em Enfeitiçado no humano, com `flags.bewitchedBy`. Não usa Move nocivo nem agarrar, empurrar, arremessar ou desarmado contra quem enfeitiçou; quem enfeitiçou tem vantagem nas perícias sociais com o alvo marcado.
  - **Envenenado humano**: 1d6 no fim do turno/janela (o Mestre pode trocar por outra condição).
  - Escondido (etapa 2) e Escavado (etapa 4) já existiam.
- ✅ **Confuso humano** (`helpers/human-conditions.mjs`): 1d6 no início do turno ou da janela. 1–2: anda para a direção do 1d8 (anunciado no chat). 3–4: fica Incapacitado até o fim do turno (`confusedIdle`). 5–6: acaba.
- ✅ **Petrificado**: metade de todo dano (`petrifiedDamage`); imune a novo veneno; o veneno que já tinha fica suspenso (sem dano no fim do turno).
- ✅ **Fascinado**: dano encerra (ação hostil); "Sacudir" nas Ações de Combate (ação padrão, a 1,5 m).
- ✅ **Lento**: aviso na Disparada. **Enjoado**: aviso ao mover depois da ação padrão e ao gastar a padrão depois de mover. **Amedrontado**: `flags.frightenedBy` e aviso ao se aproximar da fonte.
- ✅ **Surdo/Cego**: nota na Percepção/Investigação ("falha se depender da visão/audição"; o Mestre decide).
- ✅ Status de Pokémon contra o livro:
  - sono e confusão pausam na Pokébola (`onRecalled` só zera Sonolento e Gravemente Envenenado);
  - Gravemente Envenenado reinicia na troca e vira Envenenado no fim do combate;
  - a troca de tipo não cura (`canApplyStatus` só na aplicação);
  - ordem paralisia → confusão → encanto (`PRE_MOVE_ORDER`);
  - Encantado não troca de alvo ("already") e não passa no Baton Pass;
  - a recarga do Hyper Beam corre no turno sonolento.
- ✅ **Sonolento corrigido**: o contador guarda turnos completos, mas `drowsyCanUseMoves` espera o número do turno (1-based). Agora usa `drowsyTurn(completos)`, e o 2º turno é o sem Moves (antes era o 3º). Sonolento ganho no próprio turno começa em −1 (o turno em que foi ganho não conta).
- ✅ **Dormindo depois de um turno sem Moves pela sonolência**: `statusTurns.sleepAtStart`; o teste de acordar vai para o início do turno.
- ✅ **Fly/Dig interrompidos**: no início de um turno sonolento sem Moves, a flag `charging` é tirada.

### Etapa 9 — Mudanças de Status (p. 73) (v0.3.35) ✅
- ✅ Tabela dos estágios, ±6, crítico +3 por estágio (também nos testes), Velocidade na iniciativa na rodada seguinte.
- ✅ **Regras opcionais de acúmulo**: configuração `stageStacking` = normal / fontes diferentes / sem acúmulo, via `rules/stages.mjs` `stackedDelta`.
  - Fontes diferentes: um Move de status repetido só repõe até o máximo que ele já levou. O máximo fica em `flags.stageSources[stat][nome do Move]`, que o `resetStages` limpa. Moves de dano e Passivas acumulam.
  - Sem acúmulo: cada fonte só leva o estágio até o próprio valor (Swords Dance até +2).
  - A fonte vem de `stagesTo(..., stack)`: `stackOf(item)` nos Moves. Sem `stack`, vale como Passiva. Mudança manual (ficha, radial) não passa pelas regras.
- ✅ A Margem de Crítico não fica negativa (`addStage`).
- ✅ Fora de combate, os estágios duram 1 minuto: `flags.stagesUntil` = tempo de jogo + 60 s, conferido no hook `updateWorldTime`. Num combate a flag sai, e os estágios ficam até o fim dele.

### Etapa 10 — Moves: reações, ordem e repetição (v0.3.36) ✅
Feita junto com a etapa 13, no mesmo módulo: `rules/move-utility.mjs` + `helpers/move-utility.mjs`, configuração `autoUtilityMoves`. Os detalhes estão na etapa 13.
- ✅ **Reações**: Helping Hand, Follow Me, Rage Powder, Destiny Bond, Grudge, Electrify, Powder (ver etapa 13).
- ✅ **Redirecionamento**: Lightning Rod e Storm Drain puxam o Move Elétrico/de Água à distância e de alvo único que mira um aliado a 9 m (o alvo do usuário é trocado). Propeller Tail e Stalwart ignoram esses redirecionamentos e também Follow Me/Rage Powder. A anulação do Elétrico corpo a corpo fica com o Mestre.
- ✅ **Ordem**: Quash, After You, Instruct.
- ✅ **Repetição**:
  - Bide;
  - Rollout/Ice Ball dobram a cada rodada seguida com acerto, até 16× (`rolloutNow`, `cont.rollout`), e um erro zera;
  - o Uproar já existia (etapa 3).
- ✅ **Outros**:
  - Imprison.
  - Spotlight (etapa 3).
  - Minimize: o estágio já vinha dos dados; o tamanho do token, o Mestre ajusta.
  - **Wonder Room corrigido**: estava registrado mas não fazia nada. Agora a CA e o valor de SAB se trocam no `prepareDerivedData`, com o mod. e a resistência de SAB recalculados.
- ✅ **Estágios condicionais**: dos 272 nos dados, 266 já disparam sozinhos (auto, hit, attackNatural, saveFail, saveNatural). Os 6 "manual" têm tratamento próprio:
  - King's Shield, Silk Trap e Obstruct: no contato com a proteção;
  - Rage: ao ser atingido;
  - Sticky Web: ao entrar;
  - Flower Shield: agora automático, +1 de Defesa em todo Pokémon Grama a 12 m.

### Etapa 11 — Lendários e Chefes (p. 69) (v0.3.35) ✅
- ✅ **Configuração do chefe**: botão da coroa no cabeçalho da ficha do Pokémon, só para o Mestre (`helpers/bosses.mjs` `configureBoss`).
  - Os dados ficam em `flags.boss` = { rank, trainers, actions, used, stacks, turn }. A regra pura está em `rules/bosses.mjs`.
  - Configuração `autoBosses`.
- ✅ **Rank Lendário/Mítico**, enquanto não capturado (sem `details.trainer`):
  - +10/+5 nos atributos (em `ability.bonus`);
  - PV ×5 (ou × Treinadores) / ×2;
  - PP ilimitado (`MoveData.ppUnlimited`, o PP não gasta) / em dobro (`pp.max` derivado);
  - imune a Amedrontado e a OHKO (`ohkoOnHit`);
  - acúmulos de status (5/2, por condição) em `applyCondition`, via `bossConditionGate`.
- ✅ **Ações Lendárias**:
  - Determinação: na resistência do Move.
  - Resistência: `applyDamage` com `fromMove`.
  - Armadura: depois da rolagem de ataque, quando o total < CA + bônus.
  - Nas três: o Mestre confirma se a rolagem é dele; na rolagem de um jogador, é usada sozinha enquanto houver usos.
  - Ataque 1 (botão; dois ataques no próximo turno), Ataque 2/3 (segunda ação padrão no `spendAction`), Reflexos (segunda reação).
  - Energia 1 (botão; recupera os PP de um Move), Energia 2 (PP em dobro).
  - Destreza (sem ataque de oportunidade), Velocidade (botão, +deslocamento no turno), Resiliência (botão, tira uma condição).
  - Vitalidade: PV pelo máximo do dado, `pokemonMaxHP` `maxDice`.
  - Conhecimento fica à mão (é fora do combate).
  - O Centro Pokémon (`bossRest`) renova os usos X/dia e os acúmulos.
- ✅ **Regra opcional** `doubleDice`: dobra os dados de dano e de cura base dos Moves (`doubleDice(built)`).

### Etapa 12 — Passivas restantes e varredura final (v0.3.35) ✅ (com pendências da varredura)
- ✅ **Teraform Zero** (`helpers/transformer.mjs` `teraformZeroActive`): com o portador vivo em campo, `battleWeather` e `battleTerrain` dão vazio, e o clima natural segue valendo. Simplificação: vale para o campo inteiro (sem medir os 24 m), porque o clima e o terreno de batalha do sistema são globais.
- ✅ **Transformer**: botão nas Ações de Combate (ação bônus), com a forma em `flags.transformerForm`, via `rules/forms.mjs` `transformerMods`.
  - Ataque: +5 no ataque; vantagem contra ele; desvantagem nas resistências dele.
  - Defesa: +3 de CA; ataques com desvantagem; alvos dos testes com vantagem.
  - Velocidade: ação padrão extra no `spendAction` (via `bossExtraAction`), ataque com desvantagem, alvos com vantagem.
- ✅ **"Quinto Move"**: não era erro de extração. São as Passivas das formas do Rotom (Air Slash, Hydro Pump, Leaf Storm, Overheat). Ganhar a Passiva cria o Move do compêndio (`flags.fifthMove`); perder a Passiva (mudar de forma) apaga o Move. Nenhum arquivo de dados mudou.
- ✅ **Fuga**: uma tentativa por rodada (`flags.fleeTried`). O resto já estava certo: a maioria passa, o empate favorece quem foge, Run Away e Smoke Ball fogem sozinhos.
- ✅ **Varredura**: `node tools/sweep-combat.mjs [--list]`. Hoje mostra 0 Passivas, 0 itens segurados, 3 Talentos e 64 Moves sem efeito estruturado nem referência no código.
  - **Pendências da varredura**: a lista abaixo hoje só posta o card e o Mestre resolve. Ela vira o backlog da etapa 13:
    - Talentos: Mobilidade, Perceptivo, Sentinela (conferir: podem estar cobertos por outro nome).
    - Moves: After You, Beat Up, Bide, Camouflage, Comeuppance, Copycat, Corrosive Gas, Destiny Bond, Doodle, Electrify, Entrainment, Fling, Follow Me, Foresight, Forest's Curse, Gastro Acid, Grudge, Guard Split, Guard Swap, Healing Wish, Heart Swap, Helping Hand, Hold Hands, Imprison, Instruct, Ion Deluge, Magic Coat, Magic Powder, Mimic, Miracle Eye, Mirror Move, Moonlight, Morning Sun, Mud Sport, Odor Sleuth, Pain Split, Poison Gas, Power Shift, Power Split, Power Swap, Power Trick, Present, Psych Up, Psycho Shift, Quash, Rage Powder, Refresh, Role Play, Simple Beam, Sketch, Skill Swap, Snatch, Soak, Speed Swap, Spite, Switcheroo, Synthesis, Teatime, Topsy-Turvy, Transform, Trick, Trick-or-Treat, Trump Card, Water Sport.

### Etapa 13 — Moves e Talentos da varredura (v0.3.36) ✅
`node tools/sweep-combat.mjs` agora mostra **0** em todas as categorias.

**Ganchos no fluxo do Move (move-workflow):**
- `utilityBeforeUse`: Powder, Imprison, Follow Me/Rage Powder, Lightning Rod/Storm Drain, Magic Coat, aviso de Snatch.
- `utilityOnUse` (sem teste) e `utilitySaveFail` (com teste, por quem falhou).
- `utilityOnHit`: Present, Fling, Comeuppance, Beat Up.
- `utilityMoveType`: Electrify, Ion Deluge.

**Estado em flags de batalha** (ficam em `BATTLE_FLAGS` e somem ao sair de campo): `abilityOverride`, `abilitySuppressed`, `identified`, `statSwap`, `helpingHand`, `holdHands`, `destinyBond`, `redirect`, `electrify`, `powder`, `magicCoat`, `imprison`, `bide`, `heldDisabled`.

**Efeitos por grupo:**
- **Passivas** (no `abilityKeys`): Entrainment, Role Play, Simple Beam, Skill Swap e Doodle substituem a Passiva. Doodle pergunta ao aliado se quer resistir (CAR). Gastro Acid suprime. Ability Shield protege.
- **Tipos** (no `typeOverride`): Soak, Magic Powder, Forest's Curse, Trick-or-Treat, Camouflage. O Camouflage usa o terreno de batalha; sem ele, o Mestre escolhe.
- **Identificar**: Foresight, Odor Sleuth e Miracle Eye tiram a imunidade de tipo (`abilityEffectiveness` `identified`) e o bônus de Evasão.
- **Atributos** (no `statSwap` do `prepareDerivedData`): Guard Split/Swap, Power Split/Swap, Power Shift/Trick, Speed Swap (troca também a iniciativa) e Transform.
  - Transform copia tipo, atributos, Passiva, estágios e Moves (5 PP), e desfaz no fim do combate.
- **Estágios**: Heart Swap, Psych Up, Topsy-Turvy (o crítico fica).
- **PV**: Pain Split (máx. de 5 × nível perdido); Moonlight, Morning Sun e Synthesis pela tabela de clima. A metade "de dia/de noite" usa a escuridão da cena.
- **Condições**: Refresh, Psycho Shift, Poison Gas.
- **Itens**: Trick e Switcheroo trocam pelo Mestre (`utilitySwapHeld`). Corrosive Gas: item inutilizável até o fim do combate. Fling: tabela de dados por item e efeitos; o item some. Teatime.
- **Ataques**: Present (tabela d20), Beat Up (um ataque por Pokémon da equipe apto, dano = mod. FOR), Comeuppance (1,5× o último dano recebido, máx. 5 × nível), Bide (guarda o dano e devolve 2× no 3º turno).
- **Reações**:
  - Helping Hand: +1d6 no próximo teste/ataque, +1 dado a cada 2 no dano, acumula de usuários diferentes. Hold Hands: +1 ataque ou +1 CA.
  - Destiny Bond: ao desmaiar pelo atacante, ele desmaia ou leva a vida restante, se de nível maior. Falha se usado na rodada anterior.
  - Grudge (PP a 0), Spite (−1d4 PP).
  - Follow Me, Rage Powder (Grama e Overcoat imunes), Magic Coat.
  - Electrify, Ion Deluge, Powder.
  - Snatch: só aviso, o Mestre aplica.
  - As que fazem abrir mão da ação entram no `markLockout` (`UTILITY_FORFEIT`; Electrify e Ion Deluge só como reação).
- **Ordem**: After You e Quash (iniciativa trocada e restaurada em `combat.flags.initRestore`); Instruct (card com botão "Repetir" para o dono).
- **Cópia**: Mimic (3 PP até o fim do combate), Sketch (permanente, apaga o Sketch), Copycat/Mirror Move (cópia temporária usada na hora).
- **Campo**: Mud Sport e Water Sport (Elétrico/Fogo pela metade por 5 rodadas; `sportsFactor` no multiplicador).
- **Healing Wish / Lunar Dance**: o usuário desmaia; o próximo liberado volta cheio (`healingWishApply` no `releasePokemon`). A distância de 1,5 m do local não é conferida.
- **Assistidos**: Trump Card (a tabela de PP não veio na extração; o card mostra os PP e o Mestre aplica), Minimize (tamanho), Snatch.

**Talentos:**
- Mobilidade: com a Disparada, ignora terreno difícil; depois de um Move corpo a corpo danoso, os alvos não fazem ataque de oportunidade no turno. A parte do Treinador com itens fica com o Mestre.
- Perceptivo: a penumbra não dá desvantagem na Percepção.
- Sentinela: o ataque de oportunidade que acerta zera o deslocamento; Desengajar não protege; aviso de reação quando alguém a 1,5 m ataca outro alvo.

### Critério de "concluído"
Todo item acima está ✅. A varredura da etapa 12 não acusa nada sem tratamento. O usuário jogou uma sessão sem precisar fazer à mão nenhuma regra de combate.

## Bugs/pendências conhecidos
- Fases 0–1 nunca testadas no Foundry (pontos de risco: `formInput` com prose-mirror, arrastar e soltar nativo do ActorSheetV2).
- Estágios dos Moves são aplicados por botão no card, sem condição (falha no teste, natural ≥ X): o Mestre decide quando clicar.
- Megas com habilidade "[ainda a ser lançada]": escolha na hora (v0.3.26); quando o autor lançar, trocar `PENDING_MEGA_ABILITY` pela Passiva fixa nos dados.
- Teleport/Ally Switch/Court Change/pickMapPoint não testados no Foundry real (snap do grid em `canvas.grid.getSnappedPoint`).

## Estado do GitHub (13/12/2026)
- `main` = `dcb3ddd` em origin; tag e Release `v0.2.0` publicadas (assets `system.json` e `system.zip`). O usuário já instalou e testou no Foundry.

## Próximo passo exato (14/12)
Ordem aprovada para polir a ficha do Treinador:
1. FEITO (não commitado): assistente de subir de nível, Habilidades gerais, reservas de pontos, Pokédex e progressão.
2. "Se já é proficiente, vira especialista" (Enfermeiro, Pesquisador, Patrulheiro, Guru); escolhas da Versátil (Especialização extra + 2 perícias).
3. FEITO (não commitado): efeitos das classes nos Pokémon.
4. Botões de dados de bônus; 1d4 da Especialização (vantagem no rank 2, mínimo 10 no rank 3).
Também: Especializações com "+1 em FOR, DES ou CON" (escolha) ainda são manuais.

## Próximo passo anterior (13/12)
Usuário já testou a v0.2.0 no Foundry e quer ajustes ("tem coisas que não me agradaram"). Ordem combinada: (1) erros dos dados — FEITO 13/12 (commit 6dcefb1); (2) automação de itens segurados — FEITA 13/12, falta testar no Foundry; (3) ajustes pedidos pelo usuário; depois habilidades passivas e talentos. Commit/push só quando ele pedir. 14/12: commit 10d9e8e + tag v0.3.0 criados; o push falhou porque esta máquina não tem credencial do GitHub nem `gh`. Credencial salva em 14/12: token do GitHub exclusivo deste ambiente em `~/.git-credentials` (chmod 600, `credential.helper store` no repo). `git push` funciona direto. Para a API de Releases, ler o token desse arquivo. NUNCA colocar o token neste HANDOFF: ele é versionado e vai para o GitHub.

## Pastas dos Treinadores, resistências no card e assistente de criação (16/12/2026)
- **v0.3.37 (publicada)**:
  - `helpers/trainer-folders.mjs` (configuração `trainerFolders`): pasta "Jogador (Personagem)" por Treinador, com flag `trainer` na pasta. O Pokémon segue `system.details.trainer`; sem Treinador, fica solto. Apagar o Treinador solta os Pokémon e apaga a pasta. Só o Mestre ativo mexe.
  - Card de combate: `[data-save]` rola `rollSavingThrow`.
- **v0.3.38 (local)**: assistente de criação `applications/trainer-creator.mjs` (ApplicationV2, classes `pmp sheet pmp-creator`, CSS `.pmp-creator` em `pmp.css`).
  - Passos: Boas-vindas → Região → Origem → Especialização → Atributos → Perícias → Pokémon inicial → Equipamento → Toques finais → Resumo.
  - **Escolhas dos itens**: feitas dentro do passo, com `stepHTML`/`readStep` exportados de `helpers/grants.mjs`. Na criação, o resultado entra no item por `mergeIntoItem`, e `grants.choose` fica só com os passos `POST_TYPES` (Talento, Especialização), que a ficha pergunta depois. `resolveGrants` agora preserva o `benefits.choices` já gravado.
  - **Atributos**: compra de pontos em `rules/creator.mjs` (27 pontos, de 8 a 15, 14 e 15 custam 2). Botão "Sugestão" (15, 14, 13, 12, 10, 8).
  - **Perícias**: 2 entre 12 (`STARTING_SKILL_OPTIONS`), mais 1 por perícia repetida entre as fontes (`skillPicks`).
  - **Pokémon inicial**: `starterEligible` (SR ≤ 1/2, estágio 1). `generatePokemon` aceita `nature`, `passive` e `name`.
  - **Equipamento**: 5 Pokébolas, 1 Poção, Pokédex, um pacote e a Licença de Treinador (item criado na hora). Dinheiro: 4d4 ou o valor fixo do Nobre.
  - **Onde abre**:
    - `wizards.createTrainer()`, pelo botão da aba Atores (também para jogadores com `ACTOR_CREATE`);
    - o cabeçalho da ficha do Treinador;
    - sozinho, ao criar uma ficha de Treinador vazia (configuração `creationWizard`, flag `creatorDone`).

- **v0.3.39**: um usuário com Foundry em inglês via só chaves de tradução (`PMP.Creator.title`, `TYPES.Actor.trainer`). Causa: só havia `pt-BR` em `languages`, e o Foundry recorre ao `en` quando o idioma escolhido não existe. Correção: `system.json` registra `lang/pt-BR.json` também como `en`, então os textos saem em português em qualquer idioma do Foundry.
