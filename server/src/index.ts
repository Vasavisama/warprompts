import { createApp } from './app.js';
import { getSystemStatus } from './config/env.js';

async function main() {
  const { app, config, persistenceMode, storageMode } = await createApp();
  const status = getSystemStatus(config, persistenceMode, storageMode);

  app.listen(config.port, () => {
    console.log(
      `[TRACE] Server listening on port ${config.port} | AI=${status.aiMode} | DB=${status.persistenceMode} | Storage=${status.storageMode}`,
    );
  });
}

main().catch((err) => {
  console.error('[TRACE] Fatal startup error:', err);
  process.exit(1);
});
