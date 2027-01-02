// Which approval may stand, and whether one may be given at all: what GitHub shows of a commit's reviews, of what people
// think of it and of the branch it goes to. And whose check on a commit counts.
import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { stampOf } from "../../engine/standing.ts";
import {
	type Approving,
	approvalsOf,
	BY_BUILDER,
	DEMANDED,
	meanwhile,
	passes,
	retarget,
	SPARE,
	shopOf,
} from "./approving.ts";
import { by, HEAD_1, HEAD_2, OUTSIDER, OWNER, said } from "./played-github.ts";
import { nameForASecondLook } from "./samples.ts";
import { CHANGES, kinds, PASS, Shop, startOf } from "./shop.ts";
import { ALL, knows, REVIEWER } from "./signed-in.ts";

const GIVEN = ["shop-review", HEAD_1, "APPROVED"];
const TAKEN = ["shop-review", HEAD_1, "DISMISSED"];

/** #12 passed and is approved, and another rule still holds it. */
async function approved(t: TestContext) {
	const about = shopOf(t, [REVIEWER], { values: { ...BY_BUILDER, onceApproved: "BLOCKED" } });
	await passes(about.shop);
	await about.shop.tick("ship");
	assert.deepEqual(approvalsOf(about.shop), [GIVEN]);
	about.pull.onceApproved = "CLEAN";
	return about;
}

const whyTaken = ({ pull }: Approving) =>
	pull.events.flatMap((event) => (event.__typename === "ReviewDismissedEvent" ? [event.dismissalMessage] : []));

describe("an approval is taken back", () => {
	it("when a later review of the same commit finds something, in the same look", async (t) => {
		const about = await approved(t);
		const { shop } = about;
		shop.items = shop.items.map((item) => ({ ...item, state: "found" as const }));
		await shop.tick("review");
		await shop.finish("review", 12, CHANGES);
		assert.deepEqual(approvalsOf(shop), [TAKEN]);
		assert.deepEqual(whyTaken(about), [
			"Factory takes its approval back: a later review of the same commit found something to change.",
		]);
	});

	it("also at the next look, where GitHub didn't take that at first", async (t) => {
		const { shop } = await approved(t);
		shop.items = shop.items.map((item) => ({ ...item, state: "found" as const }));
		await shop.tick("review");
		shop.refusals.dismissPullRequestReview = { stderr: "gh: no (HTTP 422)" };
		const { warnings } = await shop.finish("review", 12, CHANGES);
		assert.match(
			JSON.stringify(warnings),
			/its approval by shop-review\[bot\] isn't taken back, though a later review/,
		);
		shop.refusals = {};
		await shop.tick("review");
		assert.deepEqual(approvalsOf(shop), [TAKEN]);
	});

	it("by who merges, where its own account may not dismiss", async (t) => {
		const { shop, pull } = await approved(t);
		const who: string[] = [];
		shop.push(pull, HEAD_2);
		meanwhile(shop, "dismissPullRequestReview", ({ env }) => {
			who.push(env?.GH_TOKEN ?? "");
			return who.length === 1 ? { code: 1, stdout: "", stderr: "gh: Resource not accessible" } : undefined;
		});
		await shop.tick("review");
		assert.deepEqual(who, ["token of shop-review[bot]", "token of shop-keeper[bot]"]);
		assert.deepEqual(approvalsOf(shop), [TAKEN]);
	});

	it("when GitHub moved it to a newer commit: its own words name the one that was read", async (t) => {
		const { shop, pull } = await approved(t);
		shop.push(pull, HEAD_2);
		pull.own.nodes.at(-1)!.commit = { oid: HEAD_2 };
		await shop.tick("review");
		assert.deepEqual(approvalsOf(shop), [["shop-review", HEAD_2, "DISMISSED"]]);
		await shop.finish("review", 12, PASS);
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop).at(-1), pull.ended], [["shop-review", HEAD_2, "APPROVED"], "merged"]);
	});

	it("but never one of a person's own, nor one that others stamped", async (t) => {
		const { shop, pull } = await approved(t);
		pull.own.nodes.push(
			said("shop-review[bot]", "APPROVED", { body: "Fine." }),
			said(OUTSIDER, "APPROVED", { body: stampOf(HEAD_1) }),
		);
		shop.push(pull, HEAD_2);
		await shop.tick("review");
		assert.deepEqual(
			pull.own.nodes.map(({ state }) => state),
			["COMMENTED", "DISMISSED", "APPROVED", "APPROVED"],
		);
	});

	it("isn't taken for one where only the commit that GitHub names is right, or only its words are", async (t) => {
		for (const [oid, words] of [
			[HEAD_1, HEAD_2],
			[HEAD_2, HEAD_1],
		] as const) {
			const { shop, pull } = shopOf(t, [REVIEWER]);
			await passes(shop);
			pull.own.nodes.push(said("shop-review[bot]", "APPROVED", { head: oid, body: stampOf(words) }));
			await shop.tick("ship");
			await shop.tick("ship");
			assert.deepEqual(approvalsOf(shop), [["shop-review", oid, "DISMISSED"], GIVEN]);
			assert.equal(pull.ended, "merged");
		}
	});
});

