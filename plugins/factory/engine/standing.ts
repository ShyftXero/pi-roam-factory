// Whether the factory may approve exactly this commit, and which of its approvals may not stand any longer. All of it is read
// out of one answer of GitHub. GitHub moves an approval to the newest commit when it merges the base into the branch, so the
// commit it names proves nothing alone: its own words have to name the same one.

import type { Answer } from "./answer.ts";
import { loginIn } from "./login.ts";
import { type ReviewMark, reviewIn } from "./marks.ts";
import { approversOf, hasApprovers, isItsReviewers, isOf, isOurs } from "./own-logins.ts";
import type { Approval, Given, Pull, Repository, Standing } from "./things.ts";

const STAMP = /^VERDICT: ship @ ([0-9a-f]{40})\s*$/m;
/** An approval that the factory dismissed itself says nothing of what a person wants. */
const TAKEN_BACK = "Factory takes its approval back:";

export const FOUND_SOMETHING = "a later review of the same commit found something to change";

/** The line that says which commit may go in. */
export function stampOf(head: string): string {
	return `VERDICT: ship @ ${head}`;
}

export function whyTakenBack(why: string): string {
	return `${TAKEN_BACK} ${why}.`;
}

type Review = {
	readonly id: string;
	readonly by: string;
	readonly state: string;
	/** Both name the commit that is asked about. */
	readonly isOfHead: boolean;
	readonly mark: ReviewMark | null;
	readonly isStamped: boolean;
	readonly at: string;
};

/** `node`: a pull request, asked about with what happened since its review. */
export function sinceItsReview(
	node: Answer,
	repository: Repository,
	author: string,
): Pick<Pull, "approval" | "isTurned"> {
	const head = node.at("headRefOid").text;
	const reviews = node.at("reviews", "nodes").list.map((each) => reviewOf(each, head));
	const newest = reviews.findLast(
		({ by, isOfHead, mark }) => mark !== null && isOfHead && isItsReviewers(repository, by),
	);
	// One by another sign-in of the factory's may be all there is, and holds as long as nobody gave it another branch.
	const anyOfOurs = reviews.findLast(({ by, isOfHead, mark }) => mark !== null && isOfHead && isOurs(repository, by));
	const isTurned = turnedAfter(node, newest ?? anyOfOurs);
	const approval = approvalIn(node, { repository, author, reviews, newest, isTurned });
	return { ...(isTurned && { isTurned }), ...(approval !== null && { approval }) };
}

type Known = {
	readonly repository: Repository;
	readonly author: string;
	readonly reviews: readonly Review[];
	/** Its reviewer's newest one of this commit. */
	readonly newest: Review | undefined;
	readonly isTurned: boolean;
};

/** `null`: none is demanded or stands, or nobody gives one. */
function approvalIn(node: Answer, { repository, author, reviews, newest, isTurned }: Known): Approval | null {
	if (!hasApprovers(repository)) return null;
	const own = reviews.filter(({ by, isStamped }) => isStamped && isAnApprover(repository, by));
	const given = own
		.filter(({ state }) => state === "APPROVED")
		.map(({ id, by, isOfHead }): Given => ({ id, by, wrong: whyWrong(isOfHead, newest, isTurned) }));
	if (node.at("reviewDecision").maybe?.text !== "REVIEW_REQUIRED" && given.length === 0) return null;

	const isGiven = given.some(({ wrong }) => wrong === null);
	const taken = takenBack(node);
	const isDismissed = own.some(({ id, state, isOfHead }) => isOfHead && state === "DISMISSED" && !taken.has(id));
	// The first that holds.
	const all: readonly (readonly [Standing, boolean])[] = [
		["nobody may", approversOf(repository, author).length === 0],
		["unread", newest?.mark?.verdict !== "pass"],
		["retargeted", isTurned],
		["refused", isRefused(node, repository, reviews)],
		["given", isGiven],
		["dismissed", isDismissed],
	];
	const standing = all.find(([, holds]) => holds)?.[0] ?? "may be given";
	return { id: node.at("id").text, standing, given };
}

function reviewOf(review: Answer, head: string): Review {
	const text = review.at("body").text;
	const mark = reviewIn(text);
	const stamp = STAMP.exec(text)?.[1];
	return {
		id: review.at("id").text,
		by: loginIn(review.at("author")) ?? "ghost",
		state: review.at("state").text,
		isOfHead: review.at("commit").maybe?.at("oid").text === head && (stamp ?? mark?.head) === head,
		mark,
		isStamped: stamp !== undefined,
		// One that isn't sent yet has no time, and no state that counts here.
		at: review.at("submittedAt").maybe?.text ?? "",
	};
}

function isAnApprover({ accounts }: Repository, login: string): boolean {
	return (accounts?.approve ?? []).some((account) => isOf(account, login));
}

function whyWrong(isOfHead: boolean, newest: Review | undefined, isTurned: boolean): string | null {
	if (!isOfHead) return "there is a newer commit";
	if (newest?.mark?.verdict === "changes") return FOUND_SOMETHING;
	return isTurned ? "the branch it goes to changed after its review" : null;
}

/**
 * Whether it was given another branch to go to after its reviewer began: a review compares with the one it knew then. What
 * was read before it came to GitHub, or by nobody GitHub still shows, was read before all that happened there.
 */
function turnedAfter(node: Answer, review: Review | undefined): boolean {
	const begun = Date.parse(review?.mark?.begun ?? "");
	const isKnown = review !== undefined && !Number.isNaN(begun);
	const read = isKnown ? Math.min(begun, Date.parse(review.at)) : Date.parse(node.at("createdAt").text);
	return eventsOf(node).some(
		(event) => event.at("__typename").text !== DISMISSED && Date.parse(event.at("createdAt").text) >= read,
	);
}

const DISMISSED = "ReviewDismissedEvent";

function eventsOf(node: Answer): readonly Answer[] {
	return node.at("timelineItems", "nodes").list;
}

function takenBack(node: Answer): ReadonlySet<string> {
	const own = eventsOf(node).filter(
		(event) =>
			event.at("__typename").text === DISMISSED && event.textIfThere("dismissalMessage")?.startsWith(TAKEN_BACK),
	);
	return new Set(own.flatMap((event) => event.at("review").maybe?.at("id").text ?? []));
}

/** GitHub lists the opinions of those who may write. An app of the factory's may not be among them, so each is looked at. */
function isRefused(node: Answer, repository: Repository, reviews: readonly Review[]): boolean {
	const listed = node.at("latestOpinionatedReviews", "nodes").list.map((each) => each.at("state").text);
	const opinions = reviews.filter(
		({ by, state }) =>
			(isOurs(repository, by) || isAnApprover(repository, by)) && !["COMMENTED", "PENDING"].includes(state),
	);
	const latest = new Map(opinions.map(({ by, state }) => [by.toLowerCase(), state]));
	return [...listed, ...latest.values()].includes("CHANGES_REQUESTED");
}
