import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';

const outFile = join(tmpdir(), `nomor-parkir-printer-test-${Date.now()}.mjs`);

try {
  await build({
    entryPoints: ['tests/escposRawbt.test.ts'],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    banner: {
      js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
    },
  });

  execFileSync(process.execPath, ['--test', outFile], {
    stdio: 'inherit',
  });
} finally {
  rmSync(outFile, { force: true });
}