it("an old approval that is taken back in the look that was to merge doesn't set the work aside", async (t) => {
	const { shop, pull } = shopOf(t, [REVIEWER]);
	// GitHub counts it, so it seems that nothing is missing.
	pull.own.nodes.push(said("shop-review[bot]", "APPROVED", { body: stampOf(HEAD_2) }));
	Object.assign(pull, { reviewDecision: "APPROVED", mergeStateStatus: "CLEAN" });
	shop.refusals.dismissPullRequestReview = { stderr: "gh: no (HTTP 422)" };
	await passes(shop);
	shop.refusals = {};
	const { warnings } = await shop.tick("ship");
	assert.deepEqual([shop.item(12).state, pull.ended], ["ready", null]);
	assert.match(JSON.stringify(warnings), /Its old approval was taken back just now/);
	await shop.tick("ship");
	assert.deepEqual([approvalsOf(shop).at(-1), pull.ended], [GIVEN, "merged"]);
});

describe("another branch to go to", () => {
	const FREE = { reviewDecision: null, mergeStateStatus: "CLEAN" };

	it("ends a yes that GitHub held back, also where no approval is demanded there", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER], {
			values: { ...BY_BUILDER, onceApproved: "BLOCKED" },
			merge: "ask",
		});
		await passes(shop);
		await shop.tick("ship");
		await shop.answer("ship", 12, "merge", "Merge");
		assert.equal(shop.item(12).state, "merging");
		// So that no approval of the factory's is left that would tell of it.
		pull.own.nodes = pull.own.nodes.filter(({ state }) => state !== "APPROVED");
		retarget(shop, "release");
		Object.assign(pull, FREE);
		await shop.tick("ship");
		assert.deepEqual([pull.ended, shop.item(12).state], [null, "ready"]);
		assert.match(shop.item(12).note, /so it is reviewed again/);
		assert.equal(startOf(await shop.tick("review")).task, "review");
		await shop.finish("review", 12, PASS);
		assert.deepEqual(kinds(await shop.tick("ship")), ["ask"]);
	});

	for (const [who, approve] of [
		["an account", [REVIEWER]],
		["nobody", []],
	] as const)
		it(`has it reviewed again where it merges by itself, with ${who} to approve and no approval demanded`, async (t) => {
			const { shop, pull } = shopOf(t, approve, { values: by("shop-dev[bot]") });
			await passes(shop);
			retarget(shop, "release");
			await shop.tick("ship");
			assert.deepEqual([pull.ended, shop.item(12).state], [null, "ready"]);
			assert.equal(startOf(await shop.tick("review")).task, "review");
			await shop.finish("review", 12, PASS);
			await shop.tick("ship");
			assert.equal(pull.ended, "merged");
		});

	it("counts for the machine's own sign-in, too, and takes the card back that asks", async (t) => {
		const shop = new Shop(t);
		const pull = shop.addPull();
		await passes(shop);
		assert.deepEqual(kinds(await shop.tick("ship")), ["ask"]);
		retarget(shop, "release");
		await shop.answer("ship", 12, "merge", "Merge");
		assert.deepEqual([pull.ended, shop.item(12).state], [null, "ready"]);
		assert.deepEqual(kinds(await shop.tick("review")), ["start"]);
	});

	it("right before the merge stops it", async (t) => {
		const { shop, pull } = shopOf(t, [], { values: by("shop-dev[bot]") });
		await passes(shop);
		meanwhile(shop, "api repos/acme/shop/pulls/12", () => void retarget(shop, "release"));
		const { warnings } = await shop.tick("ship");
		assert.deepEqual([pull.ended, shop.item(12).state], [null, "ready"]);
		assert.match(JSON.stringify(warnings), /it was given another branch to go to a moment ago/);
	});

	for (const how of ["BaseRef", "AutomaticBase"] as const)
		it(`after the review has it reviewed again before it is approved (${how})`, async (t) => {
			const { shop, pull } = shopOf(t, [REVIEWER]);
			await passes(shop);
			retarget(shop, "release", how);
			await shop.tick("ship");
			assert.deepEqual([approvalsOf(shop), pull.ended], [[], null]);
			assert.match(shop.item(12).note, /the branch it goes to changed after its review, so it is reviewed again/);
			assert.equal(startOf(await shop.tick("review")).task, "review");
			await shop.finish("review", 12, PASS);
			assert.deepEqual(kinds(await shop.tick("review")), [], "once is enough");
			await shop.tick("ship");
			assert.deepEqual([approvalsOf(shop), pull.ended], [[GIVEN], "merged"]);
		});

	it("takes the approval back, and the same commit gets one once it passed again", async (t) => {
		const about = await approved(t);
		retarget(about.shop, "release");
		await about.shop.tick("review");
		assert.deepEqual(approvalsOf(about.shop), [TAKEN]);
		assert.match(whyTaken(about)[0] ?? "", /the branch it goes to changed after its review/);
		await about.shop.finish("review", 12, PASS);
		await about.shop.tick("ship");
		assert.deepEqual([approvalsOf(about.shop), about.pull.ended], [[TAKEN, GIVEN], "merged"]);
	});

	it("while it was reviewed counts, too: its reviewer compared with the old one", async (t) => {
		const { shop } = shopOf(t, [REVIEWER]);
		await shop.tick("review");
		retarget(shop, "release");
		await shop.finish("review", 12, PASS);
		await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), []);
		assert.deepEqual(kinds(await shop.tick("review")), ["start"]);
	});

	it("between its first look and the second has both made again", async (t) => {
		const { shop } = shopOf(t, [REVIEWER]);
		nameForASecondLook(shop, "src/pay\n");
		shop.files.set(12, [{ filename: "src/pay/voucher.py", status: "modified", patch: "@@ -1 +1 @@\n-a\n+b" }]);
		await passes(shop);
		retarget(shop, "release");
		assert.equal(startOf(await shop.tick("review")).task, "review");
	});

	it("right before the approval stops it", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		await passes(shop);
		meanwhile(shop, "id state isDraft", () => void retarget(shop, "release"));
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop), pull.ended], [[], null]);
	});

	it("and back again right before the approval stops it, too", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		await passes(shop);
		meanwhile(shop, "id state isDraft", () => {
			retarget(shop, "release");
			retarget(shop, "main");
			return undefined;
		});
		await shop.tick("ship");
		assert.deepEqual([approvalsOf(shop), pull.ended], [[], null]);
	});

	it("before a review by the machine's own sign-in leaves that review as it is", async (t) => {
		const shop = new Shop(t);
		const pull = shop.addPull();
		retarget(shop, "release");
		shop.minutesATick = 20;
		await passes(shop);
		const accounts = { ...ALL, approve: [] };
		shop.settings = { ...shop.settings, merge: "by-itself", accounts };
		knows(shop, ...ALL.dev, ...ALL.review, ...ALL.general);
		assert.deepEqual(kinds(await shop.tick("review")), []);
		await shop.tick("ship");
		assert.equal(pull.ended, "merged");
	});

	it("has an agent read what was only read before it came to GitHub", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		await passes(shop);
		// Its review says so by naming the commit as its beginning.
		pull.own.nodes = [];
		shop.reviews.clear();
		shop.items = shop.items.map((item) => ({ ...item, state: "found" as const, sent: HEAD_1 }));
		await shop.tick("review");
		assert.match(pull.own.nodes[0]!.body, new RegExp(`begun=${HEAD_1}`));
		retarget(shop, "release");
		await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), []);
		assert.equal(startOf(await shop.tick("review")).task, "review");
		assert.equal(shop.item(12).sent, null);
	});
});

