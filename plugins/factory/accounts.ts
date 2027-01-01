// The accounts on GitHub in whose name a factory writes there, by what they do. Each role takes one or more, in order:
// the next one steps in where one is refused. A role without any is done with the machine's own sign-in, as is all reading;
// only `approve` without any isn't done at all.

import { arr, int, lit, method, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";

/**
 * `dev`: commits, pull requests and answers; `review`: reviews; `approve`: the approval of what passed, by the first that
 * isn't its author; `general`: merges, labels and what is left.
 */
export const ROLES = ["dev", "review", "approve", "general"] as const;
export const Role = oneOf(...ROLES);
export type Role = Static<typeof Role>;

const NAME = "[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*";
const KEY = "(?:~|)/[^\\s'\"]+";
const Name = str({ max: 100, pattern: `^${NAME}$` });
const MOST = 10;

/** An account as it is kept, once it was tried. `id`: the number GitHub has for it, which its commits name. */
export const Account = union([
	/** An app of GitHub: `app`, its number; `key`, where its private key lies on the factory's machine. */
	obj({
		kind: lit("app"),
		name: Name,
		app: str({ pattern: "^[0-9]{1,15}$" }),
		key: str({ max: 500, pattern: `^${KEY}$` }),
		id: int({ min: 0 }),
	}),
	/** A user that is signed in to gh on that machine. */
	obj({ kind: lit("user"), name: Name, id: int({ min: 0 }) }),
]);
export type Account = Static<typeof Account>;

const Some = arr(Account, { max: MOST });
/** As stored before somebody could approve. */
export const FirstAccounts = obj({ dev: Some, review: Some, general: Some });
export const Accounts = obj({ dev: Some, review: Some, approve: Some, general: Some });
export type Accounts = Static<typeof Accounts>;

export const NO_ACCOUNTS: Accounts = { dev: [], review: [], approve: [], general: [] };

/** One account as people write it: `name number key-file` of an app, or a user's name alone. */
const AccountLine = str({ max: 700, pattern: `^${NAME}(?: [0-9]{1,15} ${KEY})?$` });

/** The accounts a role gets, as people write them; none: the machine's own sign-in, or nobody who approves. */
export const ACCOUNTS_ASKED = { role: Role, accounts: arr(AccountLine, { max: MOST }) };
export const AccountsAsked = obj(ACCOUNTS_ASKED);
export type AccountsAsked = Static<typeof AccountsAsked>;

export const accountState = { accounts: Accounts };
export const accountMethods = {
	/** Tries each on the factory's machine first, and refuses all where one doesn't work. */
	setAccounts: method(AccountsAsked),
};

export function lineOf(account: Account): string {
	return account.kind === "user" ? account.name : `${account.name} ${account.app} ${account.key}`;
}

/** The lines of `text`, each with single spaces. */
export function linesIn(text: string): readonly string[] {
	const lines = text
		.split("\n")
		.map((line) => line.trim().replace(/\s+/g, " ").replace(/^@/, "").replace("[bot]", ""));
	return [...new Set(lines)].filter((line) => line !== "");
}

export function areAccounts(lines: readonly string[]): boolean {
	const fits = new RegExp(`^${NAME}(?: [0-9]{1,15} ${KEY})?$`);
	return lines.length <= MOST && lines.every((line) => fits.test(line));
}
