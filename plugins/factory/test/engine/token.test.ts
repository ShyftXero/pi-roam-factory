// The small program that makes an app's token, run for real: a played curl answers in GitHub's place.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { type Account, NO_ACCOUNTS } from "../../accounts.ts";
import { askRest } from "../../engine/gh.ts";
import type { RunProgram } from "../../engine/run.ts";
import { as } from "../../engine/sign-in-as.ts";
import { ASKS_FOR_A_PAUSE, Trouble } from "../../engine/trouble.ts";

/** What gh is then asked with, or why it isn't: `answer` is GitHub's to each question, with its number on the last line. */
async function signsIn(t: TestContext, answer: string): Promise<string> {
	const folder = mkdtempSync(join(tmpdir(), "token-"));
	t.after(() => rmSync(folder, { recursive: true }));
	const key = join(folder, "made-up.pem");
	const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
	writeFileSync(key, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
	writeFileSync(join(folder, "answer"), answer);
	writeFileSync(join(folder, "curl"), `#!/bin/sh\ncat > /dev/null\ncat "${folder}/answer"\n`, { mode: 0o700 });
	const account: Account = { kind: "app", name: "shop-app", app: "11", key, id: 1 };
	const run: RunProgram = async ({ program, args, env }) => {
		if (program === "gh") return { code: 0, stdout: JSON.stringify(env?.GH_TOKEN), stderr: "" };
		const { status, stdout, stderr } = spawnSync(program, args, {
			env: { ...process.env, PATH: `${folder}:${process.env.PATH}` },
			encoding: "utf8",
		});
		return { code: status ?? 1, stdout, stderr };
	};
	const its = as(run, { name: "acme/shop", accounts: { ...NO_ACCOUNTS, dev: [account] } }, "dev");
	return (await askRest(its, "user")).text;
}

const refusal = (message: string) => JSON.stringify({ message, documentation_url: "https://docs.github.com" }, null, 2);

it("a token is read out of GitHub's answer", async (t) => {
	assert.equal(await signsIn(t, '{\n  "id": 7,\n  "token": "made-up",\n  "permissions": {}\n}\n201'), "made-up");
});

it("a refusal for good says GitHub's reason, and a pause is known by it", async (t) => {
	await assert.rejects(signsIn(t, `${refusal("This installation has been suspended")}\n403`), (error) => {
		assert.ok(error instanceof Trouble && !error.retry);
		assert.match(error.message, /no sign-in as shop-app: returned error: 403: This installation has been suspended/);
		return true;
	});
	for (const [message, code] of [
		[
			`API rate limit exceeded for installation ID 7. ${"If you reach out to GitHub Support, say so. ".repeat(9)}`,
			403,
		],
		["You have exceeded a secondary rate limit.", 403],
	] as const)
		await assert.rejects(signsIn(t, `${refusal(message)}\n${code}`), { message: ASKS_FOR_A_PAUSE, retry: true });
	for (const code of [429, 502])
		await assert.rejects(signsIn(t, `<html>\n${code}`), (error) => error instanceof Trouble && error.retry);
});

it("an answer without a number on its last line is no status, and nothing of it is said", async (t) => {
	await assert.rejects(signsIn(t, '{\n  "id": 7,\n  "token": "made-up"}'), (error) => {
		assert.ok(error instanceof Error);
		assert.match(error.message, /GitHub gave no status/);
		assert.doesNotMatch(error.message, /made-up/);
		return true;
	});
});
