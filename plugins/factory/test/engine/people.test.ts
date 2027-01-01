// Whose issues count as those of somebody with write access: our own app's do, and nothing else it writes.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Answer } from "../../engine/answer.ts";
import { People } from "../../engine/people.ts";

const APP = { __typename: "Bot", login: "lotek-agent" };
const IN_REST = { type: "Bot", login: "lotek-agent[bot]" };

/** Nobody here may write, so only what is known without asking GitHub is trusted. */
function people(repository = "ShyftXero/shop"): People {
	return new People(async () => {
		throw new Error("GitHub was asked");
	}, repository);
}

function text(author: object | null, editor: object | null = null): Answer {
	const lastEditedAt = editor && "2026-12-31T10:00:00Z";
	return new Answer({ author, editor, lastEditedAt, authorAssociation: "NONE" });
}

function inRest(user: object | null): Answer {
	return new Answer({ user, author_association: "NONE" });
}

describe("an issue of our own app", () => {
	it("is trusted", async () => {
		assert.equal(await people().wroteIssue(text(APP)), true);
		assert.equal(await people().wroteIssueInRest(inRest(IN_REST)), true);
	});

	it("is left as it is when the app edits it, and not when another app does", async () => {
		assert.equal(await people().leftAsItIs(text(APP, APP)), true);
		assert.equal(await people().leftAsItIs(text(APP, { __typename: "Bot", login: "other" })), false);
	});

	it("is a stranger's in a repository of somebody else", async () => {
		for (const name of ["acme/shop", "ShyftXeroX/shop"]) {
			assert.equal(await people(name).wroteIssue(text(APP)), false);
			assert.equal(await people(name).wroteIssueInRest(inRest(IN_REST)), false);
		}
	});
});

describe("not trusted", () => {
	for (const [who, account] of [
		["a person with the app's name", { __typename: "User", login: "lotek-agent" }],
		["another app", { __typename: "Bot", login: "lotek-agent-2" }],
		["a deleted account", null],
	] as const)
		it(`is an issue of ${who}`, async () => {
			assert.equal(await people().wroteIssue(text(account)), false);
			const user = account && { type: account.__typename, login: account.login };
			assert.equal(await people().wroteIssueInRest(inRest(user)), false);
		});

	it("is a pull request or a comment of our app", async () => {
		assert.equal(await people().wrote(text(APP)), false);
		assert.equal(await people().wroteInRest(inRest(IN_REST)), false);
	});
});
