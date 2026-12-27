import type { DatabaseSync } from 'node:sqlite';

const DEFAULT_LOCAL_DIMS = 256;

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function fnv1a(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function normalizeVector(vec: number[]): number[] {
  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

/**
 * Deterministic local hashed semantic vector using word unigrams, bigrams, and character 3-grams.
 * Works 100% offline with zero external dependencies, capturing morphological & lexical similarity.
 */
export function computeLocalEmbedding(text: string, dims = DEFAULT_LOCAL_DIMS): number[] {
  const vec = new Array<number>(dims).fill(0);
  const words = tokenize(text);

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    // Word unigram (highest weight)
    const h1 = fnv1a(`w:${w}`);
    vec[h1 % dims] += (h1 & 1 ? 1 : -1) * 2.0;

    // Character 3-grams for fuzzy/morphological matching (e.g., "proyecto" <-> "proyectos")
    if (w.length >= 3) {
      const padded = `^${w}$`;
      for (let j = 0; j <= padded.length - 3; j++) {
        const tri = padded.slice(j, j + 3);
        const hc = fnv1a(`c:${tri}`);
        vec[hc % dims] += (hc & 1 ? 1 : -1) * 0.65;
      }
    }

    // Word bigram for phrase semantics
    if (i + 1 < words.length) {
      const bi = `${w}_${words[i + 1]}`;
      const h2 = fnv1a(`b:${bi}`);
      vec[h2 % dims] += (h2 & 1 ? 1 : -1) * 1.25;
    }
  }

  return normalizeVector(vec);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

export interface EmbeddingConfig {
  endpointUrl?: string;
  apiKey?: string;
  model?: string;
}

export class EmbeddingService {
  private readonly config: EmbeddingConfig;

  constructor(
    private readonly db: DatabaseSync,
    config?: EmbeddingConfig
  ) {
    this.config = {
      endpointUrl: config?.endpointUrl ?? process.env.LANDA_EMBEDDING_URL,
      apiKey: config?.apiKey ?? process.env.LANDA_EMBEDDING_API_KEY,
      model: config?.model ?? process.env.LANDA_EMBEDDING_MODEL ?? 'local-hashed-v1',
    };
  }

  public get modelName(): string {
    return this.config.endpointUrl ? (this.config.model ?? 'remote-embedding') : 'local-hashed-v1';
  }

  public computeSync(text: string): number[] {
    return computeLocalEmbedding(text);
  }

  public async computeAsync(text: string): Promise<number[]> {
    if (!this.config.endpointUrl) {
      return computeLocalEmbedding(text);
    }

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.config.apiKey) {
        headers.Authorization = `Bearer ${this.config.apiKey}`;
      }
      const res = await fetch(this.config.endpointUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.config.model,
          input: text.slice(0, 8000),
        }),
      });
      if (!res.ok) throw new Error(`Embedding HTTP ${res.status}`);
      const json = (await res.json()) as {
        data?: Array<{ embedding: number[] }>;
        embedding?: number[];
      };
      const vec = json.data?.[0]?.embedding ?? json.embedding;
      if (Array.isArray(vec) && vec.length > 0) {
        return normalizeVector(vec);
      }
    } catch {
      // Graceful fallback to local semantic vector if remote endpoint is unavailable
    }
    return computeLocalEmbedding(text);
  }

  public upsertEmbeddingSync(notePath: string, text: string): void {
    const vector = this.computeSync(text);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO note_embeddings (note_path, model, vector_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(note_path) DO UPDATE SET
           model = excluded.model,
           vector_json = excluded.vector_json,
           updated_at = excluded.updated_at`
      )
      .run(notePath, this.modelName, JSON.stringify(vector), now);
  }

  public removeEmbedding(notePath: string): void {
    this.db.prepare('DELETE FROM note_embeddings WHERE note_path = ?').run(notePath);
  }

  public getAllEmbeddings(): Array<{ notePath: string; vector: number[] }> {
    const rows = this.db
      .prepare('SELECT note_path, vector_json FROM note_embeddings')
      .all() as unknown as Array<{ note_path: string; vector_json: string }>;

    const out: Array<{ notePath: string; vector: number[] }> = [];
    for (const r of rows) {
      try {
        const vec = JSON.parse(r.vector_json) as number[];
        if (Array.isArray(vec)) {
          out.push({ notePath: r.note_path, vector: vec });
        }
      } catch {
        // ignore malformed row
      }
    }
    return out;
  }
}
