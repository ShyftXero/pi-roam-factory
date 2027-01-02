// The files that a played pull request changes, as REST lists them.

export type PlayedFile = {
	filename: string;
	status: string;
	previous_filename?: string;
	patch?: string;
	/** Left out: one line for each of the patch. */
	changes?: number;
};

export function withChanges(file: PlayedFile): PlayedFile {
	return { changes: file.patch?.split("\n").length ?? 0, ...file };
}

export const FILES: readonly PlayedFile[] = [
	{ filename: "logo.png", status: "added" },
	{
		filename: "src/cart.py",
		status: "modified",
		patch: "@@ -1,2 +1,3 @@ def total():\n a\n+b\n c\n@@ -9 +10,4 @@\n+d",
	},
];
