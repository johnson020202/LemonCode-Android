import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ModelConfigRules, parsePersonalProviderConfigMap } from "@lcode/provider";
import {
  NodePersonalProviderConfigRepository,
  getPersonalProviderAutoBackupStatus,
  restorePersonalProviderAutoBackup,
} from "./personal-provider-config-repository.js";

function createConfig(providerId: string, apiKey: string) {
  return {
    providers: parsePersonalProviderConfigMap({
      providerRules: [
        {
          providerId,
          config: {
            group: "standard-personal",
            access: {
              type: "api-key",
              apiKeys: [{ id: "k1", apiKey, enabled: true }],
            },
          },
        },
      ],
    }),
    models: ModelConfigRules.empty(),
  };
}

test("saving new personal provider config writes auto-backup and restore swaps atomically without exposing secrets", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "lcode-provider-backup-"));
  const filePath = join(directory, "personal-providers.json");
  const repository = new NodePersonalProviderConfigRepository({
    filePath,
    pollingIntervalMs: false,
  });
  t.after(async () => {
    repository.dispose();
    await rm(directory, { recursive: true, force: true });
  });

  // Initial status before any write
  const emptyStatus = await getPersonalProviderAutoBackupStatus(filePath);
  assert.deepEqual(emptyStatus, { exists: false, updatedAtMs: null, providerCount: 0 });

  // First save creates active file without backup yet
  await repository.update(() => createConfig("provider-alpha", "sk-alpha-test-key"));
  const afterFirst = await getPersonalProviderAutoBackupStatus(filePath);
  assert.equal(afterFirst.exists, false);

  // Second save overwrites active file and creates .auto-backup.json with first config
  await repository.update(() => createConfig("provider-beta", "sk-beta-test-key"));
  const status = await getPersonalProviderAutoBackupStatus(filePath);
  assert.equal(status.exists, true);
  assert.equal(status.providerCount, 1);
  assert.equal(typeof status.updatedAtMs, "number");
  assert.equal("providers" in status, false);

  const backupRaw = await readFile(`${filePath}.auto-backup.json`, "utf8");
  assert.match(backupRaw, /provider-alpha/);
  assert.doesNotMatch(backupRaw, /provider-beta/);

  // Restore swaps active file back to alpha and saves beta into .auto-backup.json for undo
  const restored = await restorePersonalProviderAutoBackup(filePath);
  assert.deepEqual(restored, { restored: true, providerCount: 1 });

  const activeAfterRestore = await repository.read();
  assert.deepEqual(activeAfterRestore.providers.keys(), ["provider-alpha"]);

  const backupAfterRestore = await readFile(`${filePath}.auto-backup.json`, "utf8");
  assert.match(backupAfterRestore, /provider-beta/);
});
