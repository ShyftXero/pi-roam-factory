// Who approves what passed its review: the first account chosen for it that didn't open the pull request, once, for exactly
// that commit, right before the factory merges it, and never anybody else.
import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { fitsIn } from "../../engine/hindrances.ts";
import { look } from "../../engine/look.ts";
import { approvalsOf, DEMANDED, dismiss, meanwhile, PERSON, passes, retarget, SPARE, shopOf } from "./approving.ts";
import { by, COLLEAGUE, HEAD_1, HEAD_2, nodes, OWNER, said } from "./played-github.ts";
import { nameForASecondLook } from "./samples.ts";
import { CHANGES, kinds, PASS, Shop, startOf } from "./shop.ts";
import { ALL, app, BUILDER, KEEPER, knows, REVIEWER } from "./signed-in.ts";

const GIVEN = [["shop-review", HEAD_1, "APPROVED"]];
const BY_OWNER = { ...by(OWNER), ...DEMANDED };
const APPROVE = '"event":"APPROVE"';

describe("an approval", () => {
	it("is given right before the merge, with the line that says which commit, and not at the end of the review", async (t) => {
		const { shop, pull, calls } = shopOf(t, [REVIEWER, PERSON]);
		await passes(shop);
		assert.deepEqual(approvalsOf(shop), []);
		const { warnings } = await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), GIVEN);
		assert.match(pull.own.nodes.at(-1)!.body, new RegExp(`\nVERDICT: ship @ ${HEAD_1}$`));
		assert.deepEqual(calls.written.slice(-2), [
			"shop-review[bot] repos/acme/shop/pulls/12/reviews",
			"shop-keeper[bot] repos/acme/shop/pulls/12/merge",
		]);
		assert.deepEqual([pull.ended, shop.item(12).state, warnings], ["merged", "merged", []]);
	});

	it("isn't given where none is demanded", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER], { values: by("shop-dev[bot]") });
		await passes(shop);
		await shop.tick("ship");
		assert.deepEqual([pull.ended, approvalsOf(shop)], ["merged", []]);
	});

	it("is given, too, where accounts are chosen for nothing but approving", async (t) => {
		const { shop, pull } = shopOf(t, [SPARE], { values: BY_OWNER });
		shop.settings = { ...shop.settings, accounts: { dev: [], review: [], approve: [SPARE], general: [] } };
		await passes(shop);
		await shop.tick("ship");
		assert.deepEqual([pull.ended, approvalsOf(shop)], ["merged", [["shop-spare", HEAD_1, "APPROVED"]]]);
	});

	it("comes only after a second look, and so does the reviewer's check", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		nameForASecondLook(shop, "src/pay\n");
		shop.files.set(12, [{ filename: "src/pay/voucher.py", status: "modified", patch: "@@ -1 +1 @@\n-a\n+b" }]);
		await passes(shop);
		await shop.tick("ship");
		assert.deepEqual([shop.item(12).state, shop.statuses, approvalsOf(shop)], ["found", [], []]);
		assert.equal(startOf(await shop.tick("review")).task, "second");
		await shop.finish("review", 12, { verdict: "pass", summary: "Nothing.", findings: [] });
		assert.deepEqual(
			shop.statuses.map(({ state }) => state),
			["success"],
		);
		await shop.tick("ship");
		assert.deepEqual([pull.ended, approvalsOf(shop)], ["merged", GIVEN]);
	});
});

