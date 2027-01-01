// Whom the factory is on GitHub, by role: its reviews, its pull requests and its merges, each as the account chosen for
// it; the next one where GitHub refuses; and never anybody else.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { type Account, NO_ACCOUNTS } from "../../accounts.ts";
import { Answer } from "../../engine/answer.ts";
import { readRepository } from "../../engine/github.ts";
import { committerOf, isOurs, ownLogins } from "../../engine/own-logins.ts";
import { People } from "../../engine/people.ts";
import { as, provenAccount, signInFolder } from "../../engine/sign-in-as.ts";
import { HEAD_1, type PlayedPull } from "./played-github.ts";
import { CHANGES, kinds, PASS, Shop } from "./shop.ts";
import { ALL, app, BUILDER, KEEPER, knows, REVIEWER } from "./signed-in.ts";

function shopOf(t: TestContext, accounts = ALL, merge: "ask" | "by-itself" = "by-itself") {
	const shop = new Shop(t);
	shop.settings = { ...shop.settings, merge, accounts };
	return { shop, calls: knows(shop, ...accounts.dev, ...accounts.review, ...accounts.general) };
}
const marksOf = ({ statuses }: Shop) => statuses.map(({ context, state }) => `${context} ${state}`);
const BLOCKED = { mergeStateStatus: "BLOCKED" } as Partial<PlayedPull>;

describe("a review", () => {
	it("is posted by the reviewer, once, with its check, and the merge is the keeper's", async (t) => {
		const { shop, calls } = shopOf(t);
		shop.addPull();
		await shop.tick("review");
		const before = shop.items;
		await shop.finish("review", 12, PASS);
		shop.items = before;
		await shop.finish("review", 12, PASS);
		await shop.tick("ship");
		assert.deepEqual(calls.written.slice(0, 2), [
			"shop-review[bot] repos/acme/shop/pulls/12/reviews",
			`shop-review[bot] repos/acme/shop/statuses/${HEAD_1}`,
		]);
		assert.equal(calls.written.filter((line) => line.endsWith("/reviews")).length, 1, "known again as its own");
		assert.equal(calls.written.at(-1), "shop-keeper[bot] repos/acme/shop/pulls/12/merge");
		assert.ok(marksOf(shop).every((mark) => mark === "review/shop-review success"));
	});

	it("that finds something sets the check to failed, and its findings are known as the factory's", async (t) => {
		const { shop } = shopOf(t);
		shop.addPull();
		await shop.tick("review");
		await shop.finish("review", 12, CHANGES);
		assert.deepEqual(marksOf(shop), ["review/shop-review failure"]);
		assert.deepEqual(kinds(await shop.tick("ship")), ["start"]);
	});

	it("by a user of GitHub, or by nobody chosen, sets no check", async (t) => {
		const user: Account = { kind: "user", name: "robin", id: 5 };
		for (const accounts of [{ ...ALL, review: [user] }, NO_ACCOUNTS]) {
			const { shop } = shopOf(t, accounts);
			shop.addPull();
			await shop.tick("review");
			await shop.finish("review", 12, PASS);
			assert.deepEqual(shop.statuses, []);
		}
	});
});

