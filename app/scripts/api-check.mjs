// Regenerates the API client from contract/openapi.yaml into a temporary folder and
// fails when it differs from the committed src/app/api/generated/ (architecture.md §2, §9).
// Node only, so it runs the same on Windows, macOS and Linux.
//
// Usage: node scripts/api-check.mjs [--input <contract file>]
// --input checks against another copy of the contract (for example an edited copy, to see
// which generated files a contract change would touch). The default is the input in
// ng-openapi-gen.json (../contract/openapi.yaml).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(fileURLToPath(import.meta.url), '..', '..');
const committedDir = join(appDir, 'src', 'app', 'api', 'generated');
const tempDir = mkdtempSync(join(tmpdir(), 'api-check-'));
const generator = join(appDir, 'node_modules', 'ng-openapi-gen', 'lib', 'index.js');

const inputFlag = process.argv.indexOf('--input');
const inputArgs = [];
if (inputFlag !== -1) {
  const input = process.argv[inputFlag + 1];
  if (!input) {
    console.error('api:check: --input needs a file path.');
    process.exit(2);
  }
  inputArgs.push('--input', resolve(input));
}

function listFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(dir, full).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

let failed = false;
try {
  const result = spawnSync(
    process.execPath,
    [generator, '--config', join(appDir, 'ng-openapi-gen.json'), ...inputArgs, '--output', tempDir],
    { cwd: appDir, stdio: 'inherit' },
  );
  if (result.status !== 0) {
    console.error('api:check: the generator failed.');
    process.exit(result.status ?? 1);
  }

  let committed = [];
  try {
    committed = listFiles(committedDir);
  } catch {
    console.error('api:check: src/app/api/generated/ is missing. Run "npm run api:generate".');
    process.exit(1);
  }
  const fresh = listFiles(tempDir);
  const all = [...new Set([...committed, ...fresh])].sort();
  for (const file of all) {
    if (!committed.includes(file)) {
      console.error(`DRIFT: missing from the committed client: ${file}`);
      failed = true;
    } else if (!fresh.includes(file)) {
      console.error(`DRIFT: no longer generated from the contract: ${file}`);
      failed = true;
    } else if (
      readFileSync(join(committedDir, file), 'utf8') !== readFileSync(join(tempDir, file), 'utf8')
    ) {
      console.error(`DRIFT: differs from the contract: ${file}`);
      failed = true;
    }
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

if (failed) {
  console.error('api:check: the generated client is out of date. Run "npm run api:generate".');
  process.exit(1);
}
console.log('api:check: the generated client matches contract/openapi.yaml.');
