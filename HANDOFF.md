# HANDOFF — Sistema Foundry "Pokémon Mundo Perfeito"

## Objetivo
Sistema completo para Foundry VTT **v13 (prioridade) e pronto para v14**, cobrindo tudo dos 7 PDFs em `/storage/emulated/0/Download/Mundo Perfeito Pokemon`. O usuário pediu para seguir **até a última fase do PLANO.md (Fases 2 a 9)**. Plano mestre em `PLANO.md`.

## Decisões (e por quê)
- **Tudo automático, cada automação desligável** em Configurações (pedido do usuário).
- **v13 primeiro**: só APIs modernas (TypeDataModel, ApplicationV2/HandlebarsApplicationMixin, DialogV2). O que muda entre versões fica isolado em `src/helpers/compat.mjs`.
- **O autor liberou o uso do texto e das artes** (12/12/2026): compêndios e artes podem ir no pacote e no repo. O `.gitignore` já foi ajustado: `packs/` e `assets/` são versionados; só `packs-src/` e os `.txt` da extração ficam fora.
- **GitHub só para instalar via manifesto**: o workflow `.github/workflows/release.yml` + `scripts/release.mjs` preenchem as URLs a cada Release. Commit/push só quando o usuário pedir (ainda não houve nenhum commit).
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
  - `parse_tables.py` → `tms.json` (321), `xp.json` (SR 1/8–15 × nível), `metronome.json` (603), `items.json` (464). Argumentos: layout `/tmp/.../txt/Livro de Regras.txt`, páginas 76–91, + `Geração 8.pdf:15:18:gen8`, `Geração 9.pdf:12:25:gen9`.
  - `parse_character.py` → `character.json` (18 especializações, 7 regiões, 7 origens, 12 classes com recursos em 2/5/9/15 e fórmulas de usos, 33 talentos, HTML das condições).
  - `parse_special.py` → `megas.json` (92, com delta de atributos/CA/tipo/habilidade), `zmoves.json` (35), `maxmoves.json` (19), `journals.json` (21 capítulos do Livro de Regras + regras de Gen8/Gen9/Mega/Z).
  - `extract_art.py`: criado, **ainda não executado** (o usuário interrompeu essa chamada).
- **Atenção**: o texto em layout fica em `/tmp/claude-0/s/094320839486/scratchpad/txt/` (temporário). Se sumir, regenerar com `pdftotext -layout`.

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

## Bugs/pendências conhecidos
- Fases 0–1 nunca testadas no Foundry (pontos de risco: `formInput` com prose-mirror, arrastar e soltar nativo do ActorSheetV2).
- Pokédex: Shedinja e Arceus com parse incompleto; Gloom→Bellossom não detectado; 2 Moves de learnset sem definição (Thunderous Kick, Jungle Healing).
- Megas: alguns "choices" com lixo (ex.: Tatsugiri); Galar com bônus +3/+3 suspeito.
- Itens: algumas linhas com nome e efeito misturados (células com várias linhas); pesca com só 1 item.
- Alvo dos talentos (Treinador ou Pokémon) é ícone no livro: definir como "ambos".

## Próximo passo exato
Pacote pronto: `dist/pokemon-mundo-perfeito-0.2.0.zip` (23 MB, também em Download/). Próximo: o usuário instalar/testar no Foundry v13 e trazer os erros do console (F12). Commit/push só quando ele pedir.