describe("no approval is given", () => {
	type Held = ReturnType<typeof shopOf>;
	const held: readonly (readonly [string, (held: Held) => void])[] = [
		["on hold", ({ shop }) => void Object.assign(shop, { onHold: ["acme/shop#12"] })],
		["a draft", ({ pull }) => void Object.assign(pull, { isDraft: true })],
		["with Shipping switched off", ({ shop }) => void Object.assign(shop, { loopIsOn: false })],
		["where its checks fail", ({ shop, pull }) => shop.setChecks(pull, "FAILURE")],
		["while its checks run", ({ shop, pull }) => shop.setChecks(pull, "PENDING")],
		["with an open comment", ({ shop, pull }) => shop.comment(pull, OWNER, "Why?")],
		[
			"where somebody asked for changes",
			({ pull }) =>
				void Object.assign(pull, { latestOpinionatedReviews: nodes(said(COLLEAGUE, "CHANGES_REQUESTED")) }),
		],
		["with a conflict", ({ pull }) => void Object.assign(pull, { mergeable: "CONFLICTING" })],
		["while the default branch is red", ({ shop }) => shop.setMain("FAILURE")],
		[
			"where a card still asks",
			({ shop }) => void Object.assign(shop, { settings: { ...shop.settings, merge: "ask" } }),
		],
	];
	for (const [when, hold] of held)
		it(when, async (t) => {
			const about = shopOf(t, [REVIEWER]);
			await passes(about.shop);
			hold(about);
			await about.shop.tick("ship");
			await about.shop.tick("review");
			assert.deepEqual([approvalsOf(about.shop), about.pull.ended], [[], null]);
		});

	it("where nobody is chosen, and a warning says so", async (t) => {
		const { shop } = shopOf(t, []);
		await passes(shop);
		const { warnings } = await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), []);
		assert.match(JSON.stringify(warnings), /demands an approval by somebody else/);
	});

	it("where the newest review of the commit isn't a pass of its reviewer's, and its line says so", async (t) => {
		for (const [author, verdict] of [
			["shop-review[bot]", "changes"],
			["shop-dev[bot]", "pass"],
		] as const) {
			const { shop, pull } = shopOf(t, [SPARE]);
			await passes(shop);
			const mark = `<!-- factory:review head=${HEAD_1} verdict=${verdict} begun=2026-12-22T10:30:00Z -->`;
			if (verdict === "pass") pull.own.nodes = [];
			pull.own.nodes.push(said(author, "COMMENTED", { body: mark }));
			await shop.tick("ship");
			assert.deepEqual(approvalsOf(shop), [], author);
			assert.match(shop.item(12).note, /isn't a pass of its reviewer's/);
		}
	});
});

describe("a person who is asked before the merge", () => {
	async function asked(t: TestContext) {
		const about = shopOf(t, [REVIEWER], { merge: "ask" });
		await passes(about.shop);
		assert.deepEqual(kinds(await about.shop.tick("ship")), ["ask"]);
		assert.deepEqual(approvalsOf(about.shop), []);
		return about;
	}

	it("says yes, and then it is approved and merged", async (t) => {
		const { shop, pull } = await asked(t);
		await shop.answer("ship", 12, "merge", "Merge");
		assert.deepEqual([pull.ended, approvalsOf(shop)], ["merged", GIVEN]);
	});

	it("says no, and nothing is approved", async (t) => {
		const { shop } = await asked(t);
		await shop.answer("ship", 12, "merge", "Not now");
		await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), []);
	});

	it("isn't asked the same again while another rule holds it, and it goes in once that is gone", async (t) => {
		const { shop, pull } = await asked(t);
		pull.onceApproved = "BLOCKED";
		const { warnings } = await shop.answer("ship", 12, "merge", "Merge");
		assert.match(JSON.stringify(warnings), /It is approved, but GitHub doesn't merge it yet: .*“build” is expected/);
		for (let i = 0; i < 3; i++) assert.deepEqual(kinds(await shop.tick("ship")), []);
		assert.equal(shop.item(12).note, "It may be merged. Not merged yet: a rule of the repository holds it back.");
		assert.deepEqual([approvalsOf(shop), pull.ended], [GIVEN, null]);
		pull.mergeStateStatus = "CLEAN";
		shop.onHold = ["acme/shop#12"];
		await shop.tick("ship");
		assert.deepEqual([pull.ended, shop.item(12).note], [null, "On hold, until somebody lets it go on."]);
		shop.onHold = [];
		assert.deepEqual(kinds(await shop.tick("ship")), []);
		assert.equal(pull.ended, "merged");
	});

	it("reads that it waits for Shipping while that is switched off", async (t) => {
		const { shop, pull } = await asked(t);
		pull.onceApproved = "BLOCKED";
		await shop.answer("ship", 12, "merge", "Merge");
		pull.mergeStateStatus = "CLEAN";
		Object.assign(shop, { loopIsOn: false, loopsOn: ["code", "review"] });
		await shop.tick("ship");
		assert.equal(shop.item(12).note, "It may be merged. Waits, since Shipping is switched off.");
		assert.deepEqual([shop.item(12).state, pull.ended], ["merging", null]);
	});

	it("is asked again once something else speaks against it", async (t) => {
		const { shop, pull } = await asked(t);
		pull.onceApproved = "BLOCKED";
		await shop.answer("ship", 12, "merge", "Merge");
		pull.latestOpinionatedReviews = nodes(said(COLLEAGUE, "CHANGES_REQUESTED", { head: HEAD_2 }));
		await shop.tick("ship");
		assert.equal(shop.item(12).state, "ready");
		Object.assign(pull, { latestOpinionatedReviews: nodes(), mergeStateStatus: "CLEAN" });
		assert.deepEqual(kinds(await shop.tick("ship")), ["ask"]);
	});
});

