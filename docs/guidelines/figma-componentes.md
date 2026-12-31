# Componentes do Figma na web

Este documento liga os componentes do arquivo do Figma aos componentes Angular do projeto. Complementa o [`AURORA_DESIGN.md`](../../AURORA_DESIGN.md) e o [`styling-guidelines.md`](../../styling-guidelines.md).

- **Arquivo:** [Gatuno no Figma](https://www.figma.com/design/QlUrvomONqwfefHCwTg0Hh/Gatuno). Os componentes ficam na página [02 · Componentes](https://www.figma.com/design/QlUrvomONqwfefHCwTg0Hh/Gatuno?node-id=857-6123); os ícones, na página "01 · Padronizações".
- **Fonte dos nomes:** o [`DESIGN.md`](https://github.com/gatuno-manga/app/blob/main/DESIGN.md#naming-scheme) do repositório do app define o esquema. Nomes sem prefixo em issues e PRs antigos se traduzem pela [lista de renomeação](https://github.com/gatuno-manga/app/blob/main/DESIGN.md#rename-list-old-to-new).

## Grupos

| Grupo | Quem usa | Na web |
|---|---|---|
| `Core` | Web e app | Usar |
| `Web` | Só a web | Usar |
| `App` | Só o app | Não usar |

**Regra:** as páginas da web usam só componentes `Core` e `Web`. Se uma tela da web precisar de um componente genérico que hoje é `App`, ele é renomeado para `Core` no Figma primeiro (o ID do nó não muda).

**Componentes `Core` são compartilhados com o app Flutter.** Uma mudança visual em um deles afeta os dois clientes e passa primeiro pelo arquivo do Figma, depois pelo código.

## Esquema de nomes

Todo componente se chama `<Platform>/<Tier>/<Group>/<Name>`, por exemplo `Web/Organism/Shell web/Header`. Alguns não têm grupo, como `Core/Atom/Botão`.

- **Platform:** `Core`, `Web` ou `App`, decidido pelas telas que usam o componente.
- **Tier:** `Atom`, `Molecule`, `Organism` ou `Template`, as mesmas camadas do Atomic Design de `src/app/shared/ui/`.
- **Group/Name:** em português.
- **Propriedades e variantes:** em inglês (`State`, `Variant`, `Platform`, `Label`). Os textos que o leitor vê continuam em português.

## Mapeamento

O mapeamento é por papel: foi feito pelos nomes e descrições do `DESIGN.md` e pelo código atual, sem comparar o desenho de cada componente. A coluna "Código" diz como o papel existe na web:

- **Próprio:** há um componente Angular para ele.
- **Trecho:** é parte do template de um componente maior, sem componente reutilizável.
- **Lacuna:** não há correspondente.

Os caminhos são relativos a `src/app/`.

### Core · Atoms

| Componente no Figma | Código | Arquivo | Observação |
|---|---|---|---|
| `Core/Atom/Botão` | Próprio | [`shared/ui/atoms/inputs/button/button.component.ts`](../../src/app/shared/ui/atoms/inputs/button/button.component.ts) | `app-button` |
| `Core/Atom/Botão ícone` | Próprio | [`shared/ui/atoms/icon-button/icon-button.component.ts`](../../src/app/shared/ui/atoms/icon-button/icon-button.component.ts) | `app-icon-button` |
| `Core/Atom/Leitor/Botão ícone` | Próprio | [`shared/ui/atoms/icon-button/icon-button.component.ts`](../../src/app/shared/ui/atoms/icon-button/icon-button.component.ts) | O mesmo `app-icon-button`: a web não separa o botão do leitor |
| `Core/Atom/Ícone/<name>` | Próprio | [`shared/ui/atoms/icons/icons.component.ts`](../../src/app/shared/ui/atoms/icons/icons.component.ts) | `app-icons`; o conjunto de ícones difere, ver [Lacunas](#lacunas) |
| `Core/Atom/Marca/Logo` | Próprio | [`shared/ui/atoms/icons/icons.component.ts`](../../src/app/shared/ui/atoms/icons/icons.component.ts) | `<app-icons name="logo" />` |
| `Core/Atom/Avatar/Perfil` | Trecho | [`shared/ui/organisms/user-menu/user-menu.organism.html`](../../src/app/shared/ui/organisms/user-menu/user-menu.organism.html) | `.user-btn-avatar` e `.avatar` |
| `Core/Atom/Tag` | Trecho | [`pages/book/book.component.html`](../../src/app/pages/book/book.component.html) | `.tag` |
| `Core/Atom/Bandeira` | Trecho | [`features/books/components/book-card/book-card.component.html`](../../src/app/features/books/components/book-card/book-card.component.html)<br>[`pages/book/book.component.html`](../../src/app/pages/book/book.component.html)<br>[`features/books/components/info-book/info-book.component.html`](../../src/app/features/books/components/info-book/info-book.component.html) | `<img>` com o caminho dado pelo pipe `flag` |
| `Core/Atom/Livro/Capa` | Trecho | [`features/books/components/book-card/book-card.component.html`](../../src/app/features/books/components/book-card/book-card.component.html) | `.cover` |
| `Core/Atom/Livro/Aba` | Trecho | [`features/books/components/info-book/info-book.component.html`](../../src/app/features/books/components/info-book/info-book.component.html) | Botões de `#header` |
| `Core/Atom/Capítulo/Status` | Trecho | [`features/books/components/info-book/info-book.component.html`](../../src/app/features/books/components/info-book/info-book.component.html) | `.read-icon`, `.read-label` e `.scraping-status` |
| `Core/Atom/Capítulo/Download` | Trecho | [`features/books/components/info-book/info-book.component.html`](../../src/app/features/books/components/info-book/info-book.component.html) | `.download` |
| `Core/Atom/Paginação/Página` | Trecho | [`pages/books/books.component.html`](../../src/app/pages/books/books.component.html) | `.page` |
| `Core/Atom/Filtro/Ativo` | Trecho | [`features/books/components/book-filter/book-filter.component.html`](../../src/app/features/books/components/book-filter/book-filter.component.html) | `.active-filters` |
| `Core/Atom/Filtro/Tag` | Trecho | [`shared/ui/organisms/multi-select-tags/multi-select-tags.component.html`](../../src/app/shared/ui/organisms/multi-select-tags/multi-select-tags.component.html) | `.badge` e `.chip` |
| `Core/Atom/Menu de contexto/Separador` | Trecho | [`shared/ui/organisms/context-menu/context-menu.component.html`](../../src/app/shared/ui/organisms/context-menu/context-menu.component.html) | `.separator` |
| `Core/Atom/Leitor/Tema de leitura` | Trecho | [`features/reading/components/readers/reader-settings-form/reader-settings-form.component.html`](../../src/app/features/reading/components/readers/reader-settings-form/reader-settings-form.component.html) | `.theme` |
| `Core/Atom/Leitor/Indicador de página` | Trecho | [`features/reading/components/readers/image-reader/image-reader.component.html`](../../src/app/features/reading/components/readers/image-reader/image-reader.component.html)<br>[`features/reading/components/readers/document-reader/document-reader.component.html`](../../src/app/features/reading/components/readers/document-reader/document-reader.component.html) | `.page-number` |
| `Core/Atom/Leitor/Régua de leitura` | Trecho | [`features/reading/components/readers/text-reader/text-reader.component.html`](../../src/app/features/reading/components/readers/text-reader/text-reader.component.html) | `.ruler` |
| `Core/Atom/Leitor/Selo de formato` | Lacuna | — | Ver [Lacunas](#lacunas) |

### Core · Molecules

| Componente no Figma | Código | Arquivo | Observação |
|---|---|---|---|
| `Core/Molecule/Livro/Card` | Próprio | [`features/books/components/book-card/book-card.component.ts`](../../src/app/features/books/components/book-card/book-card.component.ts) | `app-book-card` |
| `Core/Molecule/Seção/Cabeçalho` | Próprio | [`shared/ui/molecules/section-header/section-header.component.ts`](../../src/app/shared/ui/molecules/section-header/section-header.component.ts) | `app-section-header` |
| `Core/Molecule/Seletor cíclico/Visualização` | Próprio | [`shared/ui/atoms/select/select-cycle.component.ts`](../../src/app/shared/ui/atoms/select/select-cycle.component.ts) | `app-select-cycle`, no slot `view` do filtro de livros, em [`books.component.html`](../../src/app/pages/books/books.component.html) |
| `Core/Molecule/Seletor cíclico/Fonte` | Próprio | [`shared/ui/atoms/select/select-cycle.component.ts`](../../src/app/shared/ui/atoms/select/select-cycle.component.ts) | `app-select-cycle`, no slot `source` do filtro de livros, em [`books.component.html`](../../src/app/pages/books/books.component.html) |
| `Core/Molecule/Capítulo/Grupo` | Próprio | [`features/books/components/chapter-group/chapter-group.component.ts`](../../src/app/features/books/components/chapter-group/chapter-group.component.ts) | `app-chapter-group` |
| `Core/Molecule/Capítulo/Item` | Trecho | [`features/books/components/info-book/info-book.component.html`](../../src/app/features/books/components/info-book/info-book.component.html) | `chapterTemplate` |
| `Core/Molecule/Histórico/Item` | Trecho | [`pages/latest-reads/latest-reads.component.html`](../../src/app/pages/latest-reads/latest-reads.component.html) | `.card` |
| `Core/Molecule/Histórico/Capítulo` | Trecho | [`pages/latest-reads/latest-reads.component.html`](../../src/app/pages/latest-reads/latest-reads.component.html) | `.chapter` |
| `Core/Molecule/Histórico/Data` | Trecho | [`pages/latest-reads/latest-reads.component.html`](../../src/app/pages/latest-reads/latest-reads.component.html) | `.day` |
| `Core/Molecule/Menu de contexto/Item` | Trecho | [`shared/ui/organisms/context-menu/context-menu.component.html`](../../src/app/shared/ui/organisms/context-menu/context-menu.component.html) | `.menu-item` |
| `Core/Molecule/Interruptor/Item` | Próprio | [`features/user/components/settings-row/settings-row.component.ts`](../../src/app/features/user/components/settings-row/settings-row.component.ts)<br>[`shared/ui/atoms/inputs/switch/switch.component.ts`](../../src/app/shared/ui/atoms/inputs/switch/switch.component.ts) | `app-settings-row` com um `app-switch` dentro |
| `Core/Molecule/Leitor/Item de ajuste` | Trecho | [`features/reading/components/readers/reader-settings-form/reader-settings-form.component.html`](../../src/app/features/reading/components/readers/reader-settings-form/reader-settings-form.component.html) | `.setting-item` |
| `Core/Molecule/Leitor/Predefinição · Modo dislexia` | Trecho | [`features/reading/components/readers/reader-settings-form/reader-settings-form.component.html`](../../src/app/features/reading/components/readers/reader-settings-form/reader-settings-form.component.html) | `app-switch` "Modo dislexia"; os valores estão em [`features/reading/utils/dyslexia-mode.ts`](../../src/app/features/reading/utils/dyslexia-mode.ts) |

### Core · Organisms

| Componente no Figma | Código | Arquivo | Observação |
|---|---|---|---|
| `Core/Organism/Home/Destaque` | Próprio | [`pages/home/featured-carousel/featured-carousel.component.ts`](../../src/app/pages/home/featured-carousel/featured-carousel.component.ts)<br>[`pages/home/home-hero/home-hero.component.ts`](../../src/app/pages/home/home-hero/home-hero.component.ts) | O carrossel e o slide |
| `Core/Organism/Livros/Filtros avançados` | Trecho | [`features/books/components/book-filter/book-filter.component.html`](../../src/app/features/books/components/book-filter/book-filter.component.html) | `.advanced-filters` |
| `Core/Organism/Leitor/Barra superior` | Trecho | [`pages/chapters/chapters.component.html`](../../src/app/pages/chapters/chapters.component.html) | `header.bar` |
| `Core/Organism/Leitor/Progresso` | Trecho | [`pages/chapters/chapters.component.html`](../../src/app/pages/chapters/chapters.component.html) | `.progress` |
| `Core/Organism/Leitor/Progresso por página` | Trecho | [`pages/chapters/chapters.component.html`](../../src/app/pages/chapters/chapters.component.html) | `.progress.with-pages` |
| `Core/Organism/Menu de contexto/Leitor · página de imagem` | Próprio | [`shared/ui/organisms/context-menu/context-menu.component.ts`](../../src/app/shared/ui/organisms/context-menu/context-menu.component.ts) | Itens montados em [`pages/chapters/chapters.component.ts`](../../src/app/pages/chapters/chapters.component.ts) |
| `Core/Organism/Menu de contexto/Leitor · PDF` | Próprio | [`shared/ui/organisms/context-menu/context-menu.component.ts`](../../src/app/shared/ui/organisms/context-menu/context-menu.component.ts) | Itens montados em [`features/reading/components/readers/document-reader/document-reader.component.ts`](../../src/app/features/reading/components/readers/document-reader/document-reader.component.ts) |
| `Core/Organism/Menu de contexto/Capítulo (lista do livro)` | Próprio | [`shared/ui/organisms/context-menu/context-menu.component.ts`](../../src/app/shared/ui/organisms/context-menu/context-menu.component.ts) | Itens montados em [`features/books/components/info-book/info-book.component.ts`](../../src/app/features/books/components/info-book/info-book.component.ts) |
| `Core/Organism/Menu de contexto/Capítulos · seleção em lote` | Próprio | [`shared/ui/organisms/context-menu/context-menu.component.ts`](../../src/app/shared/ui/organisms/context-menu/context-menu.component.ts) | Itens montados em [`features/books/components/info-book/info-book.component.ts`](../../src/app/features/books/components/info-book/info-book.component.ts) |
| `Core/Organism/Menu de contexto/Livro (card)` | Próprio | [`shared/ui/organisms/context-menu/context-menu.component.ts`](../../src/app/shared/ui/organisms/context-menu/context-menu.component.ts) | Itens montados em [`features/books/services/book-menu.service.ts`](../../src/app/features/books/services/book-menu.service.ts) |
| `Core/Organism/Menu de contexto/Livro · mais opções` | Trecho | [`pages/book/book.component.html`](../../src/app/pages/book/book.component.html) | `.options-dropdown`; não usa `app-context-menu` |
| `Core/Organism/Menu de contexto/Livro · ferramentas de admin` | Trecho | [`pages/book/book.component.html`](../../src/app/pages/book/book.component.html) | `.options-dropdown`; não usa `app-context-menu` |

### Web

| Componente no Figma | Código | Arquivo | Observação |
|---|---|---|---|
| `Web/Atom/Avaliação/Estrela` | Trecho | [`features/books/components/book-review-form/book-review-form.component.html`](../../src/app/features/books/components/book-review-form/book-review-form.component.html)<br>[`features/books/components/book-reviews-list/book-reviews-list.component.html`](../../src/app/features/books/components/book-reviews-list/book-reviews-list.component.html) | `.star-btn` no formulário e `.rating` na lista; o código desenha o ícone `bookmark` |
| `Web/Molecule/Avaliação/Card` | Trecho | [`features/books/components/book-reviews-list/book-reviews-list.component.html`](../../src/app/features/books/components/book-reviews-list/book-reviews-list.component.html) | `.review-card` |
| `Web/Molecule/Shell web/Item de navegação` | Trecho | [`pages/outlet/default-outlet/side-nav/side-nav.component.html`](../../src/app/pages/outlet/default-outlet/side-nav/side-nav.component.html) | `.nav-item` |
| `Web/Organism/Avaliação/Formulário` | Próprio | [`features/books/components/book-review-form/book-review-form.component.ts`](../../src/app/features/books/components/book-review-form/book-review-form.component.ts) | `app-book-review-form` |
| `Web/Organism/Shell web/Header` | Próprio | [`shared/ui/organisms/header/header.component.ts`](../../src/app/shared/ui/organisms/header/header.component.ts) | `app-header` |
| `Web/Organism/Shell web/Menu lateral` | Próprio | [`pages/outlet/default-outlet/side-nav/side-nav.component.ts`](../../src/app/pages/outlet/default-outlet/side-nav/side-nav.component.ts) | `app-side-nav`; fica em `pages/`, não em `shared/ui/organisms/` |
| `Web/Organism/Livros/Barra de filtros` | Próprio | [`features/books/components/book-filter/book-filter.component.ts`](../../src/app/features/books/components/book-filter/book-filter.component.ts) | `app-book-filter` |

### Camadas diferentes

O Figma e o código não concordam na camada de alguns componentes:

| Componente no Figma | Camada no Figma | Onde está no código |
|---|---|---|
| `Core/Molecule/Seletor cíclico/*` | Molecule | `shared/ui/atoms/select/` |
| `Web/Organism/Shell web/Menu lateral` | Organism | `pages/outlet/default-outlet/side-nav/` |

Os componentes de `features/` e `pages/` não têm pasta de camada; neles, vale a camada do Figma.

## Lacunas

### No Figma, sem correspondente na web

- `Core/Atom/Leitor/Selo de formato`: o leitor não mostra o formato do capítulo. A lista de capítulos mostra um ícone do tipo de conteúdo, não um selo.
- Ícones citados no `DESIGN.md` que não existem em [`icons.constant.ts`](../../src/app/core/constants/icons.constant.ts): `arrow-up-down`, `check-check`, `cloud-off`, `home`, `info`, `pause`, `play`, `sliders-horizontal`, `square`, `wifi` e `wifi-off`. O `DESIGN.md` não lista a biblioteca inteira, então pode haver outros.

Os itens marcados como **Trecho** têm correspondente visual, mas nenhum componente Angular para reutilizar.

### Na web, sem componente `Core` ou `Web` no Figma

Só os componentes de `src/app/shared/ui/`:

- **Atoms:** [`autocomplete-input`](../../src/app/shared/ui/atoms/inputs/autocomplete-input/autocomplete-input.component.ts), [`checkbox`](../../src/app/shared/ui/atoms/inputs/checkbox/checkbox.component.ts), [`list-switch`](../../src/app/shared/ui/atoms/inputs/list-switch/list-switch.component.ts), [`mfa-input`](../../src/app/shared/ui/atoms/inputs/mfa-input/mfa-input.component.ts), [`select`](../../src/app/shared/ui/atoms/inputs/select/select.component.ts), [`text-area`](../../src/app/shared/ui/atoms/inputs/text-area/text-area.component.ts), [`text-input`](../../src/app/shared/ui/atoms/inputs/text-input/text-input.component.ts), [`tooltip`](../../src/app/shared/ui/atoms/tooltip/tooltip.directive.ts).
- **Molecules:** [`blurhash`](../../src/app/shared/ui/molecules/blurhash/blurhash.component.ts), [`file-input`](../../src/app/shared/ui/molecules/file-input/file-input.component.ts), [`search`](../../src/app/shared/ui/molecules/search/search.molecule.ts), [`theme-picker`](../../src/app/shared/ui/molecules/theme-picker/theme-picker.component.ts), [`overlay-notification`](../../src/app/shared/ui/molecules/notification/overlay-notification/overlay-notification.component.ts).
- **Organisms:** [`aside`](../../src/app/shared/ui/organisms/aside/aside.component.ts), [`image-viewer`](../../src/app/shared/ui/organisms/image-viewer/image-viewer.component.ts), [`multi-select-tags`](../../src/app/shared/ui/organisms/multi-select-tags/multi-select-tags.component.ts), [`notification-menu`](../../src/app/shared/ui/organisms/notification-menu/notification-menu.organism.ts), [`theme-setup-modal`](../../src/app/shared/ui/organisms/theme-setup-modal/theme-setup-modal.component.ts), [`user-menu`](../../src/app/shared/ui/organisms/user-menu/user-menu.organism.ts).
- **Modais e avisos:** todos os de [`notification/custom-components/`](../../src/app/shared/ui/molecules/notification/custom-components).

`multi-select-tags` e `user-menu` contêm trechos mapeados acima (`Core/Atom/Filtro/Tag` e `Core/Atom/Avatar/Perfil`), mas o componente inteiro não está no Figma. Alguns têm um parecido no grupo `App`, como `App/Atom/Campo/Texto` para `text-input` e `App/Atom/Caixa de seleção` para `checkbox`: vale a regra de [Grupos](#grupos).
