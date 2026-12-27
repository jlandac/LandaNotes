---
title: Arquitectura de LandaNotes
tags:
  - guia
  - arquitectura
status: en progreso
priority: alta
---
# Arquitectura de LandaNotes

Esta nota explica cómo funciona el motor interno, enlazada con [[Bienvenida]].

## Capas principales

- **Markdown + Frontmatter YAML**: fuente de verdad portable en `vault/`.
- **SQLite WAL + FTS5 + Embeddings**: búsqueda instantánea por texto y por significado semántico.
- **Yjs + WebSockets**: edición colaborativa en tiempo real con presencia de usuarios.
- **Servidor MCP**: conexión directa con agentes de IA para leer, crear, enlazar y compartir notas.
