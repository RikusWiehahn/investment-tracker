export const TextInput = (props: {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	id?: string;
	name?: string;
	type?: "text" | "email" | "password" | "search" | "number" | "month";
	disabled?: boolean;
	autoComplete?: string;
	className?: string;
	"aria-invalid"?: boolean;
	"aria-describedby"?: string;
}) => {
	const base =
		"w-full rounded-lg border border-white/10 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 " +
		"shadow-inner transition-colors focus:border-emerald-500/50 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 " +
		"disabled:cursor-not-allowed disabled:opacity-50";

	return (
		<input
			id={props.id}
			name={props.name}
			type={props.type ?? "text"}
			value={props.value}
			disabled={props.disabled}
			autoComplete={props.autoComplete}
			placeholder={props.placeholder}
			aria-invalid={props["aria-invalid"]}
			aria-describedby={props["aria-describedby"]}
			onChange={(e) => props.onChange(e.target.value)}
			className={props.className ? `${base} ${props.className}` : base}
		/>
	);
};
