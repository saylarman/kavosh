import { createHash, randomUUID } from "node:crypto";
import {
  link,
  lstat,
  mkdir,
  open,
  opendir,
  realpath,
  unlink,
} from "node:fs/promises";
import { join, resolve } from "node:path";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u;
const signatures = {
  "image/png": Buffer.from("89504e470d0a1a0a", "hex"),
  "image/jpeg": Buffer.from("ffd8ff", "hex"),
  "application/pdf": Buffer.from("%PDF-"),
  "video/mp4": Buffer.from("ftyp"),
};

export function isStoredMediaType(value: string): value is MediaType {
  return Object.hasOwn(signatures, value);
}

function validMp4FileTypeBox(input: Buffer) {
  if (input.length < 16) return false;
  const size = input.readUInt32BE();
  if (size === 1) {
    if (input.length < 24) return false;
    const extendedSize = input.readBigUInt64BE(8);
    return extendedSize >= 24n && extendedSize <= BigInt(input.length);
  }
  return size >= 16 && size <= input.length;
}

async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return null;
    throw error;
  }
}

type MediaType = keyof typeof signatures;
export type StoredFile = {
  key: string;
  mime: MediaType;
  checksum: string;
  bytes: number;
};

export interface ObjectStorage {
  put(
    organizationId: string,
    mime: MediaType,
    content: Buffer,
  ): Promise<StoredFile>;
  read(organizationId: string, file: StoredFile): Promise<Buffer>;
  delete(organizationId: string, key: string): Promise<void>;
}

export class FilesystemStorage implements ObjectStorage {
  private readonly root: string;
  private readonly maxBytes: number;

  private constructor(root: string, maxBytes: number) {
    this.root = root;
    this.maxBytes = maxBytes;
  }

  static async create(root: string, maxBytes: number) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
      throw new RangeError("Invalid file size limit");
    const directory = resolve(root);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    if ((await lstat(directory)).isSymbolicLink())
      throw new Error("Storage root cannot be a link");
    return new FilesystemStorage(await realpath(directory), maxBytes);
  }

  static async inspect(root: string, maxBytes: number) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
      throw new RangeError("Invalid file size limit");
    const directory = resolve(root);
    const target = await lstat(directory);
    if (!target.isDirectory() || target.isSymbolicLink())
      throw new Error("Invalid storage root");
    return new FilesystemStorage(await realpath(directory), maxBytes);
  }

  private async directory(organizationId: string, create = false) {
    if (!uuid.test(organizationId))
      throw new Error("Invalid organization identifier");
    const directory = join(this.root, organizationId);
    if (create) await mkdir(directory, { recursive: true, mode: 0o700 });
    const target = await lstat(directory);
    if (
      !target.isDirectory() ||
      target.isSymbolicLink() ||
      (await realpath(directory)) !== directory
    ) {
      throw new Error("Invalid organization directory");
    }
    return directory;
  }

  async put(
    organizationId: string,
    mime: MediaType,
    input: Buffer,
  ): Promise<StoredFile> {
    if (input.length > this.maxBytes)
      throw new Error("File size limit exceeded");
    const signature = Object.hasOwn(signatures, mime)
      ? signatures[mime]
      : undefined;
    const signatureOffset = mime === "video/mp4" ? 4 : 0;
    if (
      !signature ||
      !input
        .subarray(signatureOffset, signatureOffset + signature.length)
        .equals(signature) ||
      (mime === "video/mp4" && !validMp4FileTypeBox(input))
    ) {
      throw new Error("File does not match an allowed media type");
    }
    const content = Buffer.from(input);
    const directory = await this.directory(organizationId, true);
    const key = randomUUID();
    const temporary = join(directory, key + ".pending");
    const handle = await open(temporary, "wx", 0o600);
    try {
      try {
        await handle.writeFile(content);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await link(temporary, join(directory, key));
    } finally {
      await unlink(temporary);
    }
    return {
      key,
      mime,
      bytes: content.length,
      checksum: createHash("sha256").update(content).digest("hex"),
    };
  }

  private async file(organizationId: string, key: string) {
    if (!uuid.test(key)) throw new Error("Invalid storage key");
    const path = join(await this.directory(organizationId), key);
    const target = await lstat(path);
    if (!target.isFile() || target.isSymbolicLink())
      throw new Error("Invalid storage object");
    return path;
  }

  async read(organizationId: string, file: StoredFile) {
    const handle = await open(await this.file(organizationId, file.key), "r");
    try {
      const { size } = await handle.stat();
      if (size !== file.bytes || size > this.maxBytes || size < 1)
        throw new Error("Stored file size mismatch");
      const content = await handle.readFile();
      if (
        content.length !== size ||
        createHash("sha256").update(content).digest("hex") !== file.checksum
      ) {
        throw new Error("Stored file checksum mismatch");
      }
      return content;
    } finally {
      await handle.close();
    }
  }

  async inventory(organizationId: string, limit: number) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000)
      throw new RangeError("Invalid inventory limit");
    const keys: string[] = [];
    let scanned = 0;
    try {
      const directory = await opendir(await this.directory(organizationId));
      for await (const entry of directory) {
        if (scanned === limit) return { keys, truncated: true };
        scanned++;
        if (
          entry.isFile() &&
          !entry.isSymbolicLink() &&
          (uuid.test(entry.name) ||
            (entry.name.endsWith(".pending") &&
              uuid.test(entry.name.slice(0, -8))))
        )
          keys.push(entry.name);
      }
    } catch (error) {
      if (!(
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "ENOENT"
      ))
        throw error;
    }
    return { keys, truncated: false };
  }

  async delete(organizationId: string, key: string) {
    await unlink(await this.file(organizationId, key));
  }

  async deleteVerified(organizationId: string, file: StoredFile) {
    const path = await this.file(organizationId, file.key);
    const staging = await statIfPresent(path + ".pending");
    if (staging) throw new Error("Evidence staging is still present");
    const identity = await lstat(path);
    await this.read(organizationId, file);
    const currentPath = await this.file(organizationId, file.key);
    const current = await lstat(currentPath);
    if (
      currentPath !== path ||
      current.dev !== identity.dev ||
      current.ino !== identity.ino ||
      current.mtimeMs !== identity.mtimeMs ||
      current.size !== identity.size
    )
      throw new Error("Storage object changed");
    await unlink(currentPath);
    return (await statIfPresent(currentPath)) ? "inconsistent" : "deleted";
  }
}
