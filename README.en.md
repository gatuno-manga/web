<p align="center">
  <img alt="Gatuno" src="public/assets/icons/logo.svg" width="160" />
</p>

<p align="center"><b>English</b> · <a href="README.md">Português (BR)</a></p>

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

# 📖 About

This repository is the web frontend of **Gatuno**, a system for organizing and sharing a personal collection of manga and e-books on a local network. It consumes the [Gatuno API](https://github.com/gatuno-manga/api) and provides the library, each title's page, the chapter reader, reading history, public profiles, and an administration and monitoring dashboard.

The application is built with **Angular 22** with server-side rendering (SSR) served by **Express**, standalone components, and Signals. Its main features are:

- offline reading: chapter downloads to IndexedDB (`idb`) and a Service Worker;
- real-time updates over MQTT on WebSocket (`mqtt`), such as book processing status;
- reading progress synced across tabs and devices;
- passwordless login with passkeys (WebAuthn, `@simplewebauthn/browser`);
- PDF (`ng2-pdf-viewer`) and Markdown (`ngx-markdown`) rendering.

# 📋 Motivation

We live in an era where access to digital information is essential, yet volatile. Online platforms can disappear, content can be removed, and what is available today may not be tomorrow. This dependence on external sources is a constant fragility, a risk of losing access to works we consider important.

# 💻 Getting Started

### Requirements

- [Node.js](https://nodejs.org/en/download) ^24.15.0 (local execution)
- [Docker](https://docs.docker.com/get-started/get-docker/) with Docker Compose (Docker option)
- A running [Gatuno API](https://github.com/gatuno-manga/api) (at `http://localhost:3000` by default)

### Installation

1. Clone the repository:

   ```sh
   git clone https://github.com/gatuno-manga/web.git
   ```

2. Enter the project directory and create the environment file:

   ```sh
   cd web
   cp .env.example .env
   ```

#### Option 1: Docker

3. Start the development container (the external `gatuno-net` network is shared with the other Gatuno services):

   ```sh
   docker network create gatuno-net
   docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
   ```

   The application is available at `http://localhost:4200`. If the `gatuno-net` network already exists, skip the first command.

#### Option 2: Local execution

3. Install the dependencies and start:

   ```sh
   npm ci
   npx lefthook install # checks secrets, style and message on each commit
   npm start
   ```

   The development server runs at `http://localhost:4200`.

# ⚙️ Environment Variables

| Variable | Description | Default |
| :--- | :--- | :--- |
| `NODE_ENV` | Application environment (`development`, `production`, or `test`) | `development` |
| `APP_PORT` | Port exposed by Docker Compose | `4200` |
| `PUBLIC_URL` | Public URL of the frontend, written into the production build | empty |
| `API_URL` | Gatuno API URL used by the browser | `http://localhost:3000` |
| `API_HOST` | API host used to build `API_URL` in `docker-compose.prod.yml` | `localhost:3000` |
| `APP_HOST` | Frontend host | `localhost:4200` |
| `ALLOWED_HOSTS` | Hosts accepted by the SSR server, comma-separated; required in production | `localhost,127.0.0.1` |
| `MQTT_BROKER_URL` | WebSocket URL of the MQTT broker for real-time updates | `ws://localhost:8083/mqtt` |

# 🤝 Contributors

<a href="https://github.com/gatuno-manga/web/graphs/contributors">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/contributors/gatuno-manga/web.svg?title=false&preset=transparent&border=false&mode=dark" /><img alt="Contributors" src="https://shieldcn.dev/contributors/gatuno-manga/web.svg?title=false&preset=transparent&border=false&mode=light" /></picture>
</a>

# 📄 License

Distributed under the [MIT](LICENSE) license.
