// Accounts on GitHub as somebody named them, tried before they are kept.

import type { Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { Account, AccountsAsked } from "./accounts.ts";
import { askEngine } from "./engine-call.ts";
import { notAsked } from "./refused.ts";
import type { Parts } from "./store-parts.ts";
import type { FactoryLine } from "./tables.ts";

/** What people wrote as accounts that were tried in every repository of the factory, all of them or none. */
export async function provenAccounts(
	{ reach, rows, tx }: Parts,
	line: FactoryLine,
	{ role, accounts }: AccountsAsked,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<readonly Account[]> {
	const names = (await tx((own) => rows.repositoriesOf(own, line.factory), ctx)).map(({ repository }) => repository);
	const prove = async (...[use, run]: Parameters<Parameters<typeof askEngine<Account[]>>[2]>) => {
		const proven: Account[] = [];
		for (const each of accounts) proven.push(await use.provenAccount(run, each, role, names));
		return proven;
	};
	const said = await askEngine(reach, line, prove, ctx);
	if (said.kind === "failed") throw notAsked(`Nothing was changed: ${said.text}`);
	return said.answer;
}
