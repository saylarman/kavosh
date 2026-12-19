#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
source scripts/linux/common.sh
[[ $# == 2 && $1 == --quiesced && $2 != *.dump ]] || { echo 'Stop all writers. Supply --quiesced NEW_BUNDLE_PATH'; exit 1; }
node --env-file=.env scripts/windows/archive.mjs backup "$(command -v pg_dump)" "$2" --quiesced
if [[ -f RELEASE-MANIFEST.json ]] && ! grep -Fq '$Format:' RELEASE-MANIFEST.json; then
  node --env-file=.env --input-type=module - "$2" <<'JS'
import fs from "node:fs";
import pg from "pg";
import {createHash} from "node:crypto";
const bundle=process.argv[2];
const {commit}=JSON.parse(fs.readFileSync("RELEASE-MANIFEST.json"));
if (!/^[a-f0-9]{40}$/.test(commit)) throw Error("Require archived release commit");
const db=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
try {
  await db.connect();
  const result=await db.query("SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name DESC LIMIT 1");
  const metadata={commit,createdAt:new Date().toISOString(),migration:result.rows[0].migration_name,
    manifestSha256:createHash("sha256").update(fs.readFileSync(bundle+"/manifest.json")).digest("hex")};
  fs.writeFileSync(bundle+".metadata.json", JSON.stringify(metadata)+"\n", {flag:"wx",mode:0o600});
} catch {
  console.error("Could not record backup metadata.");
  process.exitCode=1;
} finally { await db.end(); }
JS
fi
