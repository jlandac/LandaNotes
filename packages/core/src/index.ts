import { AuthService } from './auth.js';
import { LandaDatabase } from './db.js';
import { PermissionService } from './permissions.js';
import { VaultService } from './vault.js';

export * from './types.js';
export * from './markdown.js';
export { EmbeddingService, computeLocalEmbedding, cosineSimilarity } from './embeddings.js';
export { LandaDatabase } from './db.js';
export { AuthService } from './auth.js';
export { PermissionService, getAncestorFolders } from './permissions.js';
export { VaultService } from './vault.js';

export interface LandaEngine {
  db: LandaDatabase;
  auth: AuthService;
  permissions: PermissionService;
  vault: VaultService;
  close(): Promise<void>;
}

export function createLandaEngine(vaultPath: string, options?: { watch?: boolean }): LandaEngine {
  const db = new LandaDatabase(vaultPath);
  const auth = new AuthService(db.db);
  const permissions = new PermissionService(db.db);
  const vault = new VaultService(vaultPath, db.db, permissions);

  if (options?.watch) {
    vault.startWatching();
  }

  return {
    db,
    auth,
    permissions,
    vault,
    async close() {
      await vault.stopWatching();
      db.close();
    },
  };
}
