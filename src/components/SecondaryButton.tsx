import type { ReactNode } from "react";

export const SecondaryButton = (props: {
	children: ReactNode;
	onPress: () => void;
	disabled?: boolean;
	className?: string;
	type?: "button" | "submit" | "reset";
}) => {
	const base =
		"inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-zinc-100 " +
		"shadow-sm transition-colors hover:border-white/25 hover:bg-white/10 " +
		"focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 " +
		"disabled:pointer-events-none disabled:opacity-40";

	return (
		<button
			type={props.type ?? "button"}
			disabled={props.disabled}
			onClick={() => props.onPress()}
			className={props.className ? `${base} ${props.className}` : base}
		>
			{props.children}
		</button>
	);
};
