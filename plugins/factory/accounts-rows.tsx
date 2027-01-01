// The accounts on GitHub in whose name a factory writes there: a row for each role, and a sheet with one on each line.

import { Button, Field, Stack, TextArea } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useMessages,
	useSheet,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { MayConfigure } from "./access.ts";
import { type Accounts, areAccounts, lineOf, linesIn, ROLES, type Role } from "./accounts.ts";
import { messages } from "./messages.ts";

const WORDS = {
	dev: ["accountsDev", "accountsDevLine"],
	review: ["accountsReview", "accountsReviewLine"],
	approve: ["accountsApprove", "accountsApproveLine"],
	general: ["accountsGeneral", "accountsGeneralLine"],
} as const;

type Props = { readonly accounts: Accounts; readonly may: MayConfigure | undefined };

export function AccountsRows({ accounts, may }: Props) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<section aria-label={t("accounts")} data-factory-accounts="">
			<RowHeading>{t("accounts")}</RowHeading>
			<RowNote>{t("accountsLine")}</RowNote>
			<RowList>
				{ROLES.map((role) => (
					<ValueRow
						description={t(WORDS[role][1])}
						key={role}
						label={t(WORDS[role][0])}
						value={
							accounts[role].map(({ name }) => name).join(", ") ||
							t(role === "approve" ? "accountsNobody" : "accountsNone")
						}
						{...(may === undefined ? {} : { onChoose: () => sheet.open(`accounts-${role}`) })}
					/>
				))}
			</RowList>
			{ROLES.map((role) =>
				may !== undefined && sheet.isOpen(`accounts-${role}`) ? (
					<SheetFrame key={role} onClose={sheet.close} title={t(WORDS[role][0])}>
						<Lines accounts={accounts} may={may} onSaved={sheet.close} role={role} />
					</SheetFrame>
				) : null,
			)}
		</section>
	);
}

function Lines({
	role,
	accounts,
	may,
	onSaved,
}: {
	readonly role: Role;
	readonly accounts: Accounts;
	readonly may: MayConfigure;
	readonly onSaved: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(may);
	const [text, setText] = useState(accounts[role].map(lineOf).join("\n"));
	const lines = linesIn(text);
	const fits = areAccounts(lines);
	const save = async () => {
		const saved = await action.run((ctx) => may.setAccounts({ role, accounts: [...lines] }, ctx));
		if (saved.kind === "done") onSaved();
	};
	return (
		<Stack align="stretch" gap="medium">
			<Field.Root invalid={!fits}>
				<Field.Label>{t("accountsField")}</Field.Label>
				<TextArea onValueChange={setText} rows={4} value={text} />
				<Field.Description role="status">{t(fits ? "accountsHelp" : "accountsInvalid")}</Field.Description>
			</Field.Root>
			<ErrorLine text={action.error} />
			<Stack align="end">
				<Button disabled={!fits} onClick={() => void save()} pending={action.pending}>
					{t("save")}
				</Button>
			</Stack>
		</Stack>
	);
}
