// What the played GitHub says of an issue beside the list of them: what blocks it, and how it is when asked for alone, as a
// pull request is.

import type { PlayedIssue, PlayedPull } from "./played-github.ts";

export type PlayedBlocker = { number: number; state: "OPEN" | "CLOSED"; repository: { nameWithOwner: string } };

export function blocker(number: number, repository = "acme/shop"): PlayedBlocker {
	return { number, state: "OPEN", repository: { nameWithOwner: repository } };
}

/** One of the list, as GraphQL gives it. */
export function listedIssue({ open: _open, labels, ...fields }: PlayedIssue) {
	return { ...fields, labels: { nodes: labels.map((name) => ({ name })) } };
}

/** Where the sign-in can't read a blocker or a sub-issue, GitHub refuses that one alone and answers all else. */
export function withRefusals(page: object, issues: readonly Pick<PlayedIssue, "blockedBy" | "subIssues">[]): object {
	const isRefused = issues.some(({ blockedBy, subIssues }) => [...blockedBy.nodes, ...subIssues.nodes].includes(null));
	return isRefused ? { ...page, errors: [{ type: "FORBIDDEN" }] } : page;
}

export function restIssue({ open, labels }: PlayedIssue): unknown {
	return { state: open ? "open" : "closed", labels: labels.map((name) => ({ name })) };
}

export function restPull({
	number,
	author,
	ended,
	endedAt,
	headRefOid,
	baseRefName,
	isCrossRepository,
}: PlayedPull): unknown {
	return {
		state: ended === null ? "open" : "closed",
		merged: ended === "merged",
		merged_at: ended === "merged" ? endedAt : null,
		closed_at: ended === null ? null : endedAt,
		number,
		user: author && { login: author.login },
		base: { ref: baseRefName },
		head: { sha: headRefOid, repo: { full_name: isCrossRepository ? "somebody/shop" : "acme/shop" } },
	};
}

/** One page of a list in GraphQL. */
export function pageOf(
	name: string,
	entries: readonly unknown[],
	{ after = "0", size }: { readonly after: string | undefined; readonly size: number },
): object {
	const start = Number(after);
	const end = start + size;
	const pageInfo = { hasNextPage: end < entries.length, endCursor: String(end) };
	return { data: { repository: { [name]: { pageInfo, nodes: entries.slice(start, end) } } } };
}
