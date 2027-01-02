// How the played GitHub takes an approval and a dismissal: never the author's own, and one is all a repository demands.
import type { PlayedPull } from "./played-github.ts";

/** A review as REST gives it. */
export type RestReview = {
	readonly user: { readonly login: string } | null;
	readonly commit_id?: string;
	readonly body: string;
	state?: string;
	readonly submitted_at?: string;
};

/** What the review is then. */
export function stateOfReview(pull: PlayedPull, viewer: string, event: string | undefined): string {
	if (event !== "APPROVE") return "COMMENTED";
	const author = pull.author?.__typename === "Bot" ? `${pull.author.login}[bot]` : pull.author?.login;
	if (author === viewer) throw refused("gh: Can not approve your own pull request (HTTP 422)");
	if (pull.reviewDecision === "REVIEW_REQUIRED")
		Object.assign(pull, { reviewDecision: "APPROVED", mergeStateStatus: pull.onceApproved });
	return "APPROVED";
}

/** What its timeline says. */
export type PlayedEvent =
	| { __typename: "BaseRefChangedEvent" | "AutomaticBaseChangeSucceededEvent"; createdAt: string }
	| { __typename: "ReviewDismissedEvent"; dismissalMessage: string | null; review: { id: string } | null };

/** What was set on a commit, and by whom. */
export type PlayedStatus = {
	readonly head: string;
	readonly context: string;
	readonly state: string;
	readonly created_at: string;
	readonly creator: { readonly login: string } | null;
};

/** Each review has an id of its own. */
export function withIds<T extends Pick<PlayedPull, "number" | "own">>({ own, ...pull }: T) {
	const nodes = own.nodes.map((each, at) => ({ ...each, id: `review-${pull.number}-${at}` }));
	return { ...pull, reviews: { nodes } };
}

function toApprove(pull: PlayedPull | undefined): unknown {
	if (pull === undefined) return { data: { node: null } };
	const { isDraft, createdAt, headRefOid, baseRefName, reviewDecision, latestOpinionatedReviews, events } = pull;
	return {
		data: {
			node: {
				...{ id: `pull-${pull.number}`, state: pull.ended === null ? "OPEN" : "CLOSED", isDraft, createdAt },
				...{ headRefOid, baseRefName, reviewDecision, latestOpinionatedReviews },
				reviews: withIds(pull).reviews,
				timelineItems: { nodes: events },
			},
		},
	};
}

/** What is asked about an approval alone; `undefined`: something else is. */
export function answerTo(question: string, pulls: readonly PlayedPull[], given: Record<string, string>): unknown {
	if (question.includes("dismissPullRequestReview")) return dismissed(pulls, given);
	if (!question.includes("id state isDraft")) return undefined;
	return toApprove(pulls.find(({ number }) => given.pull === `pull-${number}`));
}

/** A person, or the factory, dismisses a review. */
export function dismissed(
	pulls: readonly PlayedPull[],
	{ review = "", message = "" }: Record<string, string>,
): unknown {
	const [, number, at] = review.split("-");
	const pull = pulls.find((each) => String(each.number) === number);
	const its = pull?.own.nodes[Number(at)];
	if (pull === undefined || its === undefined) throw refused("gh: Could not resolve to a node (HTTP 404)");
	its.state = "DISMISSED";
	pull.events.push({ __typename: "ReviewDismissedEvent", dismissalMessage: message, review: { id: review } });
	if (pull.reviewDecision === "APPROVED")
		Object.assign(pull, { reviewDecision: "REVIEW_REQUIRED", mergeStateStatus: "BLOCKED" });
	return { data: { dismissPullRequestReview: { pullRequestReview: { id: review } } } };
}

export function whyNotMerged({ reviewDecision, mergeStateStatus }: PlayedPull): string | null {
	if (reviewDecision === "REVIEW_REQUIRED") return "gh: At least 1 approving review is required (HTTP 405)";
	return mergeStateStatus === "BLOCKED" ? "gh: Required status check “build” is expected. (HTTP 405)" : null;
}

export const REFUSED = "Refused";

/** What gh prints as an error when GitHub says no. */
export function refused(words: string): Error {
	const error = new Error(words);
	error.name = REFUSED;
	return error;
}

/** When something is written: each a second later than the last, and never before GitHub's clock. */
export class Moments {
	#last = 0;

	after(clockSays: string): string {
		this.#last = Math.max(Date.parse(clockSays), this.#last) + 1000;
		return new Date(this.#last).toISOString();
	}
}
