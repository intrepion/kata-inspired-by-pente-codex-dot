import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { createInstrumenter } from 'istanbul-lib-instrument';
import libCoverage from 'istanbul-lib-coverage';
import ts from 'typescript';

const root = new URL('../../', import.meta.url);
const files = ['src/ai.ts', 'src/game.ts', 'src/main.ts', 'src/worker.ts'];
const localFiles = ['restart.cjs', 'serve.cjs'];
const runtime = new Map();
const zero = {};
const out = process.env.TIDE_STONE_COVERAGE_DIR;
for (const file of files) {
  const url = new URL(file, root);
  const instrumenter = createInstrumenter({
    esModules: true, parserPlugins: ['typescript'], compact: false,
    coverageGlobalScope: 'globalThis', coverageGlobalScopeFunc: false,
  });
  const code = instrumenter.instrumentSync(fs.readFileSync(url, 'utf8'), file);
  zero[file] = instrumenter.lastFileCoverage();
  if (out) {
    let source;
    try { source = stripTypeScriptTypes(code); }
    catch (error) {
      if (error.code !== 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX') throw error;
      const result = ts.transpileModule(code, {
        fileName: file, reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
      });
      if (result.diagnostics?.some(d => d.category === ts.DiagnosticCategory.Error)) throw new Error('Unable to emit ' + file);
      source = result.outputText;
    }
    runtime.set(url.href, source);
  }
}
for (const file of localFiles) {
  const instrumenter = createInstrumenter({
    esModules: false, coverageGlobalScope: 'globalThis', coverageGlobalScopeFunc: false,
  });
  instrumenter.instrumentSync(fs.readFileSync(new URL(file, root), 'utf8'), file);
  zero[file] = instrumenter.lastFileCoverage();
}
if (out) {
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier === './style.css' && context.parentURL === new URL('src/main.ts', root).href) {
        return { url: 'data:text/javascript,', shortCircuit: true };
      }
      if (context.parentURL?.startsWith('file:') && specifier.startsWith('.') && !path.extname(specifier)) {
        const exact = new URL(specifier + '.ts', context.parentURL);
        if (runtime.has(exact.href)) return next(specifier + '.ts', context);
      }
      return next(specifier, context);
    },
    load(url, context, next) {
      if (runtime.has(url)) return { format: 'module', source: runtime.get(url), shortCircuit: true };
      return next(url, context);
    },
  });
  process.on('exit', () => fs.writeFileSync(
    path.join(out, process.pid + '.json'), JSON.stringify(globalThis.__coverage__ ?? {}),
  ));
} else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-stone-coverage-'));
  try {
    const run = spawnSync(process.execPath, ['--import', fileURLToPath(import.meta.url), '--test',
      'tests/ai.test.ts', 'tests/game.test.ts', 'tests/simulation.test.ts',
      'tests/coverage/entry.test.mjs', 'tests/coverage/worker.test.mjs',
      'tests/coverage/launcher.test.cjs'],
    { cwd: root, stdio: 'inherit', env: { ...process.env, TIDE_STONE_COVERAGE_DIR: dir } });
    if (run.error) throw run.error;
    if (run.status !== 0) throw new Error('Tide & Stone tests failed.');
    for (const scenario of ['both', 'ink', 'line', 'ink-line', 'capture', 'bad-save', 'worker-constructor']) {
      const result = spawnSync(process.execPath, ['--import', fileURLToPath(import.meta.url),
        '--test', 'tests/coverage/entry.test.mjs'], {
        cwd: root, stdio: 'inherit',
        env: { ...process.env, TIDE_STONE_COVERAGE_DIR: dir, TIDE_STONE_ENTRY_CASE: scenario },
      });
      if (result.error) throw result.error;
      if (result.status !== 0) throw new Error('Tide & Stone entry scenario failed: ' + scenario);
    }
    const map = libCoverage.createCoverageMap(zero);
    const observed = new Set();
    for (const file of fs.readdirSync(dir)) {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      for (const name of Object.keys(raw)) {
        if (!Object.hasOwn(zero, name)) throw new Error('Unexpected source: ' + name);
        observed.add(name);
      }
      map.merge(raw);
    }
    if (observed.size !== files.length + localFiles.length) throw new Error('Missing authored runtime observations.');
    for (const kind of ['lines', 'branches']) {
      const { covered, total } = map.getCoverageSummary()[kind];
      console.log(`First-party app ${kind}: ${covered}/${total} (${(100 * covered / total).toFixed(2)}%)`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