describe("what passed before the reviewer had an account", () => {
	/** #12, passed by the machine's own sign-in and held back by a rule. */
	async function passedBefore(t: TestContext) {
		const { shop, calls } = shopOf(t, NO_ACCOUNTS);
		shop.addPull(BLOCKED);
		await shop.tick("review");
		await shop.finish("review", 12, PASS);
		assert.equal(shop.item(12).state, "ready");
		shop.settings = { ...shop.settings, accounts: ALL };
		const known = knows(shop, BUILDER, REVIEWER, KEEPER);
		return { shop, calls: known, before: calls };
	}

	it("gets no check for that, but a review by it", async (t) => {
		const { shop } = await passedBefore(t);
		await shop.tick("ship");
		assert.deepEqual(shop.statuses, []);
		assert.deepEqual(kinds(await shop.tick("review")), ["start"]);
		await shop.finish("review", 12, PASS);
		assert.deepEqual(marksOf(shop), ["review/shop-review success"]);
		assert.deepEqual(kinds(await shop.tick("review")), [], "once is enough");
	});

	it("is left alone where no rule holds it back", async (t) => {
		const { shop } = shopOf(t, NO_ACCOUNTS, "ask");
		shop.addPull();
		await shop.tick("review");
		await shop.finish("review", 12, PASS);
		shop.settings = { ...shop.settings, accounts: ALL };
		knows(shop, BUILDER, REVIEWER, KEEPER);
		assert.deepEqual(kinds(await shop.tick("review")), []);
	});

	it("gets a check that GitHub didn't take the first time", async (t) => {
		const { shop } = shopOf(t);
		shop.addPull(BLOCKED);
		await shop.tick("review");
		shop.refusals["/statuses/"] = { stderr: "HTTP 422: no" };
		const { warnings } = await shop.finish("review", 12, PASS);
		assert.match(JSON.stringify(warnings), /the reviewer's check isn't set/);
		delete shop.refusals["/statuses/"];
		await shop.tick("ship");
		assert.deepEqual(marksOf(shop), ["review/shop-review success"]);
	});
});

describe("several accounts for a role", () => {
	const SPARE = app("shop-spare", "44");
	const asked = { program: "gh", args: ["api", "user"], timeoutMs: 1000 } as const;
	/** Who did it, where the first is refused with `why`; or the last words. */
	async function who(t: TestContext, why: string) {
		const shop = new Shop(t);
		const calls = knows(shop, BUILDER, SPARE);
		calls.refused.set("shop-dev[bot]", why);
		const run = as(shop.run, { name: `acme/${t.name}`, accounts: { ...NO_ACCOUNTS, dev: [BUILDER, SPARE] } }, "dev");
		const { code, stdout, stderr } = await run(asked);
		return code === 0 ? JSON.parse(stdout).login : stderr;
	}

	it("take turns where GitHub refuses the first", async (t) => {
		for (const why of [
			"HTTP 403: Resource not accessible by integration",
			"gh: Bad credentials (HTTP 401)",
			"HTTP 429",
		])
			assert.equal(await who(t, why), "shop-spare[bot]");
	});

	it("don't where the thing itself is wrong: that may have been done", async (t) => {
		assert.match(await who(t, "HTTP 422: Validation Failed"), /422/);
		assert.match(await who(t, "HTTP 502: Bad gateway"), /502/);
	});

	it("never end at the machine's own sign-in", async (t) => {
		const shop = new Shop(t);
		const calls = knows(shop, BUILDER);
		calls.without.add("shop-dev[bot]");
		const run = as(shop.run, { name: "acme/none", accounts: { ...NO_ACCOUNTS, dev: [BUILDER] } }, "dev");
		const { code, stderr } = await run(asked);
		assert.deepEqual([code, stderr], [1, "no sign-in as shop-dev: its key can't be read"]);
	});

	it("have a token made once for many calls, and leave other programs alone", async (t) => {
		const shop = new Shop(t);
		const calls = knows(shop, BUILDER);
		const run = as(shop.run, { name: "acme/often", accounts: { ...NO_ACCOUNTS, dev: [BUILDER] } }, "dev");
		for (let i = 0; i < 3; i++) await run(asked);
		await run({ program: "sh", args: ["-c", "true"], timeoutMs: 1000 });
		assert.deepEqual(calls.made, ["shop-dev[bot]"]);
	});
});

