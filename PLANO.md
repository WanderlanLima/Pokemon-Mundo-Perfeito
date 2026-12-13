# Pokémon Mundo Perfeito — Sistema para Foundry VTT (v13 / v14)

Plano mestre de desenvolvimento. Baseado na leitura dos 7 PDFs em
`/storage/emulated/0/Download/Mundo Perfeito Pokemon`.

---

## 0. O que o material contém (diagnóstico)

| Livro | Páginas | Conteúdo que vira dado/código no Foundry |
|---|---|---|
| Livro de Regras | 242 | Regras centrais (d20, 6 atributos, 18 perícias, CA, PV/Dado de Vida, proficiência, morte), criação de Treinador, Especializações, Regiões de Origem (Kanto, Johto, Alola, Unova…), Origens de Jornada, Classes de Treinador (Treinador Ás, Mestre de Batalha, Mentor, Pokéchef, Criador, Pesquisador, Colecionador…), XP, captura, natureza, lealdade, vínculo, evolução, ovos/reprodução, combate (ações de Treinador + Pokémon), tabela de tipos, ordem de dano e **Pontos de Amplificação/Redução**, condições (não voláteis, voláteis, período de carência), **estágios de status (−6 a +6)**, talentos, itens (pokébolas, berries, held items, TMs, vitaminas, hortelãs, fósseis…), pesca, **~600 Moves**, **lista de Habilidades Passivas**, tabela do Metronome, XP por SR, regras opcionais (Alpha, Totem, batalha rápida, encontros, contragolpe) |
| Livro dos Pokémon | 595 | **1025 espécies** (#0001–#1025) com bloco: tipo, SR, tamanho, nível mínimo, grupos de ovo, gênero, estágio evolutivo, CA, PV, dado de vida, deslocamentos, atributos, perícias, habilidade passiva/oculta, evolução, moves por nível, TMs, Egg Moves, defesas de tipo |
| Geração 8 | 35 | Galar, **Dynamax/Gigantamax, Max Raids**, ~75 Moves, habilidades, itens, métodos de evolução |
| Geração 9 | 42 | Paldea, **Terastal**, ~57 Moves, habilidades, itens |
| Mega Evoluções | 51 | Regras de Mega, Pedra-Chave/Mega Pedras, lista de Megas (blocos), habilidades, tabela rápida |
| Z-Moves | 12 | Z-Moves gerais, de status e exclusivos; limites de uso; Bracelete-Z / Cristais-Z |
| Ficha de Treinador | 2 | Layout de referência da ficha (pág. 1: dados/atributos/perícias/habilidades/talentos; pág. 2: inventário, Pokédólares, insígnias/fitas) |

Observações técnicas importantes descobertas:
- O sistema é um **derivado de D&D 5e**, o que facilita muito: conceitos de Foundry/5e se encaixam bem.
- Fórmulas centrais confirmadas: `BA = MOVE + Prof`, `BD = MOVE`, `CD = 8 + Prof + MOVE`; STAB = rolar o dano duas vezes e manter o maior; dados dos Moves sobem nos níveis 5/10/17; Pokémon ganha EV nos níveis pares (máx. 4 por atributo), talento em 4/8/12/16/20; Treinador tem Pokéslots e **SR máximo controlável** que sobe nos níveis 3, 6, 8, 11, 14, 17.
- Os PDFs são em **duas colunas** → a extração precisa ser feita por coluna (por coordenadas), não com o texto corrido.
- As **tabelas de tipo são imagens** → transcrição manual (é só 18×18, rápido).
- O texto dos Moves tem formato muito regular (Tipo / Poder do Move / Tempo de Execução / PP / Duração / Alcance / Descrição / Níveis Superiores) → dá para parsear com alta precisão.

---

## 1. Visão do produto

Um sistema Foundry **completo e automatizado, mas sempre com o Mestre no controle**:

1. **Fichas**: Treinador, Pokémon, NPC/Treinador rival, Pokémon selvagem — bonitas, fiéis à identidade visual da ficha oficial.
2. **Compêndios com todo o conteúdo dos livros**: Pokédex (1025 + Megas + formas regionais + Gigantamax), Moves, Habilidades Passivas, Talentos, Classes, Especializações, Regiões, Origens, Naturezas, Itens, TMs, Z-Moves, Max Moves, Condições, Tabelas de Rolagem.
3. **Motor de regras**: ataques, dano com efetividade de tipo, STAB, crítico, a ordem de dano em 9 passos e os Pontos de Amplificação, estágios de status, condições com efeitos automáticos, PP, descansos, morte.
4. **Fluxos guiados (wizards)**: criação de Treinador, gerar Pokémon a partir da espécie, subir de nível (Treinador e Pokémon), evolução, captura, chocar ovo, pesca, encontro selvagem.
5. **Mecânicas especiais**: Mega Evolução, Z-Moves, Dynamax/Gigantamax e Max Raids, Terastal, Alpha, Totem, Lendários/Chefes.
6. **Ferramentas do Mestre**: gerador de encontros, calculadora de XP, painel de equipe dos jogadores, clima/terreno da cena, Centro Pokémon com um clique, PC/Box.

---

## 2. Decisões de arquitetura

| Tema | Decisão | Motivo |
|---|---|---|
| Compatibilidade | `minimum: 13`, `verified: 14` | v13 introduziu as APIs modernas; v14 mantém a mesma base. Nada de API legada (AppV1, globals não-namespaced) que será removida. |
| Dados | `TypeDataModel` para cada tipo de Actor/Item | Validação, valores derivados em `prepareDerivedData`, migrações limpas. |
| Interface | `ApplicationV2` + `HandlebarsApplicationMixin` (`ActorSheetV2`, `ItemSheetV2`), abas, PARTS | Padrão do v13+, sem deprecações. |
| Linguagem | JavaScript ESM + JSDoc (TypeScript opcional depois) | Menos atrito com tipagens do Foundry que mudam entre versões. |
| Build | Vite (JS/CSS) + `@foundryvtt/foundryvtt-cli` (compilar packs JSON → LevelDB) | Fonte dos compêndios fica em JSON versionável no git. |
| Lógica de regras | Módulo `rules/` **puro, sem Foundry** (tipos, dano, XP, EV, captura…) | Testável com Vitest fora do Foundry; é onde ficam os bugs caros. |
| Efeitos | Active Effects + `statuses` customizados para condições e estágios | Integra com tokens, tracker e módulos (DAE, Token Magic etc.). |
| Idioma | `pt-BR` principal, todo texto via `lang/pt-BR.json`; `en` opcional | Livros em português; facilita tradução futura. |
| Estilo | CSS com `@layer` do v13, variáveis por tema, cores por tipo | Visual da ficha oficial (azul/branco, ícones de atributo). |

### 2.1 Estrutura do repositório

```
pokemon-mundo-perfeito-foundry/
├── system.json
├── src/
│   ├── pmp.mjs                    # entrypoint (hooks init/setup/ready)
│   ├── config.mjs                 # CONFIG.PMP: tipos, perícias, condições, naturezas…
│   ├── rules/                     # lógica pura testável (sem Foundry)
│   │   ├── types-chart.mjs  damage.mjs  amplification.mjs  stages.mjs
│   │   ├── xp.mjs  ev.mjs  capture.mjs  loyalty.mjs  breeding.mjs
│   ├── data/                      # TypeDataModels
│   │   ├── actor/  trainer.mjs pokemon.mjs npc.mjs
│   │   └── item/   move.mjs ability.mjs feat.mjs class.mjs specialization.mjs
│   │               region.mjs origin.mjs nature.mjs species.mjs gear.mjs …
│   ├── documents/                 # extensões de Actor, Item, ChatMessage, Combat, ActiveEffect
│   ├── applications/
│   │   ├── sheets/  (trainer, pokemon, npc, item sheets)
│   │   ├── wizards/ (criação, level-up, evolução, captura, ovo, pesca)
│   │   └── gm/      (encontros, XP, painel da equipe, clima)
│   ├── dice/                      # rolagens customizadas (STAB, amplificação)
│   ├── chat/                      # cards de Move com botões
│   ├── combat/                    # tracker, Treinador+Pokémon, trocas
│   └── migration/
├── templates/  styles/  lang/  assets/ (ícones de tipo, condições, UI)
├── packs-src/                     # JSON fonte dos compêndios (gerado + revisado)
├── tools/extract/                 # pipeline PDF → JSON
└── tests/
```

---

## 3. Modelo de dados

### 3.1 Actors

**`trainer` (Treinador / jogador)**
- Atributos (6) com valor/mod, testes de resistência com proficiência, 18 perícias (proficiente/especialista), bônus de proficiência por nível, CA, iniciativa, deslocamento, PV atual/máx/temporário, Dados de Vida, salvaguardas contra a morte, inspiração, percepção passiva.
- Nível e XP (tabela do Treinador), **Pokéslots** e **SR máximo controlável** (derivados da tabela de progressão).
- Links: Classe, Especializações (slots), Região de Origem, Origem de Jornada, Talentos (níveis 4/8/12/16/19), habilidades com usos (atual/máx/recarga curto/longo).
- **Equipe**: lista de UUIDs de Actors Pokémon (respeitando Pokéslots) + **PC/Box** (o restante).
- Inventário com Pokédólares (₽), insígnias/fitas/conquistas, **Pokédex pessoal** (vistos/capturados por espécie).
- Itens-chave que habilitam mecânicas: Pedra-Chave, Bracelete-Z, Dynamax Band, Tera Orb.

**`pokemon`**
- Espécie (referência ao item `species`), apelido, nível, XP, gênero, **shiny**, natureza, habilidade passiva (normal/oculta), tipos (1–2, + Tera Type), SR, tamanho.
- Atributos base + **EV distribuídos** (máx. 4 por atributo, redistribuição para capturados em nível alto), modificador de natureza, valores finais derivados.
- PV (dado de vida, ganho por nível retroativo com CON), CA, deslocamentos (caminhada, voo, natação, escavação…), perícias, sentidos.
- **Moves aprendidos (máx. 4, +talento Move Extra)** com PP atual/máx; Struggle automático.
- Estágios de status: Ataque, Defesa, At. Especial, Def. Especial, Velocidade, Precisão, Evasão, Crítico (−6…+6).
- Condição não-volátil (uma), voláteis (várias), períodos de carência.
- **Lealdade** (níveis; forçado a "Desleal" se SR > controle do Treinador), **Vínculo**, Treinador dono, item segurado.
- Defesas de tipo **calculadas automaticamente** a partir dos tipos (+ habilidades como Levitate).
- Estado especial: Mega, Dynamax/Gigantamax, Terastalizado, Alpha, Totem.

**`npc`** — Treinadores rivais/líderes de ginásio (mesmo modelo do treinador, ficha simplificada) e humanos genéricos.

### 3.2 Items

| Tipo | Campos principais |
|---|---|
| `species` | Nº dex, tipos, SR, tamanho, nível mínimo, grupos de ovo, gênero %, estágio evolutivo, CA, PV, dado de vida, deslocamentos, atributos, perícias, habilidades (normal/oculta), **learnset por nível** (UUIDs de Moves), TMs, Egg Moves, **evoluções** (alvo, nível/item/condição), formas (regional/Mega/Gmax), descrição, imagem/token |
| `move` | tipo, categoria (dano/status), Poder do Move (lista de atributos — usa o maior), tempo de execução (ação/bônus/reação/…), PP, duração, concentração, alcance, área (cone/linha/círculo/raio), alvos, **ataque vs CA ou teste de resistência (atributo + CD base)**, fórmula de dano por faixa de nível (1/5/10/17), efeitos secundários (condição, estágios, chance em natural X–20), flags (ignora Protect/Substitute, contato, som…), descrição |
| `ability` | Habilidade passiva: descrição + **efeitos automatizáveis** (Active Effects, gatilhos: <1/3 PV, clima, entrada em campo…) |
| `feat` | Talentos de Treinador e de Pokémon, pré-requisitos |
| `trainerClass` | Classe de Treinador, recursos por nível, usos |
| `specialization`, `region`, `origin` | Benefícios, perícias, recursos |
| `nature` | +/− atributo |
| `gear` (subtipos) | equipamento, pacote, vestimenta, restaurador/medicamento, **pokébola** (bônus de captura e condições), item-X, tesouro, fóssil, item evolutivo, **berry** (gatilho + efeito), **held item**, item-chave, vitamina, hortelã, TM (move ligado, usos), Mega Pedra, Cristal-Z |
| `zmove` / `maxmove` | Z-Moves (geral/status/exclusivo) e Max/G-Max Moves |

### 3.3 Condições
Todas as condições do livro registradas em `CONFIG.statusEffects` com ícone próprio:
- **Humanos e Pokémon**: Agarrado, Amedrontado, Atordoado, Caído, Cego, Enfeitiçado, Inconsciente, Invisível, Surdo, Exaustão…
- **Status não-voláteis** (exclusivos entre si): Queimado, Congelado, Paralisado, Envenenado, Gravemente Envenenado, Adormecido.
- **Voláteis**: Confuso, Recuo (flinch), Apaixonado, Preso/Bind, Leech Seed, Amaldiçoado, Taunt, Encore…
- **Período de carência** (imunidade temporária após curar um status).
- Cada uma com automação: dano no fim do turno, desvantagem, perda de ação, teste para sair, duração em rodadas.

---

## 4. Motor de regras (o coração)

1. **Tabela de tipos 18×18** + regras de imunidade fora de Moves (Fantasma imune a dano não-Move, imunidade ao próprio tipo ambiental).
2. **Pipeline de dano em 9 passos** exatamente como o livro: dano base → passivas → crítico (dobra dados) → efeitos do Move → itens → estágios do atacante → condições (ex.: Queimado metade corpo a corpo) → estágios do alvo → efetividade do alvo.
3. **Pontos de Amplificação/Redução**: somar pontos de todas as fontes e converter (0,5 = metade da prof.; 1 = rerolar e manter maior; 2 = +1 dado a cada 2 dados + ¼ do dado restante; …). Implementado como **modificador de rolagem customizado** para aparecer correto no chat (ex.: `3d6` vira `{3d6,3d6}kh` para STAB).
4. **Escala de dano por nível** (1/5/10/17) lida do Move, escolhida pelo nível do Pokémon.
5. **Estágios de status** com tabela do livro + regras opcionais de acúmulo (configurável).
6. **Ataque**: d20 + BA vs CA (ou teste de resistência vs CD), vantagem/desvantagem, crítico, efeitos em "natural 19–20".
7. **PP**, Struggle, descanso curto/longo, Centro Pokémon, Poções/Éter.
8. **Clima e Terreno** como estado da cena (Sol, Chuva, Areia, Granizo/Neve, Terrenos) que modifica Moves e habilidades.
9. **Tudo com "Mestre decide"**: cada automação tem configuração (automático / perguntar / manual).

### 4.1 Card de Move no chat
Ao usar um Move: card com tipo (cor), PP gasto, alcance/área, botões **[Atacar] [Dano] [Aplicar dano ×efetividade] [Teste de resistência] [Aplicar condição] [Aplicar estágios]**, template de área automático no canvas, alvos selecionados com resultado de acerto/erro por alvo.

---

## 5. Combate

- Iniciativa de Treinador e de cada Pokémon em campo (conforme livro), com o tracker exibindo o Pokémon ativo junto ao seu Treinador.
- **Recolher/Liberar Pokémon**: botão na ficha/HUD do token — guarda o token, coloca outro em campo a até X metros, consome a ação correta, dispara efeitos de entrada (Intimidate, Toxic Spikes, Stealth Rock…).
- Ações do Treinador (itens, ordens, captura, ataques próprios) e economia de ações (ação, bônus, movimento, reação).
- Fim de turno/rodada: dano de status, durações, clima, berries com gatilho (<25% PV, super efetivo…).
- **Lealdade em combate**: Pokémon desleal pode desobedecer (rolagem automática).
- XP ao fim do combate: calculado por SR/nível do derrotado, distribuído só para quem agiu (1/5 em captura).

---

## 6. Fluxos guiados (wizards)

1. **Criação de Treinador**: atributos → especialização → região → origem → itens iniciais e ₽ (1000 + 100×4d4) → **Pokémon inicial** (filtro: não evoluído, SR ≤ 1/2; escolhe natureza e habilidade não oculta).
2. **Gerar Pokémon** (de espécie + nível): aplica PV por nível, EV, talentos, Moves possíveis até o nível, natureza, gênero por %, chance de shiny, habilidade oculta opcional. Uso: arrastar uma espécie do compêndio para a cena ou para o painel de encontros.
3. **Level-up do Pokémon**: XP → níveis, PV retroativo, ponto de EV, talento, novos Moves (troca até 4), aumento de dano/proficiência; checa evolução.
4. **Evolução**: por nível, item, troca, amizade, condições especiais (Gen 8/9) — muda espécie, recalcula status, **PV aumentam em 2× nível**.
5. **Captura**: arremessar Pokébola (ataque), rolagem de captura com bônus da bola, PV, status, nível — resultado no chat; ao capturar, cria o Actor ligado ao Treinador e manda para equipe ou PC conforme Pokéslots.
6. **Level-up do Treinador**: tabela de progressão (ASI, classe, especialização, Pokéslot, SR de controle, habilidades de nível).
7. **Ovos**: criar ovo (grupos de ovo compatíveis), incubação com contador, chocar gerando Pokémon nível 1 com Egg Moves.
8. **Pesca**: minijogo do "Guia do Velho Pescador" (ferramenta → tempo → fisgar → puxar → captura).

---

## 7. Mecânicas especiais

| Mecânica | Implementação |
|---|---|
| Mega Evolução | Requer Pedra-Chave + Mega Pedra; troca temporária de bloco (dados da Mega), 1 por combate, reverte ao fim/recolher |
| Z-Moves | Requer Bracelete-Z + Cristal-Z do tipo; transforma Move escolhido; custa ação padrão+bônus do Pokémon + ação de movimento do Treinador; 1/combate, 2/descanso longo (recupera no curto a partir do 17º); alvo único para danosos |
| Dynamax/Gigantamax | Tamanho/token ampliado, PV aumentados, Moves → Max Moves, duração em rodadas; Max Raid como encontro especial |
| Terastal | Tera Type, STAB ajustado, troca de defesas de tipo, Tera Blast |
| Alpha / Totem / Lendários | Flags no Actor com modificadores e ações de chefe |
| Batalha rápida | Resolução simplificada opcional (setting) |

---

## 8. Pipeline de extração de conteúdo (PDF → JSON → Compêndio)

O maior volume de trabalho. Será automatizado e revisado em ciclos.

1. **Extração por coluna**: `pdftotext -bbox-layout` / recorte por coordenadas (`-x -y -W -H`) por página → texto em ordem de leitura correta. Imagens via `pdfimages` (artes de Pokémon para retrato/token).
2. **Parsers por entidade** (`tools/extract/`): Moves, Habilidades, Espécies, Itens (tabelas numeradas com preço), Talentos, Classes, Especializações, Regiões, Origens, TMs, Megas, Z-Moves, Max Moves, Gen 8/9.
3. **Validação** com schema (mesmos campos dos DataModels): campos faltantes, referências quebradas (Move citado numa espécie que não existe), números absurdos.
4. **Ligação de referências**: learnsets e TMs viram UUIDs de Compendium; evoluções viram links entre espécies.
5. **Relatório de revisão**: lista de entradas com baixa confiança para conferência manual.
6. **Transcrição manual** do que é imagem: tabelas de tipo, tabela de estágios, eventuais tabelas em figura.
7. **Automação de efeitos**: segunda passada que converte padrões frequentes do texto em efeitos estruturados ("o alvo fica Paralisado", "reduzidos em 1 estágio", "Em um resultado natural de 19 ou 20"). O que não for automatizável fica só como texto.
8. **Build**: `packs-src/*.json` → `fvtt package pack` → `packs/`.

Volume estimado: ~730 Moves, 1025+ espécies (+ formas e ~50 Megas), centenas de habilidades e itens, dezenas de talentos/classes/especializações.

---

## 9. Roadmap por fases

Cada fase termina com algo **jogável e testado no Foundry**.

### Fase 0 — Fundação (curta)
- Ambiente: Foundry v13 (e depois v14) rodando localmente, Node 22 LTS, git, Vite, ESLint, Vitest.
- `system.json`, entrypoint, i18n pt-BR, CONFIG base, CSS base com identidade visual.
- **Entregável**: sistema aparece no Foundry, cria mundo, Actor/Item vazios abrem.

### Fase 1 — Núcleo de regras e Treinador
- DataModel `trainer` completo, ficha V2 (aba Principal, Perícias, Habilidades/Talentos, Inventário, Equipe, Biografia).
- Rolagens: atributos, perícias, resistências, iniciativa, morte, descansos.
- Items: classe, especialização, região, origem, talento, gear básico.
- **Entregável**: criar e jogar um Treinador "na mão" como em 5e.

### Fase 2 — Pokémon e Moves
- DataModel `pokemon` e `move`, ficha do Pokémon (status, Moves com PP, defesas de tipo, estágios, lealdade).
- `rules/` com tabela de tipos, pipeline de dano, STAB, amplificação — **com testes unitários**.
- Card de Move no chat com ataque/dano/aplicação de dano e templates de área.
- **Entregável**: duas criaturas batalhando com Moves digitados manualmente.

### Fase 3 — Pipeline de dados (parte 1)
- Extração e importação de **Moves, Habilidades Passivas, Naturezas, Condições, Itens**.
- **Entregável**: compêndios de Moves/Habilidades/Itens completos e revisados.

### Fase 4 — Pokédex
- Extração das 1025 espécies, item `species`, ligação de learnsets/TMs/Egg Moves/evoluções, artes.
- Wizard **Gerar Pokémon** e arrastar espécie → Actor.
- **Entregável**: qualquer Pokémon do livro gerado em segundos em qualquer nível.

### Fase 5 — Condições, estágios e combate completo
- Todas as condições com automação, estágios, clima/terreno, gatilhos de berries/held items, habilidades passivas automatizadas mais comuns.
- Combat tracker Treinador+Pokémon, recolher/liberar, efeitos de entrada, desobediência por lealdade, XP pós-combate.
- **Entregável**: batalha completa com pouquíssima conta manual.

### Fase 6 — Progressão e vida de Treinador
- Wizards: criação de Treinador, level-up (Treinador e Pokémon), evolução, captura, PC/Box, Pokédex pessoal, Centro Pokémon, loja/Poké Mart.
- **Entregável**: campanha jogável do nível 1 ao 20.

### Fase 7 — Expansões
- Mega Evoluções, Z-Moves, Gen 8 (Dynamax/Gigantamax/Max Raids/Max Moves), Gen 9 (Terastal), itens e Moves desses livros.
- **Entregável**: todos os suplementos integrados.

### Fase 8 — Sistemas extras e ferramentas do Mestre
- Ovos e reprodução, pesca, Alpha/Totem/Lendários, batalha rápida, contragolpe, cobertura de aliado.
- Gerador de encontros selvagens (por SR/nível/região/bioma) com RollTables, calculadora de XP, painel da equipe, tabela Metronome.
- **Entregável**: kit completo de Mestre.

### Fase 9 — Polimento e qualidade
- Revisão visual (temas claro/escuro, cores por tipo, ícones), acessibilidade, performance com 1000+ entradas.
- Testes de regressão em v13 e v14, migrações de dados, documentação (manual do jogador e do mestre dentro do Foundry como Journal).
- Compêndio de Journal com as regras (resumidas/consultáveis) e links clicáveis para Moves/itens.
- **Entregável**: versão 1.0.

---

## 10. Qualidade e testes

- **Vitest** para `rules/` (efetividade, dano, amplificação, EV, XP, captura) com casos tirados de exemplos do próprio livro (ex.: Raichu ganhando 8 PV; EV redistribuído de captura nível 8).
- **Validação de packs** no build (schema + referências).
- **Testes manuais roteirizados** no Foundry por fase (checklist de batalha, criação, level-up).
- **Matriz de compatibilidade**: v13 estável e v14 estável a cada release.
- Migrações versionadas (`system.json` version + `migration/`) para nunca quebrar mundos existentes.

---

## 11. Riscos e cuidados

| Risco | Mitigação |
|---|---|
| Erros na extração dos PDFs (2 colunas, tabelas em imagem) | Extração por coordenadas, schema, relatório de revisão, conferência manual por amostragem |
| Escopo enorme | Fases entregam valor jogável; automação de habilidades raras fica como texto |
| Mudanças de API entre v13 e v14 | Só APIs modernas (AppV2, DataModels, namespaces `foundry.*`), CI testando nas duas |
| **Direitos autorais** | O sistema é obra de fã (criado por mix_master, não comercial) sobre propriedade da Nintendo/Game Freak. Para uso na sua mesa, ok. **Antes de publicar** o sistema com os compêndios (texto dos livros e artes), pedir autorização ao autor no Discord oficial; não distribuir artes oficiais em pacote público |
| Desempenho com 1025 espécies e 700+ Moves | Compêndios indexados com campos de busca, carregamento sob demanda |

---

## 12. Decisões tomadas (12/12/2026)

1. **Automação**: tudo automático, cada automação com opção de desligar em Configurações.
2. **Uso**: mesa própria. GitHub só para instalar via manifesto. O autor liberou o texto e as artes (12/12/2026): compêndios (`packs/`) e artes (`assets/`) vão no repositório e no pacote.
3. **Artes**: pastas oficiais de sprites/PNG do Drive citadas nos livros.
4. **Ambiente**: Foundry hospedado do usuário. **v13 é prioridade máxima**; código usa só APIs modernas e isola o que muda em `src/helpers/compat.mjs` para facilitar o v14.

## 13. Status

- [x] Fase 0 — Fundação
- [x] Fase 1 — Treinador
- [x] Fase 2 — Pokémon e Moves (ficha, Move no chat, tipos, dano, estágios)
- [x] Fase 3/4 — Extração e compêndios (Pokédex com arte, Moves, Habilidades, Itens, TMs, Classes, Talentos, Regras, Tabelas)
- [x] Fase 5 — Condições automáticas, carência, desmaio, clima
- [x] Fase 6 — Assistentes (Treinador, gerar Pokémon, nível, evolução, captura), equipe e PC
- [x] Fase 7 — Mega, Z-Moves, Dynamax/Gigantamax/Max Moves, Terastalização
- [x] Fase 8 — Ovos, pesca, encontros, XP
- [x] Fase 9 — Testes (regras + validação dos packs), check de imports, documentação, pacote 0.2.0
- [ ] **Teste real no Foundry v13** (ninguém abriu o sistema num Foundry ainda)
