import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MATCHING_WEIGHTS } from '@trace/shared';
import { loadConfig } from '../config/env.js';
import type { DatabaseSnapshot } from '../storage/repository.js';
import { SupabaseRepository } from '../storage/supabaseRepository.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function resolveDbJsonPath(): Promise<string> {
  const candidates = [
    path.resolve(__dirname, '../../.data/db.json'),
    path.resolve(process.cwd(), '.data/db.json'),
    path.resolve(process.cwd(), 'server/.data/db.json'),
  ];
  for (const p of candidates) {
    try {
      await fs.access(p);
      return p;
    } catch {
      // check next
    }
  }
  throw new Error(
    `Could not locate local db.json. Checked: ${candidates.join(', ')}`,
  );
}

async function main() {
  const config = loadConfig({ persistenceSelector: 'supabase' });
  const dbPath = await resolveDbJsonPath();
  const raw = await fs.readFile(dbPath, 'utf8');
  const parsed = JSON.parse(raw) as Partial<DatabaseSnapshot>;

  // Create timestamped backup before reading/migrating; never delete or overwrite db.json
  const safeStamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(path.dirname(dbPath), `db.backup.${safeStamp}.json`);
  await fs.writeFile(backupPath, raw, 'utf8');
  console.log(`[TRACE Migrate] Backup created at ${backupPath}`);

  const snapshot: DatabaseSnapshot = {
    users: parsed.users ?? [],
    lost_reports: parsed.lost_reports ?? [],
    found_reports: parsed.found_reports ?? [],
    item_images: parsed.item_images ?? [],
    matches: parsed.matches ?? [],
    verification_sessions: parsed.verification_sessions ?? [],
    notifications: parsed.notifications ?? [],
    investigations: parsed.investigations ?? [],
    agent_executions: parsed.agent_executions ?? [],
    recoveries: parsed.recoveries ?? [],
    audit_logs: parsed.audit_logs ?? [],
    matchingWeights: { ...DEFAULT_MATCHING_WEIGHTS, ...(parsed.matchingWeights ?? {}) },
  };

  // Normalize legacy handoverCode -> handoverCodeHash if migrating pre-hardening rows
  // (Current records already store handoverCodeHash.)
  const repo = new SupabaseRepository(config.supabaseUrl, config.supabaseSecretKey);
  await repo.init();
  await repo.replaceAll(snapshot);

  console.log(
    '[TRACE Migrate] Atomic Supabase PostgreSQL migration completed:',
    JSON.stringify({
      users: snapshot.users.length,
      lost_reports: snapshot.lost_reports.length,
      found_reports: snapshot.found_reports.length,
      item_images: snapshot.item_images.length,
      investigations: snapshot.investigations.length,
      agent_executions: snapshot.agent_executions.length,
      matches: snapshot.matches.length,
      verification_sessions: snapshot.verification_sessions.length,
      notifications: snapshot.notifications.length,
      recoveries: snapshot.recoveries.length,
      audit_logs: snapshot.audit_logs.length,
    }),
  );
}

main().catch((err) => {
  console.error('[TRACE Migrate] Failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
