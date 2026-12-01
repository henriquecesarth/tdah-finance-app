# Tarefa 17 — Correções de Lógica dos Potes, Contraste WCAG AA e Layout Mobile (360px)

## Resumo

Esta tarefa corrige bugs de interpretação de progresso nos potes financeiros, elimina estados enganosos quando não há contas fixas ou metas cadastradas e resolve problemas visuais, de contraste e de sobreposição identificados em teste real no Android Chrome.

Todos os cálculos monetários e percentuais permanecem exclusivamente em centavos inteiros (`bigint`) e pontos-base (`10_000n = 100%`) no núcleo puro de domínio (`src/domain/`), sem aritmética de ponto flutuante.

---

## Causas Raiz e Correções Implementadas

### 1. Lógica de Domínio (Commit 1 — `33d57b6`)

1. **Pote Futuro tratado como gasto (`R$ 0,00 de R$ 240,00` exibindo barra vermelha cheia e `"100% utilizado — cuidado!"`)**
   - **Causa raiz:** `BucketCard.tsx` aplicava uma regra única de orçamento de gasto (`remaining = limit - spent`, `pct = spent / limit`, alerta vermelho acima de `85%`) para todos os potes exceto `tithe`. Além disso, `useHomeData.ts` lia apenas `monthlySpending.future` (`transactions`) e ignorava lançamentos de `future_contributions`.
   - **Correção:** Criado `src/domain/bucketProgress.ts` com `evaluateBucketProgress` separando explicitamente os modos:
     - `accumulation` (`future`): progresso = `guardado ÷ meta` via `calculateProgressBasisPoints` (em pontos-base `bigint`), exibindo `guardados de R$ X no mês`, mensagens neutras/positivas (`🌱 Comece no seu ritmo`, `🌱 X% da meta guardada`, `✨ Meta do mês alcançada!`), cor neutra/positiva (barra `var(--color-sage)` ao atingir 100%) e **nunca** alerta vermelho de gasto.
     - `spending` (`survival`, `free` e customizados): preserva o cálculo de restante e o alerta acima de `85%` (`progressBasisPoints > 8_500n`).
     - `allocation` (`tithe`): exibe o valor separado com gratidão, sem barra de perigo.
   - `useHomeData.ts` passou a carregar `fetchFutureContributions()` e calcular o aporte líquido do mês em centavos via `calculateMonthlyFutureSavedCents` (com fallback para `monthlySpending.future` quando não há aportes no mês em `future_contributions`).

2. **Pote com meta `0` (ex.: Sobrevivência `"R$ 0,00 de R$ 0,00"`) exibindo barra cheia**
   - **Causa raiz:** `spent / 0` resultava em `NaN` ou `Infinity`, que virava `100%` com alerta vermelho em alguns cenários.
   - **Correção:** `calculateProgressBasisPoints(currentCents, targetCents)` retorna `0n` sempre que `targetCents <= 0n`. Quando `limitCents <= 0n`, `evaluateBucketProgress` retorna `isEmpty: true`, `barPercent: 0`, `tone: 'empty'` e convite contextual (`"Cadastre suas contas fixas em Ajustes"` para Sobrevivência, `"Defina sua meta de reserva em Ajustes"` para Futuro, `"Ajuste sua renda e contas em Ajustes"` para Livre). Tocar em um pote vazio na Home leva diretamente à aba `Ajustes`.

3. **Banner do escudo exibindo `"100% pagas"` com zero contas fixas**
   - **Causa raiz:** `calculateBreathingDays` comparava `monthlyIncome >= totalSurvivalExpenses` (sempre verdadeiro quando `totalSurvivalExpenses === 0`) e usava divisão em ponto flutuante fora de `financialCore.ts`.
   - **Correção:** Adicionado `calculateBreathingRoomCents` em `src/domain/financialCore.ts` usando apenas `MoneyCents` (`bigint`). Quando `survivalCents <= 0n`, retorna `status: 'no_fixed_expenses'` e `hasFixedExpenses: false`, fazendo `BreathingRoomCard.tsx` exibir o convite `"🏡 Cadastre suas contas fixas para ativar seu escudo do mês"` com botão `"Cadastrar contas fixas →"` para `Ajustes`.

---

### 2. Visual, Responsividade e Contraste WCAG AA (Commit 2 — `be84573`)