describe("who approves", () => {
	it("is the next one where the first opened it, and nobody where no other is left", async (t) => {
		const { shop } = shopOf(t, [PERSON, REVIEWER], { values: BY_OWNER });
		await passes(shop);
		await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), GIVEN);

		const alone = shopOf(t, [PERSON], { values: BY_OWNER });
		await passes(alone.shop);
		const { warnings } = await alone.shop.tick("ship");
		assert.deepEqual([approvalsOf(alone.shop), alone.pull.ended], [[], null]);
		assert.match(JSON.stringify(warnings), /nobody under Approving may approve #12: they opened it/);
		assert.match(alone.shop.item(12).note, /demands an approval by somebody else/);
	});

	it("is the next one where GitHub refuses the first, and it steps aside where it refuses all", async (t) => {
		const { shop, calls } = shopOf(t, [SPARE, PERSON]);
		calls.refused.set("shop-spare[bot]", "gh: Resource not accessible by integration (HTTP 403)");
		await passes(shop);
		await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), [[OWNER, HEAD_1, "APPROVED"]]);

		const none = shopOf(t, [SPARE]);
		none.calls.refused.set("shop-spare[bot]", "gh: Resource not accessible by integration (HTTP 403)");
		await passes(none.shop);
		await none.shop.tick("ship");
		assert.equal(none.shop.item(12).state, "aside");
		assert.match(none.shop.item(12).note, /It isn't approved: GitHub said: gh: Resource not accessible/);
	});

	it("is nobody else while GitHub asks the first for a pause: it is tried again later", async (t) => {
		for (const why of [
			"gh: API rate limit exceeded (HTTP 403)",
			"gh: You have exceeded a secondary rate limit (HTTP 403)",
			"gh: Too Many Requests (HTTP 429)",
		]) {
			const { shop, calls, pull } = shopOf(t, [SPARE, PERSON]);
			await passes(shop);
			calls.refused.set("shop-spare[bot]", why);
			assert.match(JSON.stringify((await shop.tick("ship")).warnings), /isn't approved yet/);
			assert.deepEqual([approvalsOf(shop), shop.item(12).state], [[], "ready"], why);
			calls.refused.clear();
			await shop.tick("ship");
			assert.deepEqual([approvalsOf(shop), pull.ended], [[["shop-spare", HEAD_1, "APPROVED"]], "merged"]);
		}
	});

	it("is the next one where GitHub makes no token for good, and says which account that is where no other is left", async (t) => {
		const gone = app("shop-gone", "77");
		const stderr = "returned error: 403: This installation has been suspended\nit isn't installed on acme/shop";
		for (const others of [[PERSON], []]) {
			const { shop, pull } = shopOf(t, [gone, ...others]);
			await passes(shop);
			meanwhile(shop, "shop-gone.pem", () => ({ code: 1, stdout: "", stderr }));
			await shop.tick("ship");
			assert.equal(pull.ended, others.length === 0 ? null : "merged");
			if (others.length > 0) continue;
			assert.equal(shop.item(12).state, "aside");
			assert.match(shop.item(12).note, /no sign-in as shop-gone: .*has been suspended/);
		}
	});

	it("is nobody else either while no token is made for what may be a pause", async (t) => {
		const fresh = app("shop-fresh", "55");
		for (const code of [403, 429]) {
			const { shop } = shopOf(t, [fresh, PERSON]);
			await passes(shop);
			const stderr = `curl: (22) The requested URL returned error: ${code}\nit isn't installed on acme/shop`;
			meanwhile(shop, fresh.kind === "app" ? fresh.key : "", () => ({ code: 1, stdout: "", stderr }));
			await shop.tick("ship");
			assert.deepEqual([approvalsOf(shop), shop.item(12).state], [[], "ready"]);
		}
	});
});

