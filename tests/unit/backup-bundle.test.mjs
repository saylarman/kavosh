import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  copyProtectedStorage,
  verifyBundle,
  verifyProtectedFileRecords,
  writeBundleManifest,
} from "../../scripts/windows/backup-bundle.mjs";

test("backup bundle verifies database and storage bytes and restores only to a new directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "kavosh-backup-test-"));
  try {
    const active = join(root, "active");
    const bundle = join(root, "backup");
    const restored = join(root, "restored");
    await mkdir(join(active, "tenant"), { recursive: true });
    await writeFile(join(active, "tenant", "fixture"), "synthetic media");
    await mkdir(bundle);
    await writeFile(
      join(bundle, "database.dump"),
      "synthetic database archive",
    );
    const entries = await copyProtectedStorage(active, join(bundle, "storage"));
    const record = {
      organizationId: "tenant",
      storageKey: "fixture",
      bytes: entries[1].bytes,
      checksum: entries[1].sha256,
    };
    assert.doesNotThrow(() => verifyProtectedFileRecords(entries, [record]));
    assert.throws(
      () => verifyProtectedFileRecords(entries, [{ ...record, bytes: 9 }]),
      /records do not match/u,
    );
    assert.throws(
      () =>
        verifyProtectedFileRecords(entries, [
          { ...record, storageKey: "missing" },
        ]),
      /records do not match/u,
    );
    await assert.rejects(verifyBundle(bundle), /incomplete/u);
    await writeBundleManifest(bundle, entries);
    assert.deepEqual(await verifyBundle(bundle), entries);
    assert.deepEqual(
      await copyProtectedStorage(join(bundle, "storage"), restored),
      entries,
    );
    await assert.rejects(copyProtectedStorage(active, restored), {
      code: "EEXIST",
    });
    await assert.rejects(
      copyProtectedStorage(active, join(active, "backup")),
      /separate/u,
    );
    await writeFile(
      join(bundle, "database.dump"),
      "synthetic altered archive!",
    );
    await assert.rejects(verifyBundle(bundle), /integrity/u);
    await writeFile(
      join(bundle, "database.dump"),
      "synthetic database archive",
    );
    await writeFile(
      join(bundle, "storage", "tenant", "fixture"),
      "altered media",
    );
    await assert.rejects(verifyBundle(bundle), /integrity/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("protected storage backup rejects a nested directory link", async () => {
  const root = await mkdtemp(join(tmpdir(), "kavosh-backup-link-test-"));
  try {
    const active = join(root, "active");
    const external = join(root, "external");
    await mkdir(active);
    await mkdir(external);
    await writeFile(join(external, "outside"), "synthetic outside media");
    await symlink(external, join(active, "redirect"), "junction");
    await assert.rejects(
      copyProtectedStorage(active, join(root, "snapshot")),
      /without links/u,
    );
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
