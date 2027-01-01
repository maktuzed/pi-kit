#!/usr/bin/env node
// Устанавливает всё из pi-kit в Pi Roam на этой машине:
// 1) плагины из корня репозитория (chord.plugins в package.json) — одной папкой-источником в работающий Pi Roam;
// 2) skills/* — в каталог домашних скиллов Pi Roam (по умолчанию ~/.config/pi/skills), симлинками.

import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	realpathSync,
	rmSync,
	symlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKILLS_SOURCE = join(ROOT, "skills");

const HELP = `Устанавливает всё из pi-kit в Pi Roam на этой машине:
  • плагины из корня репозитория (chord.plugins) — одной папкой-источником в работающий Pi Roam (pi-roam plugin install);
  • skills/* — в каталог домашних скиллов (по умолчанию ~/.config/pi/skills) симлинками.

Использование: npm run install:pi [-- флаги]
  --dry-run         показать план и ничего не менять
  --copy            копировать скиллы вместо симлинков
  --force           заменить существующие скиллы с теми же именами
  --skills-only     установить только скиллы, не трогать плагины и Pi Roam
  --plugin-only     установить только плагины, не трогать скиллы
  --skills-dir DIR  каталог скиллов вместо ~/.config/pi/skills
  -h, --help        эта справка`;

function parseArgs(argv) {
	const opts = {
		dryRun: false,
		copy: false,
		force: false,
		plugin: true,
		skills: true,
		skillsDir: join(homedir(), ".config", "pi", "skills"),
		help: false,
	};
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--dry-run") opts.dryRun = true;
		else if (arg === "--copy") opts.copy = true;
		else if (arg === "--force") opts.force = true;
		else if (arg === "--skills-only") opts.plugin = false;
		else if (arg === "--plugin-only") opts.skills = false;
		else if (arg === "--skills-dir" || arg.startsWith("--skills-dir=")) {
			const value = arg === "--skills-dir" ? argv[++i] : arg.slice("--skills-dir=".length);
			if (!value) throw new Error("--skills-dir требует путь к каталогу");
			opts.skillsDir = resolve(value);
		} else if (arg === "-h" || arg === "--help") opts.help = true;
		else throw new Error(`неизвестный аргумент: ${arg}`);
	}
	if (!opts.plugin && !opts.skills) {
		throw new Error("--skills-only и --plugin-only нельзя указывать вместе");
	}
	return opts;
}

function fail(message) {
	console.error(`Ошибка: ${message}`);
}

function run(command, args) {
	const result = spawnSync(command, args, { cwd: ROOT, encoding: "utf8" });
	if (result.error) {
		return { ok: false, error: result.error, status: null, stdout: "", stderr: "" };
	}
	return {
		ok: result.status === 0,
		error: undefined,
		status: result.status,
		stdout: result.stdout ?? "",
		stderr: result.stderr ?? "",
	};
}

function printOutput(result) {
	if (result.stdout) process.stdout.write(result.stdout);
	if (result.stderr) process.stderr.write(result.stderr);
}

function failRun(what, result) {
	if (result.error?.code === "ENOENT") {
		fail(`${what}: команда не найдена (pi-roam нет в PATH?)`);
		return;
	}
	fail(`${what}: код ${result.status ?? "?"}`);
	printOutput(result);
}

function readJsonPiRoam(args, what) {
	const result = run("pi-roam", args);
	if (!result.ok) {
		if (result.error?.code === "ENOENT") {
			fail(`${what}: pi-roam не найден в PATH`);
		} else {
			fail(`${what}: не удалось выполнить pi-roam ${args.join(" ")}`);
			printOutput(result);
		}
		return { ok: false };
	}
	try {
		return { ok: true, value: JSON.parse(result.stdout) };
	} catch {
		fail(`${what}: pi-roam ${args.join(" ")} вернул не JSON`);
		printOutput(result);
		return { ok: false };
	}
}

