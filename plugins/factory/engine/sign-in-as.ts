// Writing on GitHub as one of the accounts people chose for a role. The token is made on the factory's machine, where the
// key lies: for one repository, kept in memory for less than its hour, and given to a program in its environment alone.
// Where GitHub refuses one account the next one is tried, never the machine's own sign-in: that would be somebody else.

import type { Account, Role } from "../accounts.ts";
import { git, writeText } from "./gh.ts";
import { committerOf, loginOf } from "./own-logins.ts";
import type { Program, Ran, RunProgram } from "./run.ts";
import type { Repository } from "./things.ts";
import { Trouble } from "./trouble.ts";

const MINT_MS = 60_000;
const KEPT_MS = 45 * 60_000;

/**
 * `$1`: the app's number; `$2`: its key; `$3`: the repository. Prints GitHub's answer, which has the token. Why there is none
 * GitHub says beside its number: a pause and an app that somebody suspended are both 403.
 */
const MINT = `set -eu
app=$1 key=$2 repo=$3
case $key in "~/"*) key=$HOME/\${key#"~/"} ;; esac
[ -r "$key" ] || { echo "its key $key can't be read" >&2; exit 1; }
b64() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
now=$(date +%s)
claims=$(printf '{"iat":%s,"exp":%s,"iss":"%s"}' "$((now - 60))" "$((now + 540))" "$app" | b64)
said=$(printf '{"alg":"RS256","typ":"JWT"}' | b64).$claims
signed=$(printf '%s' "$said" | openssl dgst -sha256 -sign "$key" -binary | b64)
[ -n "$signed" ] || { echo "its key $key can't be used" >&2; exit 1; }
ask() {
	got=$(printf 'Authorization: Bearer %s.%s\\n' "$said" "$signed" |
		curl -sS -m 25 -w '\\n%{http_code}' -H @- -H 'Accept: application/vnd.github+json' "$@") || return 1
	code=$(printf '%s\\n' "$got" | sed -n '$p')
	got=$(printf '%s\\n' "$got" | sed '$d')
	case $code in 2??) printf '%s\\n' "$got"; return 0 ;; esac
	case $code in [0-9][0-9][0-9]) ;; *) echo 'GitHub gave no status' >&2; return 1 ;; esac
	why=$(printf '%s' "$got" | tr '\\n' ' ' | sed -n 's/^[^"]*"message"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' | cut -c1-120)
	echo "returned error: $code\${why:+: $why}" >&2
	return 1
}
found=$(ask "https://api.github.com/repos/$repo/installation") || { echo "it isn't installed on $repo" >&2; exit 1; }
id=$(printf '%s' "$found" | tr ',{' '\\n\\n' | sed -n 's/^[[:space:]]*"id"[[:space:]]*:[[:space:]]*\\([0-9][0-9]*\\).*/\\1/p' | sed q)
ask -X POST -d "{\\"repositories\\":[\\"\${repo#*/}\\"]}" "https://api.github.com/app/installations/$id/access_tokens"`;

/** GitHub did nothing of what it refused in these words, so somebody else may ask. */
const REFUSED =
	/no sign-in as|HTTP (401|403|429)|Resource not accessible|must have .* access|returned error: (401|403|429)|Permission to .* denied|refusing to allow|rate limit|Authentication failed|could not read Username/i;

/** An account whose number on GitHub nobody has looked up yet. */
type Unproven = Omit<Extract<Account, { kind: "app" }>, "id"> | Omit<Extract<Account, { kind: "user" }>, "id">;

type Kept = { readonly token: string; readonly until: number };
const tokens = new Map<string, Kept>();

export type Minted =
	| { readonly kind: "token"; readonly token: string; readonly may: Readonly<Record<string, unknown>> | null }
	| { readonly kind: "none"; readonly why: string };