describe("changes that an account asked for", () => {
	const REFUSED = "CHANGES_REQUESTED";
	for (const login of ["shop-review[bot]", "shop-spare[bot]", "shop-keeper[bot]", OWNER])
		it(`hold the approval of every account, also those of ${login}`, async (t) => {
			const { shop, pull } = shopOf(t, [SPARE, REVIEWER]);
			await passes(shop);
			pull.own.nodes.push(said(login, REFUSED, { head: HEAD_2 }));
			pull.own.nodes.push(said(login, "COMMENTED", { body: "Still." }));
			await shop.tick("ship");
			assert.deepEqual([approvalsOf(shop), pull.ended], [[], null]);
			assert.match(shop.item(12).note, /somebody asked for changes/);
			pull.own.nodes.push(said(login, "APPROVED", { body: "Fine now." }));
			await shop.tick("ship");
			assert.deepEqual(approvalsOf(shop), [["shop-spare", HEAD_1, "APPROVED"]]);
		});

	it("hold it also when they come right before the approval", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		await passes(shop);
		meanwhile(shop, "id state isDraft", () => void pull.own.nodes.push(said(OWNER, REFUSED)));
		const { warnings } = await shop.tick("ship");
		assert.deepEqual(approvalsOf(shop), []);
		assert.match(JSON.stringify(warnings), /isn't approved yet: somebody asked for changes/);
	});

	it("don't where somebody without write access asks", async (t) => {
		const { shop, pull } = shopOf(t, [REVIEWER]);
		await passes(shop);
		pull.own.nodes.push(said(OUTSIDER, REFUSED));
		await shop.tick("ship");
		assert.equal(pull.ended, "merged");
	});
});