function pluginNamesFromRepo() {
	let pkg;
	try {
		pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
	} catch (error) {
		fail(`не удалось прочитать package.json: ${error.message}`);
		return undefined;
	}
	const folders = pkg?.chord?.plugins;
	if (!Array.isArray(folders) || folders.length === 0) {
		fail("в package.json нет списка плагинов chord.plugins");
		return undefined;
	}
	const names = [];
	for (const folder of folders) {
		if (typeof folder !== "string" || folder === "") {
			fail(`некорректная запись в chord.plugins: ${JSON.stringify(folder)}`);
			return undefined;
		}
		const manifestFile = join(folder, "plugin.json");
		let manifest;
		try {
			manifest = JSON.parse(readFileSync(join(ROOT, manifestFile), "utf8"));
		} catch (error) {
			fail(`не удалось прочитать ${manifestFile}: ${error.message}`);
			return undefined;
		}
		if (typeof manifest?.name !== "string" || manifest.name === "") {
			fail(`в ${manifestFile} нет имени плагина`);
			return undefined;
		}
		if (!names.includes(manifest.name)) names.push(manifest.name);
	}
	return names;
}

function installPlugin(opts) {
	const pluginNames = pluginNamesFromRepo();
	if (pluginNames === undefined) return false;
	const listed = pluginNames.join(", ");
	const realRoot = realpathSync(ROOT);
	const key = `dir:${realRoot}`;
	const sourcesRead = readJsonPiRoam(["plugin", "sources", "--json"], "Источники плагинов");
	if (!sourcesRead.ok) {
		console.error(
			"  Нужен запущенный Pi Roam и команда pi-roam в PATH (запустите Pi или используйте --skills-only).",
		);
		return false;
	}
	const sources = sourcesRead.value?.sources;
	if (!Array.isArray(sources)) {
		fail("pi-roam plugin sources --json вернул неожиданный ответ");
		return false;
	}
	const existing = sources.find((source) => source.source === key);
	const currentFailed =
		existing?.state?.kind === "failed" && String(existing.state?.why ?? "").includes("is current already");
	const useApply =
		existing !== undefined &&
		(existing.state?.kind === "ready" || existing.state?.kind === "deps_changed" || currentFailed);

	if (opts.dryRun) {
		if (existing) {
			const action = useApply ? "pi-roam apply" : "pi-roam plugin retry";
			console.log(
				`[dry-run] Плагины уже добавлены (${existing.label ?? key}): будет ${action}, затем проверка ${listed}.`,
			);
		} else {
			console.log(`[dry-run] Будет выполнен pi-roam plugin install ${realRoot} --yes, затем проверка ${listed}.`);
		}
		return true;
	}

	let result;
	if (!existing) {
		console.log(`Добавляю источник плагинов: ${realRoot}`);
		result = run("pi-roam", ["plugin", "install", realRoot, "--yes"]);
	} else if (useApply) {
		console.log(`Источник плагинов уже добавлен (${existing.label ?? key}); применяю изменения: pi-roam apply`);
		result = run("pi-roam", ["apply"]);
	} else {
		console.log(
			`Источник плагинов уже добавлен, состояние ${existing.state?.kind ?? "неизвестно"}; повторяю: pi-roam plugin retry`,
		);
		result = run("pi-roam", ["plugin", "retry", realRoot]);
	}
	printOutput(result);
	if (!result.ok) {
		failRun(existing ? "Обновление источника плагинов" : "Установка источника плагинов", result);
		return false;
	}

	const list = readJsonPiRoam(["plugin", "list", "--json"], "Список плагинов");
	if (!list.ok) return false;
	const rows = list.value?.plugins;
	if (!Array.isArray(rows)) {
		fail("pi-roam plugin list --json вернул неожиданный ответ");
		return false;
	}
	for (const name of pluginNames) {
		const row = rows.find((plugin) => plugin.name === name);
		if (!row) {
			fail(`плагин ${name} не появился в pi-roam plugin list`);
			return false;
		}
		if (row.state !== "loaded") {
			fail(`плагин ${name} установлен, но не загружен: состояние ${row.state}`);
			return false;
		}
	}
	console.log(`Загружены плагины: ${listed}.`);
	return true;
}

function listSkills() {
	if (!existsSync(SKILLS_SOURCE)) return [];
	return readdirSync(SKILLS_SOURCE, { withFileTypes: true })
		.filter(
			(entry) =>
				entry.isDirectory() &&
				!entry.name.startsWith(".") &&
				existsSync(join(SKILLS_SOURCE, entry.name, "SKILL.md")),
		)
		.map((entry) => entry.name)
		.sort();
}

function pathKind(path) {
	try {
		const stat = lstatSync(path);
		if (stat.isSymbolicLink()) return "symlink";
		if (stat.isDirectory()) return "dir";
		return "file";
	} catch {
		return "missing";
	}
}

