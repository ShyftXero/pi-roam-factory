// A played GitHub that knows the factory's accounts: each call is made as whoever its token belongs to.
import type { Account, Accounts } from "../../accounts.ts";
import { loginOf } from "../../engine/own-logins.ts";
import type { RunProgram } from "../../engine/run.ts";
import type { PlayedGitHub } from "./played-github.ts";

export const app = (name: string, number: string): Account => ({
	kind: "app",
	name,
	app: number,
	key: `~/keys/${name}.pem`,
	id: Number(number),
});
export const BUILDER = app("shop-dev", "11");
export const REVIEWER = app("shop-review", "22");
export const KEEPER = app("shop-keeper", "33");
export const ALL: Accounts = { dev: [BUILDER], review: [REVIEWER], approve: [], general: [KEEPER] };

export type Calls = {
	/** Who wrote where, in order. */
	readonly written: string[];
	/** How often a token was made, by account. */
	readonly made: string[];
	/** Accounts GitHub refuses, with its words. */
	readonly refused: Map<string, string>;
	/** Accounts that get no token. */
	readonly without: Set<string>;
};

/** Has `github` know `accounts`. */
export function knows(github: PlayedGitHub, ...accounts: readonly Account[]): Calls {
	const calls: Calls = { written: [], made: [], refused: new Map(), without: new Set() };
	Object.assign(github, {
		run: signedIn(github, github.run, accounts, calls),
		...("start" in github ? { start: signedIn(github, github.start as RunProgram, accounts, calls) } : {}),
	});
	return calls;
}

function signedIn(github: PlayedGitHub, inner: RunProgram, accounts: readonly Account[], calls: Calls): RunProgram {
	return async (program) => {
		const asked = accounts.find(
			(each) =>
				(each.kind === "app" && program.program === "sh" && program.args[3] === each.app) ||
				(each.kind === "user" && program.args.join(" ") === `auth token --user ${each.name}`),
		);
		if (asked !== undefined) return minted(calls, asked);
		const { env, ...plain } = program;
		if (env?.GH_TOKEN === undefined) return inner(program);
		const login = env.GH_TOKEN.replace("token of ", "");
		const why = calls.refused.get(login);
		if (why !== undefined) return { code: 1, stdout: "", stderr: why };
		if (program.program === "gh" && program.stdin !== undefined)
			calls.written.push(`${login} ${program.args.find((arg) => arg.startsWith("repos/"))}`);
		const before = github.viewer;
		github.viewer = login;
		try {
			return await inner(plain);
		} finally {
			github.viewer = before;
		}
	};
}

function minted(calls: Calls, account: Account) {
	const login = loginOf(account);
	calls.made.push(login);
	if (calls.without.has(login)) return { code: 1, stdout: "", stderr: "its key can't be read" };
	const token = `token of ${login}`;
	const permissions = { contents: "write", pull_requests: "write" };
	return { code: 0, stdout: account.kind === "app" ? JSON.stringify({ token, permissions }) : token, stderr: "" };
}