/** A new token of `account` for `repository`. `may`: what an app is allowed there; `null`: a user's isn't said. */
async function mint(run: RunProgram, account: Unproven, repository: string): Promise<Minted> {
	const isApp = account.kind === "app";
	const ran = await run(
		isApp
			? { program: "sh", args: ["-c", MINT, "sh", account.app, account.key, repository], timeoutMs: MINT_MS }
			: { program: "gh", args: ["auth", "token", "--user", account.name], timeoutMs: MINT_MS },
	);
	const none = (why: string) => ({ kind: "none", why: `no sign-in as ${account.name}: ${why}` }) as const;
	if (ran.code !== 0) return none(ran.stderr.trim().replace(/\s+/g, " ").slice(-300) || `exit code ${ran.code}`);
	if (!isApp) return { kind: "token", token: ran.stdout.trim(), may: null };
	const said = tokenIn(ran.stdout);
	return said ?? none("GitHub gave no token");
}

/** What can't be read isn't told: it may hold a part of a token. */
function tokenIn(text: string): Extract<Minted, { kind: "token" }> | null {
	// biome-ignore lint/plugin: the caller says that there is no token, and the text may hold a part of one
	try {
		const { token, permissions } = JSON.parse(text);
		return typeof token === "string" && token !== "" ? { kind: "token", token, may: permissions ?? {} } : null;
	} catch {
		return null;
	}
}

async function tokenOf(run: RunProgram, account: Account, repository: string): Promise<Minted> {
	const name = keyOf(account, repository);
	const kept = tokens.get(name);
	// biome-ignore lint/plugin: how old a token is decides nothing about the work
	const now = Date.now();
	if (kept !== undefined && kept.until > now) return { kind: "token", token: kept.token, may: null };
	const minted = await mint(run, account, repository);
	if (minted.kind === "token") tokens.set(name, { token: minted.token, until: now + KEPT_MS });
	return minted;
}

function keyOf(account: Account, repository: string): string {
	return [account.kind, account.name, account.kind === "app" ? `${account.app} ${account.key}` : "", repository].join(
		" ",
	);
}

/** What gh and git get to be signed in with `token`, and with nothing else. */
function signedInWith(token: string): Readonly<Record<string, string>> {
	return { GH_TOKEN: token, GITHUB_TOKEN: "" };
}

/** `run` for the accounts `repository` has for `role`; `run` itself where there are none. */
export function as(run: RunProgram, { name, accounts }: Pick<Repository, "name" | "accounts">, role: Role): RunProgram {
	const chosen = accounts?.[role] ?? [];
	if (chosen.length === 0) return run;
	return async (program) => {
		if (program.program !== "gh" && program.program !== "git") return run(program);
		let last: Ran = { code: 1, stdout: "", stderr: "" };
		for (const account of chosen) {
			last = await ranAs(run, account, name, program);
			if (last.code === 0 || !REFUSED.test(last.stderr)) return last;
		}
		return last;
	};
}

async function ranAs(run: RunProgram, account: Account, repository: string, program: Program): Promise<Ran> {
	const minted = await tokenOf(run, account, repository);
	if (minted.kind === "none") return { code: 1, stdout: "", stderr: minted.why };
	const ran = await run({ ...program, env: signedInWith(minted.token) });
	// A new one is made the next time: this one may have been taken back.
	if (ran.code !== 0 && REFUSED.test(ran.stderr)) tokens.delete(keyOf(account, repository));
	return ran;
}

const FILE = "factory-sign-in";
const HELPER = "credential.https://github.com.helper";
const BY_HTTPS = "url.https://github.com/.insteadOf";

/** Has a session that pushes from `folder` itself do so as the accounts that build, or takes that back. */
export async function signInFolder(run: RunProgram, folder: string, repository: Repository): Promise<void> {
	const chosen = repository.isPublic ? [] : (repository.accounts?.dev ?? []);
	const file = (await git(run, folder, "rev-parse", "--path-format=absolute", "--git-path", FILE)).trim();
	const set = (...args: readonly string[]) => git(run, folder, "config", "--worktree", ...args);
	const was = (await git(run, folder, "config", "--default", "", "--get", "factory.signedInAs")).trim();
	if (chosen.length === 0) {
		if (was !== "")
			for (const name of ["factory.signedInAs", HELPER, BY_HTTPS, "user.name", "user.email"])
				await set("--unset-all", name);
		return;
	}
	await writeText(run, file, helperFor(chosen, repository.name));
	const { name, email } = committerOf(repository);
	await set("--replace-all", "factory.signedInAs", name);
	await set("--replace-all", "user.name", name);
	await set("--replace-all", "user.email", email);
	await set("--replace-all", BY_HTTPS, "git@github.com:");
	await set("--replace-all", HELPER, "");
	await set("--add", HELPER, `!sh ${quoted(file)}`);
}

