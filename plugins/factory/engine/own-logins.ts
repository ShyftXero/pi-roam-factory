// Which accounts on GitHub are the factory's own, and in whose name its commits are made.

import type { Account, Accounts } from "../accounts.ts";
import type { Repository } from "./things.ts";

/** What GitHub calls an account: an app has `[bot]` behind its name, which no user can have. */
export function loginOf({ kind, name }: Pick<Account, "kind" | "name">): string {
	return kind === "app" ? `${name}[bot]` : name;
}

/** Whether `login` is the factory: the machine's own sign-in, or one of its accounts. */
export function isOurs({ viewer, accounts }: Pick<Repository, "viewer" | "accounts">, login: string | null): boolean {
	return login !== null && (login === viewer || ownLogins(accounts).has(login.toLowerCase()));
}

/** Who only approves isn't among them: that may be a person, whose words are their own. */
export function ownLogins(accounts: Accounts | undefined): ReadonlySet<string> {
	const all = accounts === undefined ? [] : [...accounts.dev, ...accounts.review, ...accounts.general];
	return new Set(all.map((account) => loginOf(account).toLowerCase()));
}

export function isOf(account: Account, login: string): boolean {
	return loginOf(account).toLowerCase() === login.toLowerCase();
}

/** Who may approve what `author` opened, in order: GitHub takes no approval of the author's own. */
export function approversOf({ accounts }: Pick<Repository, "accounts">, author: string): readonly Account[] {
	return (accounts?.approve ?? []).filter((account) => !isOf(account, author));
}

export function hasApprovers({ accounts }: Pick<Repository, "accounts">): boolean {
	return (accounts?.approve ?? []).length > 0;
}

export function hasAccounts(accounts: Accounts | undefined): accounts is Accounts {
	return accounts !== undefined && Object.values(accounts).some((some) => some.length > 0);
}

/** The app that reviews: it has a check of its own. */
export function reviewerIn(accounts: Repository["accounts"]): Account | undefined {
	return accounts?.review.find(({ kind }) => kind === "app");
}

/** Where an app reviews, only its own word is its review: one by the machine's sign-in came before it. */
export function isItsReviewers(
	{ viewer, accounts }: Pick<Repository, "viewer" | "accounts">,
	login: string | null,
): boolean {
	if (reviewerIn(accounts) === undefined) return isOurs({ viewer, accounts }, login);
	return login !== null && (accounts?.review ?? []).some((account) => isOf(account, login));
}

/** In whose name commits are made: the first account that builds, else whoever is signed in. */
export function committerOf({ viewerName, viewerEmail, accounts }: Repository): { name: string; email: string } {
	const first = accounts?.dev[0];
	if (first === undefined) return { name: viewerName, email: viewerEmail };
	const name = loginOf(first);
	return { name, email: `${first.id}+${name}@users.noreply.github.com` };
}
