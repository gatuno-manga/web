<p align="center">
  <img alt="Gatuno" src="public/assets/icons/logo.svg" width="160" />
</p>

<p align="center"><b>Português (BR)</b> · <a href="README.en.md">English</a></p>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/stars/gatuno-manga/web.svg?variant=secondary&size=sm&mode=dark" /><img alt="GitHub Stars" src="https://shieldcn.dev/github/stars/gatuno-manga/web.svg?variant=secondary&size=sm&mode=light" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/forks/gatuno-manga/web.svg?variant=secondary&size=sm&mode=dark" /><img alt="GitHub Forks" src="https://shieldcn.dev/github/forks/gatuno-manga/web.svg?variant=secondary&size=sm&mode=light" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/watchers/gatuno-manga/web.svg?variant=secondary&size=sm&mode=dark" /><img alt="Watchers" src="https://shieldcn.dev/github/watchers/gatuno-manga/web.svg?variant=secondary&size=sm&mode=light" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/contributors/gatuno-manga/web.svg?theme=emerald&size=sm&mode=dark" /><img alt="Contributors" src="https://shieldcn.dev/github/contributors/gatuno-manga/web.svg?theme=emerald&size=sm&mode=light" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/license/gatuno-manga/web.svg?variant=ghost&size=sm&mode=dark" /><img alt="License" src="https://shieldcn.dev/github/license/gatuno-manga/web.svg?variant=ghost&size=sm&mode=light" /></picture>
</p>

<p align="center">
  <img alt="Angular" src="https://shieldcn.dev/badge/Framework-Angular-0F0F11.svg?logo=angular&variant=branded&size=sm" />
  <img alt="TypeScript" src="https://shieldcn.dev/badge/Language-TypeScript-3178C6.svg?logo=typescript&variant=branded&size=sm" />
  <img alt="Node.js" src="https://shieldcn.dev/badge/Runtime-Node.js-5FA04E.svg?logo=nodedotjs&variant=branded&size=sm" />
  <img alt="Express" src="https://shieldcn.dev/badge/Server-Express-0A0A0A.svg?logo=express&variant=branded&size=sm" />
  <img alt="Sass" src="https://shieldcn.dev/badge/Style-Sass-CC6699.svg?logo=sass&variant=branded&size=sm" />
  <img alt="Docker" src="https://shieldcn.dev/badge/Tool-Docker-6172FF.svg?logo=docker&variant=branded&size=sm" />
</p>

# 📖 Sobre

Este repositório é o frontend web do **Gatuno**, um sistema para organizar e compartilhar uma coleção pessoal de mangás e e-books em uma rede local. Ele consome a [API do Gatuno](https://github.com/gatuno-manga/api) e oferece a biblioteca, a página de cada obra, o leitor de capítulos, o histórico de leitura, perfis públicos e um dashboard de administração e monitoramento.

A aplicação é feita em **Angular 22** com renderização no servidor (SSR) servida por **Express**, componentes standalone e Signals. Entre os recursos principais estão:

- leitura offline: download de capítulos para o IndexedDB (`idb`) e Service Worker;
- atualizações em tempo real via MQTT sobre WebSocket (`mqtt`), como o status de processamento dos livros;
- sincronização do progresso de leitura entre abas e dispositivos;
- login sem senha com passkeys (WebAuthn, `@simplewebauthn/browser`);
- visualização de PDF (`ng2-pdf-viewer`) e Markdown (`ngx-markdown`).

# 📋 Motivo

Vivemos em uma era onde o acesso à informação digital é fundamental, porém volátil. Plataformas online podem desaparecer, o conteúdo pode ser removido e o que está disponível hoje pode não estar amanhã. Essa dependência de fontes externas representa uma fragilidade constante, um risco de perdermos o acesso a obras que julgamos importantes.

# 💻 Como iniciar

### Requisitos

- [Node.js](https://nodejs.org/en/download) ^24.15.0 (execução local)
- [Docker](https://docs.docker.com/get-started/get-docker/) com Docker Compose (opção Docker)
- [API do Gatuno](https://github.com/gatuno-manga/api) em execução (por padrão em `http://localhost:3000`)

### Instalação

1. Clone o repositório:

   ```sh
   git clone https://github.com/gatuno-manga/web.git
   ```

2. Entre no diretório do projeto e crie o arquivo de ambiente:

   ```sh
   cd web
   cp .env.example .env
   ```

#### Opção 1: Docker

3. Suba o container de desenvolvimento (a rede externa `gatuno-net` é compartilhada com os outros serviços do Gatuno):

   ```sh
   docker network create gatuno-net
   docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
   ```

   A aplicação fica disponível em `http://localhost:4200`. Se a rede `gatuno-net` já existir, pule o primeiro comando.

#### Opção 2: Execução local

3. Instale as dependências e inicie:

   ```sh
   npm ci
   npx lefthook install # verifica segredos, estilo e mensagem a cada commit
   npm start
   ```

   O servidor de desenvolvimento sobe em `http://localhost:4200`.

# ⚙️ Variáveis de Ambiente

| Variável | Descrição | Padrão |
| :--- | :--- | :--- |
| `NODE_ENV` | Ambiente da aplicação (`development`, `production` ou `test`) | `development` |
| `APP_PORT` | Porta exposta pelo Docker Compose | `4200` |
| `PUBLIC_URL` | URL pública do frontend, gravada no build de produção | vazio |
| `API_URL` | URL da API do Gatuno usada pelo navegador | `http://localhost:3000` |
| `API_HOST` | Host da API usado para montar `API_URL` no `docker-compose.prod.yml` | `localhost:3000` |
| `APP_HOST` | Host do frontend | `localhost:4200` |
| `ALLOWED_HOSTS` | Hosts aceitos pelo servidor SSR, separados por vírgula; obrigatório em produção | `localhost,127.0.0.1` |
| `MQTT_BROKER_URL` | URL WebSocket do broker MQTT para atualizações em tempo real | `ws://localhost:8083/mqtt` |

# 🤝 Contribuidores

<a href="https://github.com/gatuno-manga/web/graphs/contributors">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/contributors/gatuno-manga/web.svg?title=false&preset=transparent&border=false&mode=dark" /><img alt="Contribuidores" src="https://shieldcn.dev/contributors/gatuno-manga/web.svg?title=false&preset=transparent&border=false&mode=light" /></picture>
</a>

# 📄 Licença

Distribuído sob a licença [MIT](LICENSE).
