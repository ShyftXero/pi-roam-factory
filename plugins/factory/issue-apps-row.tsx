// The apps whose issues count as those of somebody with write access: their names, and a sheet with one on each line.

import { Button, Field, Stack, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, SheetFrame, useAction, useMessages, useSheet, ValueRow } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { MayConfigure } from "./access.ts";
import { appsIn, areApps } from "./issue-apps.ts";
import { messages } from "./messages.ts";

const SHEET = "issue-apps";

export function IssueAppsRow({
	apps,
	may,
}: {
	readonly apps: readonly string[];
	readonly may: MayConfigure | undefined;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<>
			<ValueRow
				description={t("issueAppsLine")}
				label={t("issueApps")}
				value={apps.length === 0 ? t("issueAppsNone") : apps.join(", ")}
				{...(may === undefined ? {} : { onChoose: () => sheet.open(SHEET) })}
			/>
			{may !== undefined && sheet.isOpen(SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("issueApps")}>
					<Names apps={apps} may={may} onSaved={sheet.close} />
				</SheetFrame>
			) : null}
		</>
	);
}

function Names({
	apps,
	may,
	onSaved,
}: {
	readonly apps: readonly string[];
	readonly may: MayConfigure;
	readonly onSaved: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(may);
	const [text, setText] = useState(apps.join("\n"));
	const names = appsIn(text);
	const fits = areApps(names);
	const save = async () => {
		const saved = await action.run((ctx) => may.setIssueApps({ apps: [...names] }, ctx));
		if (saved.kind === "done") onSaved();
	};
	return (
		<Stack align="stretch" gap="medium">
			<Field.Root invalid={!fits}>
				<Field.Label>{t("issueAppsField")}</Field.Label>
				<TextArea onValueChange={setText} rows={4} value={text} />
				<Field.Description role="status">{t(fits ? "issueAppsWarning" : "issueAppsInvalid")}</Field.Description>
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