describe("what happens in between", () => {
	it("a push while the token is made: nothing is approved", async (t) => {
		const late = app("shop-late", "66");
		const { shop, pull } = shopOf(t, [late]);
		knows(shop, late);
		await passes(shop);
		meanwhile(shop, "shop-late.pem", () => void shop.push(pull, HEAD_2));
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop), pull.ended, shop.item(12).state], [[], null, "found"]);
	});

	it("a push right before the approval: it is taken back at once", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		await passes(shop);
		meanwhile(shop, APPROVE, () => void shop.push(pull, HEAD_2));
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop), pull.ended], [[["shop-review", HEAD_1, "DISMISSED"]], null]);
		await shop.tick("review");
		await shop.finish("review", 12, PASS);
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop).at(-1), pull.ended], [["shop-review", HEAD_2, "APPROVED"], "merged"]);
	});

	it("a push of a commit that passed, too: the one that was to go in isn't approved", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		await passes(shop);
		meanwhile(shop, "id state isDraft", () => {
			shop.push(pull, HEAD_2);
			const mark = `<!-- factory:review head=${HEAD_2} verdict=pass begun=2026-12-22T10:30:00Z -->`;
			pull.own.nodes.push(said("shop-review[bot]", "COMMENTED", { head: HEAD_2, body: mark }));
			return undefined;
		});
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop), pull.ended], [[], null]);
	});

	it("it becomes a draft: nothing is approved", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		await passes(shop);
		meanwhile(shop, "id state isDraft", () => void Object.assign(pull, { isDraft: true }));
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop), pull.ended], [[], null]);
	});

	it("another branch to go to right after the approval, which demands none: it isn't merged there", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		await passes(shop);
		const turns = () => {
			retarget(shop, "release");
			Object.assign(pull, { reviewDecision: null, mergeStateStatus: "CLEAN" });
			return undefined;
		};
		meanwhile(shop, "id state isDraft", turns, 1);
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop), pull.ended], [[["shop-review", HEAD_1, "DISMISSED"]], null]);
	});

	it("somebody else's approval: no other one is given", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		await passes(shop);
		meanwhile(
			shop,
			"id state isDraft",
			() => void Object.assign(pull, { reviewDecision: "APPROVED", mergeStateStatus: "CLEAN" }),
		);
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop), pull.ended], [[], "merged"]);
	});

	it("GitHub doesn't say how it stands after the approval: it isn't merged before it does", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		await passes(shop);
		meanwhile(shop, APPROVE, () => {
			shop.refusals["id state isDraft"] = { stderr: "HTTP 502" };
			return undefined;
		});
		await shop.tick("ship");
		shop.refusals = {};
		assert.deepEqual([approvalsOf(shop), pull.ended, shop.item(12).state], [GIVEN, null, "ready"]);
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop), pull.ended], [GIVEN, "merged"]);
	});
});

