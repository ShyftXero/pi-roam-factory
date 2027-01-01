import type { Answer } from "./answer.ts";
import { askIfThere } from "./gh.ts";
import { loginIn } from "./login.ts";
import type { RunProgram } from "./run.ts";

const TIED = ["OWNER", "MEMBER", "COLLABORATOR"];

/** Who may write to the repository, asked once per person. */
export class People {
	readonly #run: RunProgram;
	readonly #repository: string;
	readonly #issueApps: ReadonlySet<string>;
	readonly #own: ReadonlySet<string>;
	readonly #known = new Map<string, boolean>();

	/** `issueApps`: the apps whose issues count as those of somebody with write access. Nothing else they write does.
	 * `own`: the factory's accounts, in lower case. What they say counts as the factory's, but an issue of theirs doesn't. */
	constructor(
		run: RunProgram,
		repository: string,
		issueApps: readonly string[] = [],
		own: ReadonlySet<string> = new Set(),
	) {
		this.#own = own;
		this.#run = run;
		this.#repository = repository;
		this.#issueApps = new Set(issueApps.map((name) => name.toLowerCase()));
	}

	/** Did somebody with write access write this, or the factory itself? */
	async wrote(text: Answer): Promise<boolean> {
		return this.#own.has(loginIn(text.at("author"))?.toLowerCase() ?? "") || this.#aPersonWrote(text);
	}

	/** Only those GitHub ties to the repository are asked about. */
	async #aPersonWrote(text: Answer): Promise<boolean> {
		const account = text.at("author").maybe;
		const tied = TIED.includes(text.at("authorAssociation").text);
		if (account === null || account.at("__typename").text !== "User" || !tied) return false;

		return this.#asksOnce(account.at("login").text);
	}

	/** The same of an issue, which one of the apps people named may have written, too. */
	async wroteIssue(issue: Answer): Promise<boolean> {
		return this.#isIssueApp(issue.at("author")) || this.#aPersonWrote(issue);
	}

	/** Was its text left by somebody with write access, or never touched since it was written? One nobody can name has none. */
	async leftAsItIs(text: Answer): Promise<boolean> {
		if (text.at("lastEditedAt").maybe === null) return true;
		if (this.#isIssueApp(text.at("editor"))) return true;
		const editor = text.at("editor").maybe;
		return editor !== null && editor.at("__typename").text === "User" && this.#asksOnce(editor.at("login").text);
	}

	/** The same of a text as REST tells it. */
	async wroteInRest(text: Answer): Promise<boolean> {
		const login = text.at("user").maybe?.at("login").text.toLowerCase() ?? "";
		return this.#own.has(login) || this.#aPersonWroteInRest(text);
	}

	async #aPersonWroteInRest(text: Answer): Promise<boolean> {
		const account = text.at("user").maybe;
		const tied = TIED.includes(text.at("author_association").text);
		return account !== null && account.at("type").text === "User" && tied && this.#asksOnce(account.at("login").text);
	}

	/** `wroteIssue` of an issue as REST tells it, which puts `[bot]` behind the name of an app. */
	async wroteIssueInRest(issue: Answer): Promise<boolean> {
		const user = issue.at("user").maybe;
		const isApp = user?.at("type").text === "Bot" && this.#names(user.at("login").text.replace(/\[bot\]$/, ""));
		return isApp || this.#aPersonWroteInRest(issue);
	}

	#isIssueApp(account: Answer): boolean {
		const app = account.maybe;
		return app?.at("__typename").text === "Bot" && this.#names(app.at("login").text);
	}

	#names(app: string): boolean {
		return this.#issueApps.has(app.toLowerCase());
	}

	async #asksOnce(login: string): Promise<boolean> {
		const known = this.#known.get(login);
		if (known !== undefined) return known;
		const mayWrite = await this.#mayWrite(login);
		this.#known.set(login, mayWrite);
		return mayWrite;
	}

	async #mayWrite(login: string): Promise<boolean> {
		const path = `repos/${this.#repository}/collaborators/${encodeURIComponent(login)}/permission`;
		const answer = await askIfThere(this.#run, path);
		return answer !== null && ["admin", "write"].includes(answer.at("permission").text);
	}
}