describe("the reviewer's check", () => {
	const name = "review/shop-review";
	const own = { login: "shop-review[bot]" };
	const marks = ({ shop }: Approving) => shop.statuses.map(({ creator, state }) => [creator?.login, state]);

	it("is set though somebody else set one of the same name, or GitHub can't say who", async (t) => {
		for (const creator of [{ login: OWNER }, null]) {
			const about = shopOf(t, [REVIEWER]);
			about.shop.statuses.push({
				head: HEAD_1,
				context: name,
				state: "success",
				creator,
				created_at: about.shop.clockSays,
			});
			await passes(about.shop);
			assert.deepEqual(marks(about).at(-1), [own.login, "success"]);
			assert.equal(about.shop.statuses.length, 2);
		}
	});

	/** When something was said, in minutes from now. */
	const at = (shop: Shop, minutes: number) => new Date(Date.parse(shop.clockSays) + minutes * 60_000).toISOString();
	const refuses = (shop: Shop, minutes: number) =>
		shop.statuses.push({
			head: HEAD_1,
			context: name,
			state: "failure",
			creator: own,
			created_at: at(shop, minutes),
		});
	const wantsChanges = (shop: Shop, minutes: number) =>
		shop.reviews.get(12)!.push({
			...{ user: own, commit_id: HEAD_1, body: "VERDICT: fix", state: "CHANGES_REQUESTED" },
			submitted_at: at(shop, minutes),
		});

	it("isn't set again where it says that already", async (t) => {
		const { shop } = shopOf(t, [REVIEWER]);
		shop.statuses.push({ head: HEAD_1, context: name, state: "success", creator: own, created_at: shop.clockSays });
		await passes(shop);
		assert.equal(shop.statuses.length, 1);
	});

	/** What the check says after some looks, once its app refused the commit after the review. */
	async function afterRefusal(t: TestContext, values: typeof BY_BUILDER, refuse: (shop: Shop) => void) {
		const about = shopOf(t, [REVIEWER], { values });
		const { shop } = about;
		await passes(shop);
		assert.deepEqual(marks(about), [[own.login, "success"]]);
		shop.onHold = ["acme/shop#12"];
		refuse(shop);
		for (let i = 0; i < 3; i++) await shop.tick("ship");
		assert.equal(shop.item(12).state, "ready");
		return marks(about).map(([, state]) => state);
	}

	it("stays red where its app refused the commit after the review, by the check or by asking for changes", async (t) => {
		const another = { ...by(OWNER), ...DEMANDED, headRefName: "my-own" };
		for (const values of [BY_BUILDER, another]) {
			assert.deepEqual(await afterRefusal(t, values, (shop) => refuses(shop, 1)), ["success", "failure"]);
			const words = await afterRefusal(t, values, (shop) => {
				// Without a check, only these words speak against it.
				shop.statuses.length = 0;
				wantsChanges(shop, 1);
			});
			assert.deepEqual(words, []);
		}
	});

	it("turns green by a review that began after the refusal and passed, and by none that the factory only repeats", async (t) => {
		const about = shopOf(t, [REVIEWER]);
		const { shop } = about;
		await shop.tick("review");
		shop.reviews.set(12, []);
		refuses(shop, -2);
		wantsChanges(shop, -1);
		await shop.finish("review", 12, PASS);
		assert.deepEqual(marks(about).at(-1), [own.login, "success"]);

		refuses(shop, 1);
		// It was read before it was sent: that stands on GitHub already, and isn't news.
		const body = `<!-- factory:review head=${HEAD_1} verdict=pass begun=${HEAD_1} -->`;
		shop.reviews.set(12, [{ user: own, commit_id: HEAD_1, body, state: "COMMENTED", submitted_at: shop.clockSays }]);
		shop.items = shop.items.map((item) => ({ ...item, state: "found" as const, sent: HEAD_1 }));
		await shop.tick("review");
		assert.deepEqual([shop.item(12).state, marks(about).at(-1)], ["ready", [own.login, "failure"]]);
	});

	it("stays red where its app refused the commit while the review that passed was still running", async (t) => {
		const about = shopOf(t, [REVIEWER]);
		const { shop } = about;
		await shop.tick("review");
		refuses(shop, 1);
		shop.clockSays = at(shop, 5);
		await shop.finish("review", 12, PASS);
		assert.deepEqual(marks(about).at(-1), [own.login, "failure"]);
	});

	it("isn't set by the shipping look where the app's newest review found something", async (t) => {
		const about = shopOf(t, [REVIEWER]);
		const { shop } = about;
		await passes(shop);
		shop.statuses.length = 0;
		shop.onHold = ["acme/shop#12"];
		const body = `<!-- factory:review head=${HEAD_1} verdict=changes begun=2026-12-22T10:30:00Z -->`;
		shop.reviews.get(12)!.push({ user: own, commit_id: HEAD_1, body, state: "COMMENTED", submitted_at: at(shop, 1) });
		await shop.tick("ship");
		assert.deepEqual(marks(about), []);
	});

	it("waits for the owner, where the review tells them alone of something in another's change", async (t) => {
		const about = shopOf(t, [REVIEWER], { values: { ...by(OWNER), ...DEMANDED, headRefName: "my-own" } });
		const { shop } = about;
		const told = { text: "The old cart page shows a password.", blocking: false, private: true, file: "src/cart.py" };
		await shop.tick("review");
		await shop.finish("review", 12, { ...PASS, findings: [told] });
		assert.deepEqual([shop.item(12).state, shop.statuses], ["stuck", []]);
		await shop.answer("ship", 12, "stuck", "I told its author");
		await shop.tick("ship");
		assert.deepEqual([shop.item(12).state, marks(about)], ["ready", [[own.login, "success"]]]);
		assert.deepEqual(approvalsOf(shop), [], "a person merges what isn't the factory's");
	});
});
