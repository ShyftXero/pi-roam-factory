// How the played GitHub takes an approval: never the author's own, and one is all a repository demands.
import type { PlayedPull } from "./played-github.ts";

/** A review as REST gives it. */
export type RestReview = {
	readonly user: { readonly login: string } | null;
	readonly commit_id?: string;
	readonly body: string;
	state?: string;
};

/** What the review is then. */
export function stateOfReview(pull: PlayedPull, viewer: string, event: string | undefined): string {
	if (event !== "APPROVE") return "COMMENTED";
	const author = pull.author?.__typename === "Bot" ? `${pull.author.login}[bot]` : pull.author?.login;
	if (author === viewer) throw refused("gh: Can not approve your own pull request (HTTP 422)");
	if (pull.reviewDecision === "REVIEW_REQUIRED")
		Object.assign(pull, { reviewDecision: "APPROVED", mergeStateStatus: "CLEAN" });
	return "APPROVED";
}

export const REFUSED = "Refused";

/** What gh prints as an error when GitHub says no. */
export function refused(words: string): Error {
	const error = new Error(words);
	error.name = REFUSED;
	return error;
}
