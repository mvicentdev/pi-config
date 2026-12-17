import { commandSegments, commandWords } from "../bash-guard/guard.ts";

const advice = (what: string, instead: string) => `Blocked before running: no part of this command ran. \`${what}\` can destroy work that other agents share through one repository. ${instead}`;

// Opciones globales de git que toman el valor en la palabra siguiente.
const GLOBAL_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix", "--config-env"]);

// -fd da {f, d}; --force da {force}. Lo que sigue a `--` son rutas, no opciones.
function flags(args: readonly string[]): Set<string> {
	const found = new Set<string>();
	for (const arg of args.slice(0, args.includes("--") ? args.indexOf("--") : undefined)) {
		if (arg.startsWith("--")) found.add(arg.slice(2).split("=")[0]);
		else if (arg.startsWith("-")) for (const letter of arg.slice(1)) found.add(letter);
	}
	return found;
}

function reasonFor(sub: string, args: readonly string[]): string | null {
	const f = flags(args);
	switch (sub) {
		case "stash":
			return ["list", "show"].includes(args[0]) ? null : advice("git stash", "Commit to a branch instead: `git switch -c wip/<topic> && git commit -am wip`. `git stash list` and `git stash show` stay allowed.");
		case "reset":
			return f.has("hard") ? advice("git reset --hard", "Undo a commit with `git revert <commit>`, or keep the work first with `git switch -c backup`.") : null;
		case "clean":
			return (f.has("f") || f.has("force")) && !f.has("n") && !f.has("dry-run")
				? advice("git clean -f", "List files with `git clean -n`, then delete only the ones you know with `rm <path>`.")
				: null;
		case "checkout":
			return args.includes("--") || args.includes(".")
				? advice("git checkout -- <path>", "Commit your changes to a branch first, or run `git diff <path>` to see what you would lose.")
				: null;
		case "restore":
			return (f.has("staged") || f.has("S")) && !f.has("worktree") && !f.has("W")
				? null
				: advice("git restore", "Unstage with `git restore --staged <path>`, or commit your changes to a branch first.");
		case "push":
			return (f.has("force") || f.has("f") || args.some((arg) => arg.startsWith("+")))
				? advice("git push --force", "Use `git push --force-with-lease`, which refuses to overwrite commits you have not seen.")
				: null;
		case "branch":
			return f.has("D") || ((f.has("d") || f.has("delete")) && (f.has("f") || f.has("force")))
				? advice("git branch -D", "Use `git branch -d <name>`, which refuses a branch with unmerged commits.")
				: null;
		case "worktree":
			return args[0] === "remove" && (f.has("f") || f.has("force"))
				? advice("git worktree remove --force", "Use `git worktree remove <path>` without --force, which refuses a worktree with changes.")
				: null;
		default:
			return null;
	}
}

// Devuelve el aviso de la primera orden git destructiva de un comando, compuesto o no, o null.
export function gitReason(command: string): string | null {
	for (const segment of commandSegments(command)) {
		for (const simple of segment.split("|")) {
			const words = commandWords(simple);
			if (words[0]?.replace(/^.*\//, "") !== "git") continue;
			let i = 1;
			while (i < words.length && words[i].startsWith("-")) i += GLOBAL_WITH_VALUE.has(words[i]) ? 2 : 1;
			const reason = words[i] && reasonFor(words[i], words.slice(i + 1));
			if (reason) return reason;
		}
	}
	return null;
}
