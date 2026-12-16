import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

async function assertDirectory(path) {
  if (!(await lstat(path)).isDirectory())
    throw new Error("Expected a regular directory without links.");
}

async function regularFile(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.nlink !== 1)
    throw new Error("Backup files must be regular files without links.");
  return info;
}

async function fingerprint(path) {
  const { size } = await regularFile(path);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return { bytes: size, sha256: hash.digest("hex") };
}

async function scanStorage(root, destination, parts = []) {
  const current = join(root, ...parts);
  await assertDirectory(current);
  const entries = [];
  for (const name of (await readdir(current)).sort()) {
    const child = [...parts, name];
    const path = join(root, ...child);
    const key = child.join("/");
    if ((await lstat(path)).isDirectory()) {
      if (destination)
        await mkdir(join(destination, ...child), { mode: 0o700 });
      entries.push({ key, directory: true });
      entries.push(...(await scanStorage(root, destination, child)));
    } else {
      const source = await fingerprint(path);
      if (destination) {
        const target = join(destination, ...child);
        await copyFile(path, target, constants.COPYFILE_EXCL);
        if (
          JSON.stringify(await fingerprint(target)) !== JSON.stringify(source)
        )
          throw new Error(
            "Protected storage changed while it was being copied.",
          );
      }
      entries.push({ key, ...source });
    }
  }
  return entries;
}

function isWithin(parent, child) {
  const path = relative(parent, child);
  return (
    path === "" ||
    (!isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep))
  );
}

async function prospectivePath(path) {
  const current = resolve(path);
  try {
    return await realpath(current);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const parent = dirname(current);
    if (parent === current) throw error;
    return join(await prospectivePath(parent), relative(parent, current));
  }
}

export async function assertSeparatePaths(first, second) {
  const [left, right] = await Promise.all([
    prospectivePath(first),
    prospectivePath(second),
  ]);
  if (isWithin(left, right) || isWithin(right, left))
    throw new Error("Backup, live storage and restore paths must be separate.");
}

export async function copyProtectedStorage(source, destination) {
  await assertSeparatePaths(source, destination);
  await assertDirectory(source);
  await mkdir(destination, { mode: 0o700 });
  return scanStorage(source, destination);
}

export async function writeBundleManifest(directory, storage) {
  const database = await fingerprint(join(directory, "database.dump"));
  if (!database.bytes) throw new Error("The PostgreSQL dump is empty.");
  const manifest = { format: 1, database, storage };
  await writeFile(
    join(directory, "manifest.json"),
    JSON.stringify(manifest) + "\n",
    { flag: "wx", mode: 0o600 },
  );
}

export async function verifyBundle(directory) {
  await assertDirectory(directory);
  const layout = (await readdir(directory)).sort();
  if (layout.join("|") !== "database.dump|manifest.json|storage")
    throw new Error("The backup bundle is incomplete or has unexpected files.");
  const manifestPath = join(directory, "manifest.json");
  await regularFile(manifestPath);
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch {
    throw new Error("Invalid backup manifest.");
  }
  const [database, storage] = await Promise.all([
    fingerprint(join(directory, "database.dump")),
    scanStorage(join(directory, "storage")),
  ]);
  if (
    !database.bytes ||
    JSON.stringify(manifest) !==
      JSON.stringify({ format: 1, database, storage })
  )
    throw new Error("Backup integrity verification failed.");
  return storage;
}

export function verifyProtectedFileRecords(entries, records) {
  const files = new Map(
    entries
      .filter((entry) => !entry.directory)
      .map((entry) => [entry.key, entry]),
  );
  for (const { organizationId, storageKey, bytes, checksum } of records) {
    const file = files.get(organizationId + "/" + storageKey);
    if (!file || file.bytes !== bytes || file.sha256 !== checksum)
      throw new Error(
        "Attached protected-file records do not match the stored bytes.",
      );
  }
}
