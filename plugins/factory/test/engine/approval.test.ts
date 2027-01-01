// Who approves what passed its review: the first account chosen for it that didn't open the pull request, once, for exactly
// that commit, and never anybody else.
import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import type { Account } from "../../accounts.ts";
import { by, HEAD_1, HEAD_2, OWNER, type PlayedPull } from "./played-github.ts";
import { CHANGES, PASS, Shop } from "./shop.ts";
import { ALL, BUILDER, knows, REVIEWER } from "./signed-in.ts";

const PERSON: Account = { kind: "user", name: OWNER, id: 5 };
const DEMANDED = { mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" };
const BY_BUILDER = { ...by("shop-dev[bot]"), ...DEMANDED };

function shopOf(t: TestContext, approve: readonly Account[], values: Partial<PlayedPull> = BY_BUILDER) {
	const shop = new Shop(t);
	const use = (accounts: readonly Account[]) => {
		shop.settings = { ...shop.settings, merge: "by-itself", accounts: { ...ALL, approve: [...accounts] } };
	};
	use(approve);
	const calls = knows(shop, ...ALL.dev, ...ALL.review, ...ALL.general, PERSON);
	return { shop, calls, use, pull: shop.addPull(values) };
}

async function passes(shop: Shop) {
	await shop.tick("review");
	return shop.finish("review", 12, PASS);
}

const approvalsOf = ({ reviews }: Shop) =>
	(reviews.get(12) ?? [])
		.filter(({ state }) => state === "APPROVED")
		.map(({ user, commit_id }) => [user?.login, commit_id]);

describe("an approval", () => {
	it("follows a review that passed, with the line that says which commit, and lets it in", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER, PERSON]);
		await passes(shop);
		assert.deepEqual(approvalsOf(shop), [["shop-review[bot]", HEAD_1]]);
		assert.match(shop.reviews.get(12)?.at(-1)?.body ?? "", new RegExp(`\nVERDICT: ship @ ${HEAD_1}$`));
		await shop.tick("ship");
		assert.equal(pull.ended, "merged");
		assert.equal(approvalsOf(shop).length, 1);
	});

	it("is not given to what has something to change, to a draft, or where nobody is chosen", async (t) => {
		const { shop } = shopOf(t, [REVIEWER]);
		await shop.tick("review");
		await shop.finish("review", 12, CHANGES);
		assert.deepEqual(approvalsOf(shop), []);
		const draft = shopOf(t, [REVIEWER]);
		await draft.shop.tick("review");
		draft.pull.isDraft = true;
		await draft.shop.finish("review", 12, PASS);
		assert.deepEqual(approvalsOf(draft.shop), []);
		const nobody = shopOf(t, []);
		await passes(nobody.shop);
		const { warnings } = await nobody.shop.tick("ship");
		assert.deepEqual(approvalsOf(nobody.shop), []);
		assert.match(JSON.stringify(warnings), /demands an approval by somebody else/);
	});

	it("is the next one's where the first opened it, and nobody's where no other is left", async (t) => {
		const mine = { ...by(OWNER), ...DEMANDED };
		const { shop } = shopOf(t, [PERSON, REVIEWER], mine);
		await passes(shop);
		assert.deepEqual(approvalsOf(shop), [["shop-review[bot]", HEAD_1]]);

		const alone = shopOf(t, [PERSON], mine);
		await passes(alone.shop);
		const { warnings } = await alone.shop.tick("ship");
		assert.deepEqual(approvalsOf(alone.shop), []);
		assert.match(JSON.stringify(warnings), /nobody under Approving may approve it/);
		assert.match(alone.shop.item(12).note, /demands an approval by somebody else/);
		assert.equal(alone.pull.ended, null);
	});

	it("is the next one's where GitHub refuses the first", async (t) => {
		const { shop, calls } = shopOf(t, [BUILDER, PERSON], { ...by(OWNER), ...DEMANDED });
		shop.pulls.get(12)!.author = by("shop-keeper[bot]").author;
		calls.without.add("shop-dev[bot]");
		await passes(shop);
		assert.deepEqual(approvalsOf(shop), [[OWNER, HEAD_1]]);
	});

	it("isn't a person's who asked for changes", async (t) => {
		const { shop } = shopOf(t, [PERSON]);
		shop.reviews.set(12, [{ user: { login: OWNER }, commit_id: HEAD_2, body: "No.", state: "CHANGES_REQUESTED" }]);
		assert.match(JSON.stringify((await passes(shop)).warnings), /asked for changes/);
		assert.deepEqual(approvalsOf(shop), []);
	});

	it("comes later for what passed before, once, and not again after a person dismissed it", async (t) => {
		const { shop, use, pull } = shopOf(t, []);
		await passes(shop);
		use([REVIEWER]);
		await shop.tick("ship");
		assert.equal(approvalsOf(shop).length, 1);
		for (const review of shop.reviews.get(12) ?? []) if (review.state === "APPROVED") review.state = "DISMISSED";
		Object.assign(pull, DEMANDED);
		const { warnings } = await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), []);
		assert.match(JSON.stringify(warnings), /GitHub still demands an approval/);
	});

	it("isn't given when the commit moved on, and says why GitHub didn't take it", async (t) => {
		const { shop, use, pull } = shopOf(t, []);
		await passes(shop);
		use([REVIEWER]);
		shop.refusals["POST repos/acme/shop/pulls/12/reviews"] = { stderr: "HTTP 422: no" };
		assert.match(JSON.stringify((await shop.tick("ship")).warnings), /it isn't approved/);
		shop.refusals = {};
		shop.push(pull, HEAD_2);
		await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), []);
	});
});

it("what the machine's sign-in reviewed in a public repository is said once by the reviewer, and approved", async (t) => {
	const shop = new Shop(t);
	shop.settings = { ...shop.settings, merge: "by-itself" };
	const pull = shop.addPull(DEMANDED);
	await passes(shop);
	// It was read before it was sent, so no agent reads it again.
	shop.items = shop.items.map((item) => ({ ...item, sent: HEAD_1 }));
	shop.settings = { ...shop.settings, accounts: { ...ALL, approve: [REVIEWER] } };
	const calls = knows(shop, ...ALL.dev, ...ALL.review, ...ALL.general);
	for (let i = 0; i < 3; i++) {
		await shop.tick("review");
		if (i === 1) await shop.tick("ship");
	}
	const reviews = (shop.reviews.get(12) ?? []).map(({ user, state }) => [user?.login, state]);
	assert.deepEqual(reviews, [
		[OWNER, "COMMENTED"],
		["shop-review[bot]", "COMMENTED"],
		["shop-review[bot]", "APPROVED"],
	]);
	assert.equal(calls.written.filter((line) => line.includes("/statuses/")).length, 1, "GitHub takes only a thousand");
	assert.equal(pull.ended, "merged");
});
