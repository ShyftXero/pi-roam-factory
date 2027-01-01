// The approval a repository demands by somebody other than the author. It follows a review that passed and stands on exactly
// that commit; who gives it is chosen here, so that nobody ever approves their own pull request.

import type { Account } from "../accounts.ts";
import { askRestPages, sendRest } from "./gh.ts";
import { readPullNow } from "./github.ts";
import { keyOf } from "./identity.ts";
import { type Marking, readByItsReviewer } from "./own-check.ts";
import { approversOf, hasApprovers, isOf } from "./own-logins.ts";
import { reviewerIn } from "./review.ts";
import type { RunProgram } from "./run.ts";
import type { TickInput } from "./shapes.ts";
import { as } from "./sign-in-as.ts";
import type { Pull, Repository } from "./things.ts";
import { Trouble } from "./trouble.ts";

type Standing = "approved" | "nobody may" | "done now" | "moved on";

/** The line that says which commit may go in. */
function stampOf(head: string): string {
	return `VERDICT: ship @ ${head}`;
}

/** Approves what just passed its review. The review stands without that, too: then GitHub holds the merge, and this says why. */
export async function approve({ run, repository, decision }: Marking, pull: Pull): Promise<void> {
	if (!pull.ours || pull.draft || !hasApprovers(repository)) return;
	const warn = (text: string) => void decision.warnings.push({ text: `#${pull.number}: ${text}`, url: pull.url });
	const standing = await approveOnce(run, repository, pull).catch((error: unknown) => {
		if (error instanceof Trouble) return error;
		throw error;
	});
	if (standing instanceof Trouble) return warn(`it isn't approved: ${standing.message}`);
	if (!pull.needsApproval) return;
	if (standing === "nobody may")
		warn(
			`nobody under Approving may approve it: ${pull.author} opened it, or asked for changes. Add another account there.`,
		);
	else if (standing === "approved") warn("it was approved, but GitHub still demands an approval.");
}

/** What passed before somebody approved here, or what GitHub didn't take the first time. */
export async function approveWhatPassed(marking: Marking, { loop, loopIsOn }: TickInput): Promise<void> {
	if (loop !== "ship" || !loopIsOn) return;
	const { run, repository, pulls, decision } = marking;
	for (const pull of pulls) {
		const item = decision.items.get(keyOf(pull, repository.name));
		if (!pull.needsApproval || item?.state !== "ready" || item.head !== pull.head) continue;
		const isRead = reviewerIn(repository.accounts) === undefined || (await readByItsReviewer(run, repository, pull));
		if (isRead) await approve(marking, pull);
	}
}

async function approveOnce(run: RunProgram, repository: Repository, pull: Pull): Promise<Standing> {
	const { name, accounts } = repository;
	const { number, head, author } = pull;
	const place = `repos/${name}/pulls/${number}/reviews`;
	const reviews = (await askRestPages(run, `${place}?per_page=100`)).map((each) => ({
		by: each.at("user").maybe?.at("login").text ?? "",
		state: each.textIfThere("state"),
		isStamp: each.textIfThere("commit_id") === head && each.at("body").text.includes(stampOf(head)),
	}));
	// Also one that a person dismissed: what they did with it stands.
	if (reviews.some(({ by, isStamp }) => isStamp && (accounts?.approve ?? []).some((each) => isOf(each, by))))
		return "approved";
	// A user who asked for changes did so in person: that is theirs to take back.
	const refuses = (account: Account) =>
		account.kind === "user" &&
		reviews.findLast(({ by, state }) => isOf(account, by) && state !== "COMMENTED")?.state === "CHANGES_REQUESTED";
	const may = approversOf(repository, author).filter((account) => !refuses(account));
	if (accounts === undefined || may.length === 0) return "nobody may";
	// GitHub could count an approval of an older commit for what was pushed since.
	const now = await readPullNow(run, name, number);
	if (now.ending !== null || now.head !== head) return "moved on";
	await sendRest(as(run, { name, accounts: { ...accounts, approve: may } }, "approve"), "POST", place, {
		commit_id: head,
		event: "APPROVE",
		body: `The factory's review of ${head.slice(0, 7)} passed.\n\n${stampOf(head)}`,
	});
	return "done now";
}
