<div align="center">

# ⚡ Pokémon Mundo Perfeito — Foundry VTT

**Sistema completo para jogar _Pokémon Mundo Perfeito RPG_ no Foundry Virtual Tabletop**

![Foundry v13](https://img.shields.io/badge/Foundry-v13-orange?style=for-the-badge)
![Pronto para v14](https://img.shields.io/badge/preparado%20para-v14-lightgrey?style=for-the-badge)
![Versão](https://img.shields.io/badge/vers%C3%A3o-0.2.0-blue?style=for-the-badge)
![Idioma](https://img.shields.io/badge/idioma-pt--BR-green?style=for-the-badge)

Fichas de Treinador e Pokémon • Pokédex com 1149 espécies e arte oficial • Moves automatizados no chat •
Condições, estágios e tipos • Mega, Z-Moves, Dynamax e Terastalização • Ferramentas para o Mestre

</div>

---

## 📑 Sumário

- [Instalação](#-instalação)
- [Primeiros passos](#-primeiros-passos)
- [Fichas](#-fichas)
- [Compêndios](#-compêndios)
- [Moves no chat](#-moves-no-chat)
- [Combate e condições](#️-combate-e-condições)
- [Mecânicas especiais](#-mecânicas-especiais)
- [Ferramentas do Mestre](#-ferramentas-do-mestre)
- [Configurações](#️-configurações)
- [Atalhos](#️-atalhos)
- [Macros e API](#-macros-e-api)
- [Interpretações de regras](#-interpretações-de-regras)
- [Desenvolvimento](#️-desenvolvimento)
- [Créditos e licença](#-créditos-e-licença)

---

## 📦 Instalação

1. No Foundry, abra **Configuração → Sistemas de Jogo → Instalar Sistema**.
2. Cole esta URL no campo **URL do Manifesto** e clique em **Instalar**:

   ```
   https://github.com/WanderlanLima/Pokemon-Mundo-Perfeito/releases/latest/download/system.json
   ```

3. Crie um mundo escolhendo o sistema **Pokémon Mundo Perfeito**.

Quando sair uma versão nova, o Foundry mostra o botão **Atualizar** na lista de sistemas.

> [!NOTE]
> Requer **Foundry VTT v13**. O código usa apenas APIs modernas (ApplicationV2, DataModels) e isola o que muda entre versões em `src/helpers/compat.mjs`, para facilitar a migração ao v14.

---

## 🚀 Primeiros passos

| Quero… | Como fazer |
|---|---|
| **Criar um Treinador** | Aba **Atores** → botão **Criar Treinador**. Escolha Região, Origem, Especialização e Pokémon inicial; o ₽ inicial é rolado para você. |
| **Criar um Pokémon** | Abra a **Pokédex** (compêndio), abra uma espécie e clique em **Criar Pokémon** — ou arraste a espécie para a ficha de um Pokémon vazio. |
| **Pokémon selvagem na cena** | Arraste uma espécie da Pokédex direto para o mapa. Nível, natureza, gênero, shiny e Moves são gerados. |
| **Dar um Pokémon a um Treinador** | Arraste o Pokémon para a aba **Equipe** do Treinador. |
| **Usar um Move** | Selecione os alvos (tecla T) e clique no Move na ficha do Pokémon. O resto acontece no chat. |
| **Capturar** | Na aba **Equipe** do Treinador, com o Pokémon selvagem como alvo, clique em **Lançar Pokébola**. |

---

## 📋 Fichas

### 🧢 Treinador
- Atributos, resistências e as 18 perícias (não treinado / proficiente / especialista).
- CA, iniciativa, deslocamento, PV, Dados de Vida e testes contra a morte.
- Inspiração, **Pokéslots** e **Controle de SR** pela tabela de progressão.
- Estilo de vida, inventário por categoria, Pokédólares, insígnias e fitas, biografia.
- Aba **Equipe**: Pokémon da equipe e do PC/Box, cura no Centro Pokémon, captura, pesca, reprodução e incubação de ovos.
- Descanso curto e longo com Dados de Vida.

### 🐾 Pokémon
- Espécie, tipos e **Tera Tipo**, nível e XP, natureza, lealdade, gênero e shiny.
- Atributos calculados (**base + EV + natureza**), perícias e resistências.
- PV e CA automáticos, com bônus de lealdade.
- **Estágios de −6 a +6** (clique para subir, clique direito para descer).
- **Condições com um clique**, respeitando imunidades de tipo.
- Tabela de **fraquezas e resistências**.
- Moves (até 4 aprendidos), habilidades passivas, talentos e item segurado.
- Botões para **Mega Evoluir**, **Dynamax/Gigantamax**, **Terastalizar**, **Subir de nível** e **Evoluir**.

> [!TIP]
> Solte uma espécie da Pokédex na ficha de um Pokémon para aplicar tipos, atributos, PV, CA, deslocamento, sentidos, perícias, habilidades e arte de uma vez.

---

## 📚 Compêndios

Todo o conteúdo dos livros já vem pronto para arrastar e soltar:

| Compêndio | Conteúdo |
|---|---|
| 📖 **Pokédex** | 1149 espécies e formas, com arte oficial |
| 💎 **Mega Evoluções** | 92 Megas |
| ⚔️ **Moves** | 834 Moves |
| ✨ **Z-Moves e Max Moves** | 54 Moves especiais |
| 🧬 **Habilidades Passivas** | 322 habilidades |
| 🎒 **Itens** | 464 itens |
| 💿 **TMs** | 321 TMs |
| 🎓 **Classes de Treinador** e **Habilidades de Classe** | 12 classes, 48 habilidades |
| 🔥 **Especializações** | 18 especializações |
| 🗺️ **Regiões** e **Origens** | 7 regiões, 7 origens |
| ⭐ **Talentos** | 33 talentos |
| 📜 **Livros de Regras** | 8 jornais com as regras |
| 🎲 **Tabelas de Rolagem** | Metronome, Naturezas, Shiny, Clima (2 estações) |

---

## 💬 Moves no chat

Ao usar um Move, o sistema verifica **PP**, **obediência** (lealdade) e **paralisia, confusão e encanto**, depois manda um card no chat com botões:

| Botão | O que faz |
|---|---|
| 🎯 **Ataque** | Rola contra a CA de **cada alvo**, com a Margem de Crítico do atacante. |
| 🛡️ **Testes dos alvos** | Cada alvo rola a resistência contra a CD do Move. |
| 💥 **Dano** | Calcula o dano **por alvo**: STAB, crítico, Pontos de Amplificação e Redução, estágios, queimadura, clima, Tera e **efetividade de tipo**. |
| ❤️ **Aplicar** | Aplica dano, metade, ou cura nos alvos. |
| 📈 **Estágios** | Aplica as mudanças de estágio do Move. |
| 🌀 **Condições** | Aplica as condições, respeitando imunidade de tipo, status não-volátil único e período de carência. |
| 📐 **Área** | Posiciona o modelo de área no mapa. |

**Z-Moves** e **Max Moves** pedem o Move base e convertem os dados pela tabela do livro.

---

## ⚔️ Combate e condições

| Momento | Automação |
|---|---|
| **Início do turno** | Teste para descongelar. |
| **Fim do turno** | Dano de Queimado, Envenenado e Gravemente Envenenado; teste para acordar; contagem de Sonolento e Confusão; duração do Dynamax (3 turnos); fim do período de carência. |
| **0 PV** | O Pokémon desmaia automaticamente. |
| **Fim do combate** | Status voláteis acabam, Gravemente Envenenado vira Envenenado, estágios zeram, Mega, Dynamax e Tera terminam. |
| **Testes** | Desvantagem automática: Dormindo (resistências), Paralisado (DES), Envenenado (perícias e CON). |

O sistema traz **28 condições** com ícones, incluindo as do livro (Sonolento, Encantado, Carência…) e as gerais (Atordoado, Petrificado, Sangrando…).

---

## ✨ Mecânicas especiais

- 💎 **Mega Evolução** — aplica os bônus como Efeito Ativo, adiciona a habilidade da Mega, troca a arte e avisa se a Mega Pedra não estiver equipada.
- 🔷 **Z-Moves** — limite de 2 por descanso longo e 1 por combate.
- 🔴 **Dynamax / Gigantamax** — multiplica os PV (3 opções do livro), dura 3 turnos e dobra o token.
- 💠 **Terastalização** — 1 vez por descanso longo; a defesa passa a usar só o Tera Tipo e o ataque ganha bônus de STAB.
- 🌦️ **Clima** — favorece tipos e dá desvantagem a ataques à distância em granizo e tempestade de areia (opcional).

---

## 🧰 Ferramentas do Mestre

Botões no topo da aba **Atores**:

| Ferramenta | Função |
|---|---|
| 👤 **Criar Treinador** | Assistente de criação. |
| 🎲 **Gerar encontro** | Filtra por tipos, SR, nível e quantidade; pode colocar tokens escondidos na cena. |
| ⭐ **Distribuir XP** | Calcula o XP por SR e nível e reparte entre os Pokémon. |
| 🎣 **Pescar** | CD por local e vara, puxadas e tempo de pesca. |
| ☀️ **Clima** | Rola pela estação ou define o clima atual. |

Também há assistentes para **subir de nível** (PV, EV, talentos, novos Moves e evolução), **evoluir** (+2 × nível de PV), **capturar** (1d20 + 2 × Proficiência + Pokébola contra a CD, com vantagem por status) e **reprodução e ovos**.

---

## ⚙️ Configurações

Em **Configurar Definições → Sistema**, **cada automação pode ser desligada**. Entre as opções:

- CD dos Moves: regra geral (8 + Prof + MOVE) ou o valor escrito no Move.
- STAB: conta como Ponto de Amplificação ou rola duas vezes à parte.
- Fonte da proficiência do Pokémon.
- PV do Dynamax: dobro, pelo nível do Treinador, pelo nível de Dynamax, ou metade do dano.
- Aplicar dano automaticamente, gastar PP, testes de lealdade, efeitos de turno, desmaio, carência, área, CD de captura (e se ela é mostrada aos jogadores), clima.

---

## ⌨️ Atalhos

| Tecla ao clicar | Efeito |
|---|---|
| **Shift** | Pula o diálogo da rolagem |
| **Alt** | Vantagem |
| **Ctrl** | Desvantagem |
| **Clique direito** num estágio | Diminui o estágio |
| **Shift** numa condição | Força a condição (ignora imunidades) |

---

## 🧪 Macros e API

Tudo fica disponível em `game.pmp`:

| Caminho | Conteúdo |
|---|---|
| `game.pmp.rules` | Regras puras (tipos, dano, estágios, captura, XP…) |
| `game.pmp.wizards` | Gerar Pokémon, subir de nível, evoluir, capturar, XP, criar Treinador |
| `game.pmp.tools` | Encontros, pesca, reprodução, clima |
| `game.pmp.forms` | Mega, Dynamax, Tera |
| `game.pmp.moves` | Fluxo dos Moves |

```js
// Efetividade de Fogo contra Grama/Aço
game.pmp.rules.effectiveness("fire", ["grass", "steel"]); // 4

// Gerar um Pikachu selvagem nível 5
const species = await fromUuid("Compendium.pokemon-mundo-perfeito.species.Item.<id>");
game.pmp.wizards.generatePokemon({ species, level: 5, wild: true });
```

---

## 📐 Interpretações de regras

Onde o livro deixa margem, o sistema segue estas escolhas (várias são configuráveis):

- **STAB** conta como 1 Ponto de Amplificação quando acumula com outros.
- **Crítico** dobra os dados antes da amplificação.
- **Dano da confusão**: ⌊nível/2⌋ (mínimo 2) + **modificador** de Força.
- **Tera** com Tera Tipo igual a um tipo original: +2 Pontos de Amplificação.
- **Clima** favorável: +1 Ponto de Amplificação.
- **Evolução**: mantém os PV anteriores e soma 2 × nível; o novo dado de vida vale dali em diante.
- Moves de **tipo variável** (Judgment, Natural Gift) ficam como Normal, com nota.

---

## 🛠️ Desenvolvimento

```bash
npm install              # ferramentas (só para compilar os compêndios)
npm test                 # testes das regras e validação dos compêndios
npm run check            # sintaxe, JSON, templates, i18n e imports
node tools/build-packs.mjs   # gera e compila os compêndios
```

| Pasta | Conteúdo |
|---|---|
| `src/rules` | Regras puras, sem Foundry, cobertas por testes |
| `src/data` | DataModels de atores e itens |
| `src/documents` | Ator, item e fluxo dos Moves |
| `src/applications` | Fichas (ApplicationV2), assistentes e ferramentas |
| `src/helpers` | Combate, formas de batalha, compatibilidade v13/v14 |
| `templates`, `styles`, `lang` | Interface e tradução |
| `packs`, `assets` | Compêndios compilados e artes |
| `tools` | Extração dos PDFs e geração dos compêndios |

### Publicar uma versão

1. Envie o código para o GitHub.
2. Em **Releases → Draft a new release**, crie a tag `vX.Y.Z` e publique.
3. O workflow roda os testes, preenche versão e URLs no `system.json` e anexa `system.json` e `system.zip` à release.

---

## 💛 Créditos e licença

- **Pokémon Mundo Perfeito RPG** é obra de **mix_master** e da comunidade **Pokémon 5e RPG Brasil**. O texto e as artes dos livros foram incluídos com autorização do autor.
- Pokémon é marca da Nintendo, Game Freak e The Pokémon Company. Este é um projeto de fã, sem fins lucrativos.
- O **código** deste sistema é licenciado sob **MIT** (veja [LICENSE](LICENSE)). A licença não se aplica ao conteúdo dos livros nem às artes.

<div align="center">

Feito com ❤️ para mesas de Pokémon Mundo Perfeito

</div>
