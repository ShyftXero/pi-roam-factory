// What holds an issue back: the labels, with a sheet that has one on each line, and the switch for open sub-issues.

import { Button, Field, Stack, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, SheetFrame, useAction, useMessages, useSheet, ValueRow } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { OnSwitch } from "../shared/on-switch.tsx";
import type { MayConfigure } from "./access.ts";
import type { Settings } from "./contract.ts";
import { areLabels, labelsIn } from "./held-labels.ts";
import { messages } from "./messages.ts";

const SHEET = "held-labels";

type Props = {
	readonly settings: Pick<Settings, "heldLabels" | "epicsWait">;
	readonly may: MayConfigure | undefined;
};

export function HoldRows({ settings: { heldLabels, epicsWait }, may }: Props) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const epics = { line: t("epicsWaitLine"), name: t("epicsWait") };
	return (
		<>
			<ValueRow
				description={t("heldLabelsLine")}
				label={t("heldLabels")}
				value={heldLabels.length === 0 ? t("heldLabelsNone") : heldLabels.join(", ")}
				{...(may === undefined ? {} : { onChoose: () => sheet.open(SHEET) })}
			/>
			{may !== undefined && sheet.isOpen(SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("heldLabels")}>
					<Labels labels={heldLabels} may={may} onSaved={sheet.close} />
				</SheetFrame>
			) : null}
			{may === undefined ? (
				<ValueRow description={epics.line} label={epics.name} value={t(epicsWait ? "on" : "off")} />
			) : (
				<OnSwitch
					{...epics}
					may={may}
					on={epicsWait}
					turn={(on, ctx) => may.changeSettings({ epicsWait: on }, ctx)}
				/>
			)}
		</>
	);
}

function Labels({
	labels,
	may,
	onSaved,
}: {
	readonly labels: readonly string[];
	readonly may: MayConfigure;
	readonly onSaved: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(may);
	const [text, setText] = useState(labels.join("\n"));
	const named = labelsIn(text);
	const fits = areLabels(named);
	const save = async () => {
		const saved = await action.run((ctx) => may.changeSettings({ heldLabels: [...named] }, ctx));
		if (saved.kind === "done") onSaved();
	};
	return (
		<Stack align="stretch" gap="medium">
			<Field.Root invalid={!fits}>
				<Field.Label>{t("heldLabelsField")}</Field.Label>
				<TextArea onValueChange={setText} rows={4} value={text} />
				<Field.Description role="status">{t(fits ? "heldLabelsHint" : "heldLabelsInvalid")}</Field.Description>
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
