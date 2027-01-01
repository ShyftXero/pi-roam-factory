// The reviewer's own check on a commit, where an app reviews: a repository can demand it of this very app before a merge.

import type { Decision } from "./decide.ts";
import { askRestPages } from "./gh.ts";
import { keyOf } from "./identity.ts";
import { isReview } from "./marks.ts";
import { loginOf } from "./own-logins.ts";
import { isMarked, markCommit, reviewerIn } from "./review.ts";
import type { RunProgram } from "./run.ts";
import type { Item, Seen, TickInput } from "./shapes.ts";
import { as } from "./sign-in-as.ts";
import type { Pull, Repository } from "./things.ts";
import { Trouble } from "./trouble.ts";

export type Marking = Pick<Seen, "repository" | "pulls"> & { readonly run: RunProgram; readonly decision: Decision };

/** The review stands without its check, too: then GitHub holds the merge, and this says why. */
export async function mark(
	{ run, repository, decision }: Marking,
	{ number, url, head }: Pull,
	isPassed: boolean,
): Promise<void> {
	const trouble = await troubleOf(markCommit(as(run, repository, "review"), repository, head, isPassed));
	if (trouble) decision.warnings.push({ text: `#${number}: the reviewer's check isn't set: ${trouble.message}`, url });
}

/** A mark that GitHub didn't take the first time. What the reviewer's account never looked at gets none. */
export async function markWhatPassed(marking: Marking, { loop, loopIsOn }: TickInput): Promise<void> {
	if (loop !== "ship" || !loopIsOn) return;
	const { run, repository, pulls, decision } = marking;
	for (const pull of pulls) {
		if (!isHeld(pull, decision.items.get(keyOf(pull, repository.name)))) continue;
		if ((await readByItsReviewer(run, repository, pull)) && !(await isMarked(run, repository, pull.head)))
			await mark(marking, pull, true);
	}
}

/**
 * What passed before an app reviewed here, and is held back by a rule: no review of that app stands on its commit, so it
 * is reviewed once more, by it. Its check is given for its own word alone.
 */
export async function backToItsReviewer(run: RunProgram, given: TickInput, seen: Seen): Promise<TickInput> {
	const { repository, pulls } = seen;
	if (given.loop !== "review" || !given.loopIsOn || reviewerIn(repository.accounts) === undefined) return given;
	const again = new Set<string>();
	for (const pull of pulls) {
		const key = keyOf(pull, repository.name);
		const item = given.items.find((each) => each.key === key);
		if (isHeld(pull, item) && !(await readByItsReviewer(run, repository, pull))) again.add(key);
	}
	const asNew = (item: Item): Item => (again.has(item.key) ? { ...item, state: "found", passedHead: null } : item);
	return { ...given, items: given.items.map(asNew) };
}

function isHeld({ ours, mergeState, head }: Pull, item: Item | undefined): boolean {
	return ours && mergeState === "blocked" && item?.state === "ready" && item.head === head;
}

export async function readByItsReviewer(run: RunProgram, { name, accounts }: Repository, { number, head }: Pull) {
	const reviewer = reviewerIn(accounts);
	if (reviewer === undefined) return false;
	const reviews = await askRestPages(run, `repos/${name}/pulls/${number}/reviews?per_page=100`);
	return reviews.some(
		(each) =>
			each.textIfThere("commit_id") === head &&
			isReview(each.at("body").text) &&
			each.at("user").maybe?.at("login").text.toLowerCase() === loginOf(reviewer).toLowerCase(),
	);
}

export async function troubleOf(attempt: Promise<void>): Promise<Trouble | null> {
	try {
		await attempt;
		return null;
	} catch (error) {
		if (error instanceof Trouble) return error;
		throw error;
	}
}
