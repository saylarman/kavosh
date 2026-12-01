import { readdir, unlink } from "node:fs/promises";
import { basename, join } from "node:path";

export default async function cleanup() {
  const directory = process.env.KAVOSH_TEST_MAIL_CAPTURE;
  if (
    !directory ||
    !/^kavosh-test-mail-[A-Za-z0-9]+$/u.test(basename(directory))
  )
    return;
  for (const name of await readdir(directory)) {
    if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.json$/u.test(name))
      await unlink(join(directory, name));
  }
}
