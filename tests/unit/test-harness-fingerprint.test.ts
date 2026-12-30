import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { workspaceFingerprint } from "../../scripts/test/run";

test("fingerprint E2E detecta contenido, archivos nuevos, borrados, plantilla y modo", () => {
  const root = mkdtempSync(join(existsSync("/tmp/opencode") ? "/tmp/opencode" : tmpdir(), "e2e-fingerprint-"));
  try {
    execFileSync("git", ["init", "-q", root]);
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, ".gitignore"), "src/ignored.ts\n");
    writeFileSync(join(root, "src", "tracked.ts"), "initial");
    execFileSync("git", ["add", "src/tracked.ts"], { cwd: root });
    const fingerprint = () => workspaceFingerprint(root, "norte-barberia", false);
    const initial = fingerprint();
    assert.equal(fingerprint(), initial);
    writeFileSync(join(root, "src", "tracked.ts"), "first");
    const first = fingerprint();
    writeFileSync(join(root, "src", "tracked.ts"), "other");
    const second = fingerprint();
    assert.notEqual(first, initial);
    assert.notEqual(first, second);
    writeFileSync(join(root, "src", "ignored.ts"), "ignored");
    assert.equal(fingerprint(), second);
    writeFileSync(join(root, "src", "new.ts"), "new");
    const added = fingerprint();
    assert.notEqual(added, second);
    rmSync(join(root, "src", "tracked.ts"));
    assert.notEqual(fingerprint(), added);
    assert.notEqual(workspaceFingerprint(root, "centro-estetica", false), fingerprint());
    assert.notEqual(workspaceFingerprint(root, "norte-barberia", true), fingerprint());
    writeFileSync(join(root, "src", ".env.local"), "secret");
    assert.throws(fingerprint, /credenciales/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