4. **Folga inferior para `BottomNav + VoiceFAB + safe-area`**
   - **Causa raiz:** `App.tsx` aplicava `pb-36` (`144px` fixos sem `env(safe-area-inset-bottom)`), ficando abaixo da altura somada de `BottomNav` + halo do `VoiceFAB`, cobrindo itens inferiores de Ajustes (como campos de pote e `"Efeitos Sonoros"`), e não havia `scroll-padding-bottom` ao focar inputs.
   - **Correção:** Definidas as variáveis `--bottom-nav-height`, `--voice-fab-height` e `--app-bottom-clearance` em `src/index.css`, aplicado `scroll-padding-bottom: var(--app-bottom-clearance)` em `html` e a classe utilitária `.pb-app-shell` no `<main>` de `App.tsx` (padronizando Home, Histórico, Quarentena, Ajustes e Pote Futuro).

5. **Cards de prévia de tema auto-contidos em `SettingsScreen.tsx`**
   - **Causa raiz:** O card `Cottagecore` herdava `bg-theme-surface` (escuro quando no tema Dark Cozy) com texto fixo `#3A322C`, e o card `Dark Cozy` usava `bg-[#2A2521]/60` translúcido sobre fundo claro.
   - **Correção:** Cada card passou a renderizar diretamente a partir da sua própria paleta (`THEMES.cottagecore` e `THEMES['dark-cozy']`) com superfícies 100% opacas e tokens próprios de título, descrição e swatches.

6. **Banner do escudo, Quarentena e aliases semânticos no tema escuro**
   - **Causa raiz:** `BreathingRoomCard.tsx` tinha `style={{ background: '#F7F4EB' }}` fixo (crème sobre texto claro `#F3EFE6` no Dark Cozy) e `QuarantineCard.tsx` usava `rgba(255,255,255,0.6)`. Além disso, classes como `border-theme-border`, `bg-theme-bg`, `text-theme-sage-text`, `rounded-card`, `shadow-card` e `accent-theme-sage` eram usadas nos componentes sem estarem declaradas no `@layer utilities` do `src/index.css`.
   - **Correção:** `BreathingRoomCard` passou a usar `bg-theme-surface border-theme shadow-theme-card`; `QuarantineCard` passou a usar `var(--color-surface)` e `--color-terra-text`; todas as classes utilitárias faltantes foram declaradas em `src/index.css`.

7. **Formulário de conta fixa estourando a largura em 360px**
   - **Causa raiz:** Descrição (`flex-1`), select (`w-28`), valor (`w-24`) e botão `+` na mesma linha horizontal ultrapassavam ~`280px` úteis em telas de `360px`.
   - **Correção:** Campo de descrição em largura total (`w-full min-w-0`) acima de uma segunda linha em grid responsivo (`grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]`) para categoria, valor e botão `+`.

8. **Slider de poupança, botão `"Limpeza de Primavera"` e `<meta name="theme-color">`**
   - Slider de `"Meta de Poupança"` e checkbox de dízimo agora recebem `--color-sage` (`accent-theme-sage` + `style={{ accentColor: 'var(--color-sage)' }}`).
   - Botão `"Limpeza de Primavera"` ganhou padding horizontal/vertical confortável (`px-4 py-3.5`) e quebra de linha segura (`whitespace-normal break-words leading-snug`).
   - Botão `"Recomeçar do Zero"` trocou o fundo `#DDA15E` + texto branco (`2.25:1`) por tokens do tema com contraste AA.
   - `src/hooks/useTheme.ts` atualiza dinamicamente `<meta name="theme-color">` (`#FDFDF9` no Cottagecore; `#1E1B18` no Dark Cozy) e `color-scheme` no `<html>`; `index.html` inicializa `#FDFDF9`.

---

## Auditoria de Contraste WCAG AA (`>= 4.5:1`)

Verificada automaticamente por `tests/themeContrast.test.ts` em ambos os temas:

| Token | Cottagecore (Antes -> Depois) | Dark Cozy (Antes -> Depois) | Par principal |
| :--- | :--- | :--- | :--- |
| `--color-text-secondary` | `#7A6F65` -> `#685D54` | `#B0A696` -> `#C2B8A8` | `>= 4.9:1` / `>= 7.5:1` em todas as superfícies |
| `--color-text-muted` | `#B0A89E` -> `#6E645B` | `#7A7063` -> `#A89E8E` | `>= 4.5:1` / `>= 5.1:1` em todas as superfícies |
| `--color-sage` / `--color-fab` | `#87A96B` -> `#5B7B44` | `#6B8E62` -> `#587A50` | Texto branco `#FFFFFF` com `4.81:1` / `4.87:1` |
| `--color-sage-text` | `#4A6B35` -> `#3F5D2C` | `#95C189` -> `#A3CE97` | `6.51:1` / `7.51:1` sobre `--color-sage-light` |
| `--color-terra-text` | `#8A5A2A` -> `#825324` | `#E59F78` -> `#EEAF8C` | `5.81:1` / `7.84:1` sobre `--color-terra-light` |
| `--color-gold-text` | `#7A5C1A` -> `#735616` | `#F2C896` | `6.27:1` / `8.90:1` sobre `--color-gold-light` |
| `--color-danger` | `#C0392B` -> `#B83225` | `#E55345` -> `#F07167` | `>= 5.22:1` / `>= 5.11:1` em todas as superfícies |