function isOurLink(dest, src) {
	try {
		if (!lstatSync(dest).isSymbolicLink()) return false;
		const target = resolve(dirname(dest), readlinkSync(dest));
		return existsSync(src) && existsSync(target) && realpathSync(target) === realpathSync(src);
	} catch {
		return false;
	}
}

function ignored(name, isDirectory) {
	return isDirectory ? name === "__pycache__" : name.endsWith(".pyc");
}

function entries(dir) {
	return readdirSync(dir, { withFileTypes: true })
		.filter((entry) => !ignored(entry.name, entry.isDirectory()))
		.map((entry) => ({ name: entry.name, directory: entry.isDirectory() }))
		.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function dirsEqual(a, b) {
	let entriesA;
	let entriesB;
	try {
		entriesA = entries(a);
		entriesB = entries(b);
	} catch {
		return false;
	}
	if (entriesA.length !== entriesB.length) return false;
	for (let i = 0; i < entriesA.length; i++) {
		const left = entriesA[i];
		const right = entriesB[i];
		if (left.name !== right.name || left.directory !== right.directory) return false;
		const pathA = join(a, left.name);
		const pathB = join(b, right.name);
		if (left.directory) {
			if (!dirsEqual(pathA, pathB)) return false;
			continue;
		}
		const statA = lstatSync(pathA);
		const statB = lstatSync(pathB);
		if (!statA.isFile() || !statB.isFile()) return false;
		if (statA.size !== statB.size) return false;
		if (!readFileSync(pathA).equals(readFileSync(pathB))) return false;
	}
	return true;
}

function installSkills(opts) {
	const skills = listSkills();
	if (skills.length === 0) {
		fail(`в ${SKILLS_SOURCE} нет скиллов (папок с SKILL.md)`);
		return false;
	}
	console.log(`Скиллы → ${opts.skillsDir} (${opts.copy ? "копии" : "симлинки"})`);
	let ok = true;
	for (const name of skills) {
		const src = join(SKILLS_SOURCE, name);
		const dest = join(opts.skillsDir, name);
		const kind = pathKind(dest);
		const ownLink = kind === "symlink" && isOurLink(dest, src);
		const same = opts.copy ? kind === "dir" && dirsEqual(src, dest) : ownLink;

		if (kind !== "missing" && same) {
			console.log(`  • ${name}: уже установлен`);
			continue;
		}

		if (kind !== "missing") {
			const replace = opts.force || (opts.copy && ownLink);
			if (!replace) {
				fail(
					`${name}: ${dest} уже существует (${kind}) и не совпадает с нашим скиллом; используйте --force, чтобы заменить`,
				);
				ok = false;
				continue;
			}
		}

		const verb = kind === "missing" ? "установить" : "заменить";
		const how = opts.copy ? "копией" : "симлинком";
		if (opts.dryRun) {
			console.log(`  [dry-run] ${name}: ${verb} ${how} → ${dest}`);
			continue;
		}
		mkdirSync(opts.skillsDir, { recursive: true });
		if (kind !== "missing") rmSync(dest, { recursive: true, force: true });
		if (opts.copy) {
			cpSync(src, dest, {
				recursive: true,
				filter: (path) => {
					const base = basename(path);
					return base !== "__pycache__" && !base.endsWith(".pyc");
				},
			});
			console.log(`  ✓ ${name}: ${kind === "missing" ? "скопирован" : "обновлён"} в ${dest}`);
		} else {
			symlinkSync(src, dest, "dir");
			console.log(`  ✓ ${name}: ${kind === "missing" ? "симлинк" : "обновлён"} ${dest} -> ${src}`);
		}
	}
	return ok;
}

function main() {
	let opts;
	try {
		opts = parseArgs(process.argv.slice(2));
	} catch (error) {
		fail(error.message);
		console.error(`\n${HELP}`);
		process.exitCode = 2;
		return;
	}
	if (opts.help) {
		console.log(HELP);
		return;
	}
	console.log("pi-kit → Pi Roam");
	let ok = true;
	if (opts.plugin && !installPlugin(opts)) ok = false;
	if (opts.skills && !installSkills(opts)) ok = false;
	if (!ok) {
		console.error("Установка завершилась с ошибками.");
		process.exitCode = 1;
		return;
	}
	console.log(opts.dryRun ? "Dry-run: ничего не изменено." : "Готово.");
}

main();
