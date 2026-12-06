const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { createRequire } = require("node:module");
const deps = createRequire(
  path.resolve(__dirname, "../../tools/coverage/package.json"),
);
const { createInstrumenter } = deps("istanbul-lib-instrument");
// Every OS-facing dependency is replaced; this never opens a port, writes a PID file, or signals a process.
const coverage = (globalThis.__coverage__ ??= {});
const deny = (name) => {
  throw Error("Unexpected dependency: " + name);
};
function launch(file, modules, globals = {}) {
  const code = createInstrumenter({
    esModules: false,
    coverageGlobalScope: "globalThis",
    coverageGlobalScopeFunc: false,
  }).instrumentSync(readFileSync(file, "utf8"), file);
  vm.runInNewContext(
    code,
    {
      require: (name) =>
        Object.hasOwn(modules, name) ? modules[name] : deny(name),
      __dirname: "/isolated/tide",
      __coverage__: coverage,
      ...globals,
    },
    { filename: file, timeout: 1000 },
  );
}
for (const row of [
  { name: "first start" },
  { name: "invalid old PID", pid: "1" },
  { name: "unrelated listener", pid: "42", command: "node /other/serve.cjs" },
  {
    name: "old launcher session",
    pid: "42",
    command: "node /isolated/tide/serve.cjs",
    terminate: true,
  },
  { name: "old process already gone", pid: "42", psError: true },
  {
    name: "old process exits during restart",
    pid: "42",
    command: "node /isolated/tide/serve.cjs",
    terminate: true,
    killError: true,
  },
])
  test(row.name, () => {
    const calls = [];
    const pidFile = "/tmp/tide-stone-5204.pid",
      logFile = "/tmp/tide-stone-5204.log";
    launch(
      "restart.cjs",
      {
        "node:path": path.posix,
        "node:fs": {
          existsSync(name) {
            assert.equal(name, pidFile);
            return row.pid !== undefined;
          },
          readFileSync(name, encoding) {
            assert.equal(name, pidFile);
            assert.equal(encoding, "utf8");
            return row.pid;
          },
          openSync(name, mode) {
            assert.equal(name, logFile);
            assert.equal(mode, "a");
            return 9;
          },
          writeFileSync(name, pid) {
            assert.equal(name, pidFile);
            assert.equal(pid, "123");
            calls.push("pid");
          },
        },
        "node:child_process": {
          execFileSync(command, args, options) {
            assert.equal(command, "ps");
            assert.deepEqual([...args], ["-p", "42", "-o", "command="]);
            assert.equal(options.encoding, "utf8");
            if (row.psError) throw Error("gone");
            return row.command + "\n";
          },
          spawn(command, args, options) {
            assert.equal(command, "node-test-double");
            assert.deepEqual([...args], ["/isolated/tide/serve.cjs"]);
            assert.equal(options.detached, true);
            assert.deepEqual([...options.stdio], ["ignore", 9, 9]);
            calls.push("spawn");
            return {
              pid: 123,
              unref() {
                calls.push("unref");
              },
            };
          },
        },
      },
      {
        process: {
          execPath: "node-test-double",
          kill(pid, sig) {
            assert.equal(pid, 42);
            assert.equal(sig, "SIGTERM");
            calls.push("kill");
            if (row.killError) throw Error("gone");
          },
        },
        setTimeout(fn, ms) {
          assert.equal(ms, 250);
          fn();
        },
        console: { log() {} },
      },
    );
    assert.deepEqual(calls, [
      ...(row.terminate ? ["kill"] : []),
      "spawn",
      "unref",
      "pid",
    ]);
  });
test("static server serves the entry and assets, or returns not found", () => {
  let handle;
  launch(
    "serve.cjs",
    {
      "node:path": path.posix,
      "node:http": {
        createServer(fn) {
          handle = fn;
          return {
            listen(port, host, ready) {
              assert.equal(port, 5204);
              assert.equal(host, "127.0.0.1");
              ready();
            },
          };
        },
      },
      "node:fs": {
        readFile(file, callback) {
          assert.ok(file.startsWith("/isolated/tide/dist/"));
          if (file.endsWith("missing")) callback(Error("missing"));
          else callback(null, "fixture " + file);
        },
      },
    },
    { URL, console: { log() {} } },
  );
  for (const [url, code, type] of [
    ["/", 200, "text/html; charset=utf-8"],
    ["/bundle.js", 200, "text/javascript; charset=utf-8"],
    ["/data.bin", 200, "application/octet-stream"],
    ["/missing", 404],
    ["/%", 400],
  ]) {
    const result = {};
    handle(
      { url },
      {
        writeHead(status, headers) {
          Object.assign(result, { status, headers });
        },
        end(body) {
          result.body = body;
        },
      },
    );
    assert.equal(result.status, code);
    if (code === 200) {
      assert.equal(result.headers["Content-Type"], type);
      assert.equal(result.headers["Cache-Control"], "no-store");
      assert.equal(result.headers["X-Content-Type-Options"], "nosniff");
      assert.match(result.body, /^fixture /);
    }
    if (code === 404) assert.equal(result.body, "Not found");
  }
});
