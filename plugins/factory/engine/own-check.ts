// The reviewer's own check on a commit, where an app reviews: a repository can demand it of this very app before a merge.

import type { Decision } from "./decide.ts";
import { askRestPages } from "./gh.ts";
import { keyOf } from "./identity.ts";
import { isReview } from "./marks.ts";
import { loginOf, reviewerIn } from "./own-logins.ts";
import { checkOn, markCommit } from "./review.ts";
import type { RunProgram } from "./run.ts";
import { type Item, isPass, type ReviewToPost, type Seen, type TickInput } from "./shapes.ts";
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

/** One that a second agent or a person has to look at, too, hasn't passed yet. */
export async function markReview(marking: Marking, { item: { key }, pull, verdict }: ReviewToPost): Promise<void> {
	const hasPassed = isPass(verdict);
	if (hasPassed && marking.decision.items.get(key)?.state !== "ready") return;
	await mark(marking, { ...pull, head: verdict.head }, hasPassed);
}

/** A mark that GitHub didn't take the first time, or that waited for a person. What the reviewer's account never looked at gets none. */
export async function markWhatPassed(marking: Marking, { loop, loopIsOn }: TickInput): Promise<void> {
	if (loop !== "ship" || !loopIsOn) return;
	const { run, repository, pulls, decision } = marking;
	const reviewer = reviewerIn(repository.accounts);
	if (reviewer === undefined) return;
	for (const pull of pulls) {
		if (!isHeld(pull, decision.items.get(keyOf(pull, repository.name)))) continue;
		if (!(await readByItsReviewer(run, repository, pull))) continue;
		if ((await checkOn(run, repository.name, reviewer, pull.head)) !== "success") await mark(marking, pull, true);
	}
}

/**
 * What passed before an app reviewed here, and is held back by a rule: no review of that app stands on its commit, so it
 * is reviewed once more, by it. Its check is given for its own word alone. So is what waits for the factory's approval and
 * goes to another branch now.
 */
export async function backToItsReviewer(run: RunProgram, given: TickInput, seen: Seen): Promise<TickInput> {
	const { repository, pulls } = seen;
	if (given.loop !== "review" || !given.loopIsOn) return given;
	const again = new Set<string>();
	// What was read here was read for the branch it went to then.
	const unread = new Set<string>();
	for (const pull of pulls) {
		const key = keyOf(pull, repository.name);
		const item = given.items.find((each) => each.key === key);
		if (isTurned(pull, item)) unread.add(pull.head);
		if (isTurned(pull, item) || (await lacksItsReviewer(run, repository, pull, item))) again.add(key);
	}
	const asNew = (item: Item): Item => {
		const its = item.sent !== null && unread.has(item.sent) ? { ...item, sent: null } : item;
		return again.has(item.key) ? { ...its, state: "found", passedHead: null } : its;
	};
	return { ...given, items: given.items.map(asNew) };
}

/** Also one that waits for its second look: the first was for the other branch, too. */
function isTurned({ ours, head, approval }: Pull, item: Item | undefined): boolean {
	const hasPassed = item?.state === "ready" || (item?.state === "found" && item.passedHead === head);
	return ours && approval?.standing === "retargeted" && hasPassed && item.head === head;
}

async function lacksItsReviewer(run: RunProgram, repository: Repository, pull: Pull, item: Item | undefined) {
	const isIts = pull.ours && isHeld(pull, item) && reviewerIn(repository.accounts) !== undefined;
	return isIts && !(await readByItsReviewer(run, repository, pull));
}

function isHeld({ mergeState, head }: Pull, item: Item | undefined): boolean {
	return mergeState === "blocked" && item?.state === "ready" && item.head === head;
}

async function readByItsReviewer(run: RunProgram, { name, accounts }: Repository, { number, head }: Pull) {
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

export async function troubleOf(attempt: Promise<unknown>): Promise<Trouble | null> {
	try {
		await attempt;
		return null;
	} catch (error) {
		if (error instanceof Trouble) return error;
		throw error;
	}
}