describe("once it is given", () => {
	it("and another rule holds the merge, the line says so and nothing is approved again", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		pull.onceApproved = "BLOCKED";
		await passes(shop);
		for (let i = 0; i < 4; i++) await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop), pull.ended, shop.item(12).state], [GIVEN, null, "ready"]);
		assert.equal(shop.item(12).note, "The review passed. Not merged yet: a rule of the repository holds it back.");
		assert.equal(shop.writes.filter(({ path }) => String(path).endsWith("/merge")).length, 1);
	});

	it("and GitHub demands one more, a person has to give that", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		pull.onceApproved = "BLOCKED";
		await passes(shop);
		await shop.tick("ship");
		Object.assign(pull, DEMANDED);
		await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), GIVEN);
		assert.match(shop.item(12).note, /demands one more approval by somebody else/);
	});

	it("and a person dismisses it, that commit gets no other one, and the next one does", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		pull.onceApproved = "BLOCKED";
		await passes(shop);
		await shop.tick("ship");
		pull.onceApproved = "CLEAN";
		dismiss(shop);
		for (let i = 0; i < 2; i++) await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), [["shop-review", HEAD_1, "DISMISSED"]]);
		assert.match(shop.item(12).note, /its approval was dismissed, and the factory gives this commit no other one/);
		shop.push(pull, HEAD_2);
		await shop.tick("review");
		await shop.finish("review", 12, PASS);
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop).at(-1), pull.ended], [["shop-review", HEAD_2, "APPROVED"], "merged"]);
	});
});

it("what the machine's sign-in reviewed in a public repository is said once by the reviewer, and approved", async (t) => {
	const shop = new Shop(t);
	shop.settings = { ...shop.settings, merge: "by-itself" };
	const pull = shop.addPull(DEMANDED);
	// It was read before it was sent, so no agent reads it: the reviewer then says the same as the sign-in, to the letter.
	await shop.tick("review");
	shop.items = shop.items.map((item) => ({ ...item, state: "found" as const, sent: HEAD_1 }));
	await shop.tick("review");
	shop.settings = { ...shop.settings, accounts: { ...ALL, approve: [REVIEWER] } };
	const calls = knows(shop, BUILDER, REVIEWER, KEEPER);
	for (let i = 0; i < 3; i++) {
		await shop.tick("review");
		if (i === 1) await shop.tick("ship");
	}
	const reviews = pull.own.nodes.map(({ author, state }) => [author?.login, state]);
	assert.deepEqual(reviews, [
		[OWNER, "COMMENTED"],
		["shop-review", "COMMENTED"],
		["shop-review", "APPROVED"],
	]);
	assert.equal(calls.written.filter((line) => line.includes("/statuses/")).length, 1, "GitHub takes only a thousand");
	assert.equal(pull.ended, "merged");
});

it("a review that finds something sets the check to failed, and nothing is approved", async (t) => {
	const { shop } = shopOf(t, [REVIEWER]);
	await shop.tick("review");
	await shop.finish("review", 12, CHANGES);
	await shop.tick("ship");
	assert.deepEqual(approvalsOf(shop), []);
	assert.deepEqual(
		shop.statuses.map(({ state }) => state),
		["failure"],
	);
});

it("only an approval that the factory may give counts as if it were there already", async (t) => {
	const { shop } = shopOf(t, [REVIEWER]);
	await passes(shop);
	const { pulls } = await look(shop.start, {
		...{ repository: "acme/shop", folder: shop.clone, loop: "ship", loopsOn: [], loopIsOn: true },
		...{ now: shop.clockSays, settings: shop.settings, items: [], tickets: [], answers: [], runs: [] },
		...{ first: [], onHold: [] },
	});
	const pull = pulls[0]!;
	const standings = ["may be given", "given", "nobody may", "unread", "retargeted", "refused", "dismissed"] as const;
	const fitting = standings.filter((standing) => fitsIn({ ...pull, approval: { ...pull.approval!, standing } }));
	assert.deepEqual([pull.approval?.standing, fitting], ["may be given", ["may be given"]]);
});