/** A helper as git asks it. It holds no token: it makes one each time. */
function helperFor(accounts: readonly Account[], repository: string): string {
	const tries = accounts.map((account) =>
		account.kind === "app"
			? `mint ${[account.app, account.key, repository].map(quoted).join(" ")} | tr ',{' '\\n\\n' | sed -n 's/^[[:space:]]*"token"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' | sed q`
			: `gh auth token --user ${quoted(account.name)}`,
	);
	return [
		'[ "$1" = get ] || exit 0',
		`mint() { sh -c ${quoted(MINT)} sh "$@"; }`,
		...tries.map((one) => `[ -n "\${token:-}" ] || token=$(${one})`),
		'[ -z "$token" ] || printf "username=x-access-token\\npassword=%s\\n" "$token"',
		"",
	].join("\n");
}

function quoted(text: string): string {
	return `'${text.replaceAll("'", "'\\''")}'`;
}

const NEEDS: Readonly<Record<Role, readonly string[]>> = {
	dev: ["contents", "pull_requests"],
	review: ["pull_requests"],
	// GitHub counts an approval only of who may write.
	approve: ["contents", "pull_requests"],
	general: ["contents", "pull_requests"],
};

/** One of people's lines as an account that works in each of `repositories`; throws why it doesn't. */
export async function provenAccount(
	run: RunProgram,
	line: string,
	role: Role,
	repositories: readonly string[],
): Promise<Account> {
	const [name = "", app = "", key = ""] = line.split(" ");
	const asked = app === "" ? ({ kind: "user", name } as const) : ({ kind: "app", name, app, key } as const);
	const tokens: string[] = [];
	for (const repository of repositories) tokens.push(await provenIn(run, asked, role, repository));
	const [token] = tokens;
	if (token === undefined) throw new Trouble("Add a repository first: an account is tried there.");
	return { ...asked, id: await idOf(run, token, asked) };
}

async function provenIn(run: RunProgram, asked: Unproven, role: Role, repository: string): Promise<string> {
	const minted = await mint(run, asked, repository);
	if (minted.kind === "none") throw new Trouble(`${repository}: ${minted.why}`);
	const { token, may } = minted;
	const missing = may === null ? [] : NEEDS[role].filter((each) => may[each] !== "write");
	if (missing.length === 0) return token;
	throw new Trouble(`${asked.name} may not write ${missing.join(" and ")} in ${repository}.`);
}

async function idOf(run: RunProgram, token: string, asked: Pick<Account, "kind" | "name">): Promise<number> {
	const args = ["api", "graphql", "-f", "query={viewer {login databaseId}}"];
	const ran = await run({ program: "gh", args, env: signedInWith(token), timeoutMs: MINT_MS });
	if (ran.code !== 0) throw new Trouble(`GitHub doesn't say who ${asked.name} is.`, { retry: true });
	const { login, databaseId } = JSON.parse(ran.stdout).data.viewer;
	if (String(login).toLowerCase() !== loginOf(asked).toLowerCase())
		throw new Trouble(`That sign-in is ${login}, not ${loginOf(asked)}.`);
	return Number(databaseId);
}

/** What doesn't work now of a repository's accounts, a sentence each. */
export async function accountsOut(run: RunProgram, { name, accounts }: Repository): Promise<readonly string[]> {
	const all =
		accounts === undefined ? [] : [...accounts.dev, ...accounts.review, ...accounts.approve, ...accounts.general];
	const each = new Map(all.map((account) => [keyOf(account, name), account]));
	const out: string[] = [];
	for (const account of each.values()) {
		const minted = await mint(run, account, name);
		if (minted.kind === "none") out.push(`${name}: ${minted.why}`);
	}
	return out;
}
