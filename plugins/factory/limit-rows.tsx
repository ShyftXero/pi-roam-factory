// How many agents work at once, and how much work is begun before new work is.

import { ErrorLine, PickRow, RowHeading, RowList, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { MayConfigure } from "./access.ts";
import type { Limits } from "./limits.ts";
import { messages } from "./messages.ts";

/** The numbers offered; one set elsewhere, as by a chat, stands among them. */
const OFFERED = {
	agents: [0, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20],
	work: [0, 1, 2, 3, 5, 8, 10, 15, 20, 30, 50, 100],
} as const;

const WORDS = {
	agents: ["limitAgents", "limitAgentsLine", "limitAgentsNone"],
	work: ["limitWork", "limitWorkLine", "limitWorkNone"],
} as const;

export function LimitRows({ limits, may }: { readonly limits: Limits; readonly may: MayConfigure | undefined }) {
	const { t } = useMessages(messages);
	const action = useAction(may);
	return (
		<section aria-label={t("limits")} data-factory-limits="">
			<RowHeading>{t("limits")}</RowHeading>
			<RowList>
				{(["agents", "work"] as const).map((of) => {
					const [label, line, none] = WORDS[of];
					const offered = [...new Set([...OFFERED[of], limits[of]])].sort((a, b) => a - b);
					return (
						<PickRow
							data={{ "data-factory-limit": of }}
							description={t(line)}
							key={of}
							label={t(label)}
							onPick={
								may && ((most) => void action.overlap((ctx) => may.setLimits({ [of]: Number(most) }, ctx)))
							}
							options={offered.map((most) => ({
								value: String(most),
								label: most === 0 ? t(none) : String(most),
							}))}
							value={String(limits[of])}
						/>
					);
				})}
			</RowList>
			<ErrorLine text={action.error} />
		</section>
	);
}
