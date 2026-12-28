import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// packages.sh regenera el manifiesto con pi-manifest.mjs. Si difiere del de package.json, el siguiente install cambia lo que carga pi.
test("el manifiesto que genera packages.sh es el de package.json", () => {
	const generated = JSON.parse(execFileSync("node", ["pi-manifest.mjs"], { encoding: "utf8" })).pi;
	assert.deepEqual(generated, JSON.parse(readFileSync("package.json", "utf8")).pi);
});
