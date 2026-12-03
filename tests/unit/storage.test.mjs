import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { FilesystemStorage } from "../../packages/storage/filesystem.ts";

test("native storage persists, verifies integrity and isolates organizations", async (context) => {
  const root = await mkdtemp(join(tmpdir(), "kavosh-storage-"));
  context.after(() => rm(root, { force: true, recursive: true }));
  const storage = await FilesystemStorage.create(root, 128);
  const organization = randomUUID();
  const content = Buffer.from("%PDF-synthetic");
  const file = await storage.put(organization, "application/pdf", content);
  const restarted = await FilesystemStorage.create(root, 128);
  assert.deepEqual(await restarted.read(organization, file), content);
  await assert.rejects(restarted.read(randomUUID(), file));
  await assert.rejects(
    restarted.read(organization, { ...file, key: "../outside" }),
    /Invalid storage key/,
  );
  await assert.rejects(
    restarted.read(organization, { ...file, checksum: "incorrect" }),
    /checksum/,
  );
  await assert.rejects(
    restarted.put(organization, "image/png", content),
    /media type/,
  );
  await assert.rejects(
    restarted.put(organization, "application/pdf", Buffer.alloc(129)),
    /size limit/,
  );
  const linkedId = randomUUID();
  await symlink(join(root, organization), join(root, linkedId), "junction");
  await assert.rejects(
    restarted.read(linkedId, file),
    /Invalid organization directory/,
  );
  await restarted.delete(organization, file.key);
  await assert.rejects(restarted.read(organization, file), { code: "ENOENT" });
});

test("read-only storage inspection does not create missing directories", async () => {
  const missing = join(tmpdir(), "kavosh-missing-" + randomUUID());
  await assert.rejects(FilesystemStorage.inspect(missing, 128), {
    code: "ENOENT",
  });
  await assert.rejects(FilesystemStorage.inspect(missing, 128), {
    code: "ENOENT",
  });
});

test("verified deletion refuses traversal, junctions and mismatched bytes", async (context) => {
  const root = await mkdtemp(join(tmpdir(), "kavosh-delete-"));
  context.after(() => rm(root, { force: true, recursive: true }));
  const storage = await FilesystemStorage.create(root, 128);
  const organization = randomUUID();
  const linkedId = randomUUID();
  const content = Buffer.from("%PDF-synthetic");
  const file = await storage.put(organization, "application/pdf", content);
  await symlink(join(root, organization), join(root, linkedId), "junction");

  await assert.rejects(
    storage.deleteVerified(linkedId, file),
    /Invalid organization directory/,
  );
  await assert.rejects(
    storage.deleteVerified(organization, { ...file, key: "../outside" }),
    /Invalid storage key/,
  );
  await assert.rejects(
    storage.deleteVerified(organization, { ...file, checksum: "incorrect" }),
    /checksum/,
  );
  assert.deepEqual(await storage.read(organization, file), content);
  assert.equal(await storage.deleteVerified(organization, file), "deleted");
  await assert.rejects(storage.read(organization, file), { code: "ENOENT" });
});