describe("whose word it is", () => {
	const wrote = (type: string, login: string) =>
		new Answer({ author: { __typename: type, login }, authorAssociation: "NONE", lastEditedAt: null });
	const own = ownLogins({ ...NO_ACCOUNTS, review: [REVIEWER] });

	it("is the factory's for its accounts, never for a user of an app's name", async (t) => {
		const people = new People(new Shop(t).run, "acme/shop", [], own);
		assert.equal(await people.wrote(wrote("Bot", "shop-review")), true);
		assert.equal(await people.wrote(wrote("User", "shop-review")), false);
		assert.equal(await people.wrote(wrote("Bot", "other")), false);
	});

	it("doesn't make an issue of its accounts one to build unasked", async (t) => {
		const people = new People(new Shop(t).run, "acme/shop", [], own);
		assert.equal(await people.wroteIssue(wrote("Bot", "shop-review")), false);
	});

	it("also in the words of REST", async (t) => {
		const people = new People(new Shop(t).run, "acme/shop", [], own);
		const inRest = (login: string) => new Answer({ user: { type: "Bot", login }, author_association: "NONE" });
		assert.equal(await people.wroteInRest(inRest("shop-review[bot]")), true);
		assert.equal(await people.wroteIssueInRest(inRest("shop-review[bot]")), false);
	});

	it("is told by its name there, and by the viewer's", () => {
		const repository = { viewer: "dana", accounts: ALL };
		const of = ["dana", "shop-dev[bot]", "Shop-Dev[bot]", "shop-dev", null].map((login) => isOurs(repository, login));
		assert.deepEqual(of, [true, true, true, false, false]);
	});
});

describe("an account somebody names", () => {
	const line = "shop-dev 11 ~/keys/shop-dev.pem";
	const prove = (shop: Shop, text = line, where = ["acme/shop"]) => provenAccount(shop.run, text, "dev", where);

	it("is tried in each repository", async (t) => {
		const shop = new Shop(t);
		const calls = knows(shop, BUILDER);
		assert.deepEqual(await prove(shop, line, ["acme/shop", "acme/bakery"]), { ...BUILDER, id: 42 });
		assert.equal(calls.made.length, 2);
	});

	it("is refused without a repository, without a key, and under another name", async (t) => {
		const shop = new Shop(t);
		const calls = knows(shop, BUILDER);
		await assert.rejects(prove(shop, line, []), /Add a repository first/);
		await assert.rejects(
			prove(shop, "other 11 ~/keys/shop-dev.pem"),
			/That sign-in is shop-dev\[bot\], not other\[bot\]/,
		);
		calls.without.add("shop-dev[bot]");
		await assert.rejects(prove(shop), /acme\/shop: no sign-in as shop-dev: its key can't be read/);
	});

	it("is refused where the app may not write, or GitHub's answer is no token", async () => {
		const says = (stdout: string) => async () => ({ code: 0, stdout, stderr: "" });
		const lacks = says(JSON.stringify({ token: "t", permissions: { contents: "read" } }));
		await assert.rejects(
			provenAccount(lacks, line, "dev", ["acme/shop"]),
			/may not write contents and pull_requests/,
		);
		for (const text of ["{}", "no JSON"])
			await assert.rejects(provenAccount(says(text), line, "dev", ["acme/shop"]), /GitHub gave no token/);
	});
});

it("a session's folder signs in and commits as who builds, and no longer once that is taken back", async (t) => {
	const folder = mkdtempSync(join(tmpdir(), "signed-in-"));
	t.after(() => rmSync(folder, { recursive: true }));
	const git = (...args: string[]) => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8" });
	git("init", "--quiet");
	git("config", "extensions.worktreeConfig", "true");
	const shop = new Shop(t);
	const repository = { ...(await readRepository(shop.run, "acme/shop")), accounts: ALL };
	await signInFolder(shop.run, folder, repository);
	assert.deepEqual(committerOf(repository), {
		name: "shop-dev[bot]",
		email: "11+shop-dev[bot]@users.noreply.github.com",
	});
	assert.equal(git("config", "user.name").trim(), "shop-dev[bot]");
	assert.match(
		git("config", "--get-all", "credential.https://github.com.helper"),
		/(^|\n)\n!sh '.*factory-sign-in'\n$/,
	);
	await signInFolder(shop.run, folder, { ...repository, accounts: NO_ACCOUNTS });
	assert.doesNotMatch(git("config", "--list"), /shop-dev|factory-sign-in/);
	await signInFolder(shop.run, folder, { ...repository, isPublic: true });
	assert.doesNotMatch(git("config", "--list"), /shop-dev|factory-sign-in/, "a public one sends nothing itself");
});