---

## Testes Executados

- `npm test` — `178` testes passando (`tests/bucketAndBreathing.test.ts`, `tests/themeContrast.test.ts` e suíte completa; `1` teste de integração local do Supabase pulado por ausência de `TEST_SUPABASE_*`).
- `npm run lint` — `0` erros e `0` warnings.
- `npm run build` — `tsc -b` + `vite build` + Workbox concluídos sem erros.

---

## Checklist Visual Manual (360px — Cottagecore & Dark Cozy)

Execute no Android Chrome ou DevTools em **360×800px** (com área segura simulada se possível) alternando entre os dois temas:

### Tema Cottagecore (Claro)
- [ ok ] **Home — Escudo sem contas fixas:** exibe convite para cadastrar contas fixas (nunca `"100% pagas"`) e tocar em `"Cadastrar contas fixas →"` abre `Ajustes`.
- [ ok ] **Home — Pote Futuro com R$ 0,00 / R$ 240,00:** barra em `0%`, cor dourada/neutra, texto `"R$ 0,00 guardados de R$ 240,00 no mês"` e rodapé `"🌱 Comece no seu ritmo"` (sem alerta vermelho).
- [ok ] **Home — Pote Sobrevivência com meta R$ 0,00:** mostra `"Sem meta"`, `"Cadastre suas contas fixas em Ajustes"`, barra em `0%`, sem barra cheia.
- [ok ] **Home — Card Quarentena (se houver item):** texto principal, valor e badge numérica totalmente legíveis.
- [ok ] **Ajustes — Cards de prévia de tema:** o card `Dark Cozy` aparece com fundo espresso escuro `#2A2521` opaco e texto claro `#F3EFE6` perfeitamente legível mesmo com o tema claro ativo.
- [ok ] **Ajustes — Slider, botão e formulário em 360px:** slider `"Meta de Poupança"` em verde sálvia; botão `"🧹 Limpeza de Primavera — revisar assinaturas"` com padding e quebra sem cortar texto; formulário `"Contas Fixas"` sem barra de rolagem horizontal (`overflow-x`).
- [ ok] **Todas as abas — Folga inferior:** rolar até o fim de `Home`, `Histórico`, `Quarentena` e `Ajustes` e confirmar que `BottomNav` e `VoiceFAB` não cobrem campos de pote, `"Efeitos Sonoros"`, nem `"Recomeçar do Zero 🌿"`.
- [ ok] **PWA / Chrome Status Bar:** `<meta name="theme-color">` em `#FDFDF9`.

### Tema Dark Cozy (Escuro)
- [ ok] **Ajustes — Cards de prévia de tema:** o card `Cottagecore` aparece com fundo creme claro `#FAF6F0` opaco e texto escuro `#3A322C` perfeitamente legível mesmo com o tema escuro ativo.
- [ok ] **Home — Banner do escudo:** fundo `#2A2521`, título em `#F3EFE6` e subtítulo em `#C2B8A8` com leitura confortável.
- [ok ] **Home — Card Quarentena e Potes:** nenhuma caixa branca estourada (`rgba(255,255,255,0.6)`); todos os rótulos, percentuais, valores e alertas em vermelho `#F07167` têm leitura clara sem esforço.
- [ ok] **Ajustes — Formulário e botões em 360px:** zero overflow horizontal no cadastro de conta fixa; `"Limpeza de Primavera"` e `"Recomeçar do Zero 🌿"` legíveis e proporcionais.
- [ ok] **Todas as abas — Folga inferior e foco de teclado:** focar `"Novo pote"` no fim de `"Seus potes"` mantém o input visível acima do `VoiceFAB`.
- [ ok] **PWA / Chrome Status Bar:** `<meta name="theme-color">` atualizado para `#1E1B18` imediatamente ao alternar o tema.
