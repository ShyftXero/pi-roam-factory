import type { Answer } from "./answer.ts";

/** Whose account it is, by the name REST has for it: GraphQL leaves the `[bot]` of an app away, and a user could have that name. */
export function loginIn(author: Answer): string | null {
	const account = author.maybe;
	if (account === null) return null;
	const login = account.at("login").text;
	const isApp = account.textIfThere("__typename") === "Bot";
	return isApp && !login.endsWith("[bot]") ? `${login}[bot]` : login;
}
