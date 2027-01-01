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

export function ownLogins(accounts: Accounts | undefined): ReadonlySet<string> {
	const all = accounts === undefined ? [] : [...accounts.dev, ...accounts.review, ...accounts.general];
	return new Set(all.map((account) => loginOf(account).toLowerCase()));
}

/** In whose name commits are made: the first account that builds, else whoever is signed in. */
export function committerOf({ viewerName, viewerEmail, accounts }: Repository): { name: string; email: string } {
	const first = accounts?.dev[0];
	if (first === undefined) return { name: viewerName, email: viewerEmail };
	const name = loginOf(first);
	return { name, email: `${first.id}+${name}@users.noreply.github.com` };
}
