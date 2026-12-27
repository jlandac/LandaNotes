# LandaNotes

Aplicación local/self-hosted de gestión del conocimiento que combina archivos **Markdown** con frontmatter YAML (estilo Obsidian), editor colaborativo por bloques con comandos `/` y compartición multiusuario (estilo Notion) e integración nativa con **agentes de IA vía MCP**.

## Arranque rápido

```bash
npm install
npm run dev
```

- **Web App**: `http://localhost:5173`
- **API & WebSocket Yjs**: `http://localhost:3001`
- **Bóveda Markdown**: `./vault` (configurable con `LANDA_VAULT_PATH`)

En el primer arranque, la web te pedirá crear tu cuenta inicial (administrador).

## Conectar agentes de IA (MCP)

1. Compila el proyecto (incluyendo `apps/mcp/dist/index.js`):
   ```bash
   npm run build
   ```
2. (Opcional, recomendado en entorno multiusuario) Genera un token en **Agentes IA / Tokens MCP** dentro de la app.
3. Añade la configuración en tu cliente MCP (Antigravity, Claude Desktop, Cursor), tomando como base [`mcp-config.example.json`](./mcp-config.example.json):

```json
{
  "mcpServers": {
    "landanotes": {
      "command": "node",
      "args": ["/home/juan/Documentos/Proyectos/LandaNotes/apps/mcp/dist/index.js"],
      "env": {
        "LANDA_VAULT_PATH": "/home/juan/Documentos/Proyectos/LandaNotes/vault",
        "LANDA_API_TOKEN": "ln_tu_token_opcional"
      }
    }
  }
}
```

## Búsqueda semántica (RAG / Embeddings)

Funciona **100% offline por defecto** mediante vectores locales en SQLite. Si deseas usar embeddings neuronales externos (Ollama, OpenAI, etc.), define las siguientes variables de entorno antes de arrancar el servidor o el MCP:

```bash
export LANDA_EMBEDDING_URL="http://localhost:11434/v1/embeddings"
export LANDA_EMBEDDING_MODEL="nomic-embed-text"
export LANDA_EMBEDDING_API_KEY="opcional"
```

## App de Escritorio (Tauri v2)

El wrapper de escritorio está listo en `apps/desktop/src-tauri/`. Con Rust/Cargo instalado en tu equipo:

```bash
npm run dev:desktop
npm run build:desktop
```

## Despliegue en VPS (Docker)

En producción, `apps/server` sirve automáticamente la interfaz compilada (`apps/web/dist`), la API REST, SSE y los WebSockets colaborativos Yjs en un único puerto (`3001`).

```bash
git clone <URL_DE_TU_REPO> LandaNotes
cd LandaNotes
docker compose up -d --build
```

- Tus notas Markdown y el índice SQLite persisten en `./vault` (montado en `/data/vault`).
- Para HTTPS automático en dominio propio, usa [Caddyfile.example](./Caddyfile.example) y pon `LANDA_SECURE_COOKIE=true` en `docker-compose.yml`.

## Pruebas y compilación

```bash
npm run build
npm test
```
