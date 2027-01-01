// Whose issues count as those of somebody with write access: those of the apps people named, and nothing else such an app
// writes.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Answer } from "../../engine/answer.ts";
import { People } from "../../engine/people.ts";
import { readOnGitHub } from "../../engine/read-work.ts";
import { Shop } from "./shop.ts";

const APP = { __typename: "Bot", login: "helper" };
const IN_REST = { type: "Bot", login: "helper[bot]" };
const NONE = { authorAssociation: "NONE" };

/** Nobody here may write, so only what is known without asking GitHub is trusted. */
function people(apps: readonly string[] = ["Helper"]): People {
	const unasked = async () => {
		throw new Error("GitHub was asked");
	};
	return new People(unasked, "acme/shop", apps);
}

function text(author: object | null, editor: object | null = null): Answer {
	return new Answer({ author, editor, lastEditedAt: editor && "2026-12-31T10:00:00Z", ...NONE });
}

const inRest = (user: object | null) => new Answer({ user, author_association: "NONE" });

describe("an issue of an app", () => {
	it("counts once the app is named, whatever its case", async () => {
		assert.equal(await people().wroteIssue(text(APP)), true);
		assert.equal(await people().wroteIssueInRest(inRest(IN_REST)), true);
		assert.equal(await people([]).wroteIssue(text(APP)), false);
		assert.equal(await people([]).wroteIssueInRest(inRest(IN_REST)), false);
	});

	it("is left as it is when the app edits it, and not when another one does", async () => {
		assert.equal(await people().leftAsItIs(text(APP, APP)), true);
		assert.equal(await people().leftAsItIs(text(APP, { ...APP, login: "other" })), false);
	});

	for (const [who, account] of [
		["a person with the app's name", { __typename: "User", login: "helper" }],
		["an app with a longer name", { __typename: "Bot", login: "helper-2" }],
		["a deleted account", null],
	] as const)
		it(`doesn't count when it is one of ${who}`, async () => {
			assert.equal(await people().wroteIssue(text(account)), false);
			const user = account && { type: account.__typename, login: account.login };
			assert.equal(await people().wroteIssueInRest(inRest(user)), false);
		});

	it("counts alone: a pull request or a comment of the app doesn't", async () => {
		assert.equal(await people().wrote(text(APP)), false);
		assert.equal(await people().wroteInRest(inRest(IN_REST)), false);
	});
});

describe("the coding loop", () => {
	for (const [issueApps, isOutsider] of [
		[[], true],
		[["helper"], false],
	] as const)
		it(`takes an app's issue as ${isOutsider ? "a stranger's" : "its owner's"} with ${issueApps.length} named`, async (t) => {
			const shop = new Shop(t);
			shop.settings = { ...shop.settings, issueApps };
			shop.addIssue({ author: APP, ...NONE });
			await shop.tick("code");
			assert.equal(shop.item(7).isByOutsider, isOutsider);
			assert.equal(shop.item(7).state === "building", !isOutsider);
		});
});

it("a chat reads the issue of a named app, and not its pull request", async (t) => {
	const shop = new Shop(t);
	const about = { user: IN_REST, author_association: "NONE", html_url: "", title: "Gift", state: "open", body: "Do." };
	shop.rest["issues/70"] = about;
	shop.rest["issues/70/comments?per_page=100"] = [[{ ...about, body: "More." }]];
	const read = await readOnGitHub(shop.run, "acme/shop", 70, ["helper"]);
	assert.deepEqual([read.title, read.text, read.comments], ["Gift", "Do.", []]);
	assert.equal((await readOnGitHub(shop.run, "acme/shop", 70)).title, null);

	shop.rest["issues/71"] = { ...about, pull_request: {} };
	shop.rest["issues/71/comments?per_page=100"] = [[]];
	shop.rest["pulls/71"] = { merged: false, state: "open", head: { sha: "a".repeat(40) } };
	shop.rest["pulls/71/reviews?per_page=100"] = [[]];
	shop.rest[`commits/${"a".repeat(40)}/check-runs?per_page=100`] = { check_runs: [] };
	assert.equal((await readOnGitHub(shop.run, "acme/shop", 71, ["helper"])).title, null);
});
