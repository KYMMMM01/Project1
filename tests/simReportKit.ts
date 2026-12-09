/** Shared by the balance report: batches of bot runs and their summary statistics. */
import { SKILLS_ON } from '@/core/skillSwitch';
import { RELIC_IDS, UNIT_IDS, type BattleInit, type ClassId, type UnitId } from '@/game/api';
import { startPickOn } from '@/game/data/relics';
import { BASE_UNIT_IDS, unitClass } from '@/game/data/roster';
import type { BotPolicy } from '@/game/sim/bots';
import { playRun, type RunOptions, type RunResult } from '@/game/sim/runner';

/**
 * Whether the report plays with the cats' skills: `SIM_SP=1` with them, `SIM_SP=0` without, the same seeds either way so two reports can be
 * set side by side. WITHOUT the variable it plays the game the players have, which is the app's own switch (`SKILLS_ON`, off until all twelve
 * skills are in), so the tables stay comparable with the documented numbers. Anything else is a mistake and stops the report. Every report
 * builds its runs through `loadoutInit` (so does `simEndlessKit`), and every table's title says which it is (`printTable`).
 */
export function spFromEnv(env: Record<string, string | undefined> = process.env): { sp: boolean } {
  const v = env.SIM_SP;
  if (v === undefined || v === '') return { sp: SKILLS_ON };
  if (v === '0') return { sp: false };
  if (v === '1') return { sp: true };
  throw new Error(`SIM_SP must be 0 or 1, not "${v}"`);
}

/**
 * Whether the report plays with the pick before the first wave (`BattleInit.startPick`): `SIM_START_PICK=1` with it in the modes the app
 * gives it to (`startPickOn`), `0` or absent without it, so the tables stay comparable with the documented numbers. Anything else stops the
 * report. Tables printed with it say `[start pick]` in their title (`printTable`), the gold dungeon's too, though its runs have no start pick.
 */
export function startPickFromEnv(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.SIM_START_PICK;
  if (v === undefined || v === '' || v === '0') return false;
  if (v === '1') return true;
  throw new Error(`SIM_START_PICK must be 0 or 1, not "${v}"`);
}

export function loadoutInit(seed: number, chapter: number, stake: number, level: number, mode: BattleInit['mode'] = 'chapter'): BattleInit {
  const unitLevels = Object.fromEntries(BASE_UNIT_IDS.map((id) => [id, level]));
  const startPick = startPickFromEnv() && startPickOn(mode);
  return { seed, mode, chapter, stake, loadout: { unitLevels, training: {}, relicPool: [...RELIC_IDS] }, ...spFromEnv(), ...(startPick ? { startPick } : {}) };
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const v = values.slice().sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? (v[m] as number) : ((v[m - 1] as number) + (v[m] as number)) / 2;
}

export interface BatchSummary {
  runs: number;
  winRate: number;
  meanWave: number;
  firstLegendary: number;
  firstMythic: number;
  mythicRate: number;
  cautionRate: number;
  surplus: number;
  bossRatio: number;
  lengthWin: number;
  /** Mean molts and merges per run. */
  molts: number;
  merges: number;
  simMs: number;
  results: RunResult[];
}

export function batch(runs: number, policy: BotPolicy, make: (seed: number) => BattleInit, options: RunOptions = {}): BatchSummary {
  const results: RunResult[] = [];
  for (let i = 0; i < runs; i++) results.push(playRun(make(10_007 + i * 7919), policy, options));
  const wins = results.filter((r) => r.victory);
  const legendary = results.filter((r) => r.firstLegendary > 0).map((r) => r.firstLegendary);
  const mythic = results.filter((r) => r.firstMythic > 0).map((r) => r.firstMythic);
  const surplus: number[] = [];
  for (const r of results) for (const s of r.samples) if (s.need > 0 && s.wave % 4 !== 0) surplus.push(s.firepower / s.need);
  return {
    runs,
    winRate: wins.length / runs,
    meanWave: results.reduce((a, r) => a + r.wave, 0) / runs,
    firstLegendary: median(legendary),
    firstMythic: median(mythic),
    mythicRate: mythic.length / runs,
    cautionRate: results.filter((r) => r.caution).length / runs,
    surplus: median(surplus),
    bossRatio: median(results.flatMap((r) => r.bossRatios)),
    lengthWin: median(wins.map((r) => r.time / 60)),
    molts: results.reduce((a, r) => a + r.stats.molts, 0) / runs,
    merges: results.reduce((a, r) => a + r.stats.merges, 0) / runs,
    simMs: results.reduce((a, r) => a + r.simMs, 0) / runs,
    results,
  };
}

/** What a set of runs says about one unit type or one class (see `unitRows`). */
export interface UnitRow {
  label: string;
  /** Share of all damage dealt, in the runs given. */
  share: number;
  /** Mean cats of this type on the board per second of waves, times the run count: how often the type is played. */
  boardMin: number;
  kills: number;
  /** Of the board time with an enemy on the field, the share with an enemy in reach. */
  uptime: number;
  /** Damage hits per attack: how many enemies one attack hurts (a zone's ticks count as hits). */
  hitsPerAttack: number;
  /** Damage per common-equivalent minute: a common-equivalent costs one summon whatever its class, so this is damage per fish. */
  perCe: number;
}

/** Share of the enemies' field time under each control effect, and px dragged back per minute, from runs played with `tally: true`. */
export function controlRow(results: RunResult[]): { slowed: number; frozen: number; stunned: number; armorBroken: number; pulledPerMin: number } {
  let enemy = 0;
  let slowed = 0;
  let frozen = 0;
  let stunned = 0;
  let broken = 0;
  let pulled = 0;
  let minutes = 0;
  for (const r of results) {
    const c = r.control;
    enemy += c.enemySec;
    slowed += c.slowed;
    frozen += c.frozen;
    stunned += c.stunned;
    broken += c.armorBroken;
    pulled += c.pulled;
    minutes += r.time / 60;
  }
  const d = enemy || 1;
  return { slowed: slowed / d, frozen: frozen / d, stunned: stunned / d, armorBroken: broken / d, pulledPerMin: pulled / (minutes || 1) };
}

/** Per unit type and per class, from runs played with `tally: true`. */
export function unitRows(results: RunResult[]): { units: UnitRow[]; classes: UnitRow[] } {
  const damage: Partial<Record<UnitId, number>> = {};
  for (const r of results) for (const [id, v] of Object.entries(r.stats.damageByUnit)) damage[id as UnitId] = (damage[id as UnitId] ?? 0) + (v as number);
  const total = Object.values(damage).reduce((a, v) => a + (v as number), 0) || 1;
  const make = (label: string, ids: readonly UnitId[]): UnitRow => {
    let dmg = 0;
    let board = 0;
    let ce = 0;
    let field = 0;
    let reach = 0;
    let kills = 0;
    let attacks = 0;
    let hits = 0;
    for (const id of ids) {
      dmg += damage[id] ?? 0;
      for (const r of results) {
        const t = r.units[id];
        if (!t) continue;
        board += t.boardSec;
        ce += t.ceSec;
        field += t.fieldSec;
        reach += t.reachSec;
        kills += t.kills;
        attacks += t.attacks;
        hits += t.hits;
      }
    }
    return {
      label, share: dmg / total, boardMin: board / 60 / results.length, kills: kills / results.length,
      uptime: field > 0 ? reach / field : 0, hitsPerAttack: attacks > 0 ? hits / attacks : 0, perCe: ce > 0 ? dmg / (ce / 60) : 0,
    };
  };
  const classes = (['warrior', 'ranger', 'mage', 'trickster'] as ClassId[]).map((c) => make(c, UNIT_IDS.filter((id) => unitClass(id) === c)));
  return { units: UNIT_IDS.map((id) => make(id, [id])), classes };
}

export function pct(v: number): string {
  return `${(v * 100).toFixed(0)}%`;
}

/** Plain aligned table for the console. The title always ends with `[skills on]` or `[skills off]`, and `[start pick]` with `SIM_START_PICK=1`: what the runs were played with. */
export function printTable(title: string, head: string[], rows: (string | number)[][]): void {
  const cells = [head, ...rows.map((r) => r.map(String))];
  const widths = head.map((_, c) => Math.max(...cells.map((r) => (r[c] as string).length)));
  const line = (r: string[]): string => r.map((v, c) => v.padEnd(widths[c] as number)).join('  ');
  const out = [`\n== ${title} [skills ${spFromEnv().sp ? 'on' : 'off'}]${startPickFromEnv() ? ' [start pick]' : ''} ==`, line(head), ...rows.map((r) => line(r.map(String)))];
  process.stdout.write(`${out.join('\n')}\n`);
}

/** What holding one toy changed, over the same seeds: means of the per-run differences and their standard errors. */
export interface PairedDelta {
  /** Win rate, in points. */
  win: number;
  winSe: number;
  /** Wave in progress when the run ended (24 for a win), in waves. */
  wave: number;
  waveSe: number;
  /** Purr that came in over the run, and awakenings, per run. */
  purr: number;
  awakenings: number;
}

function meanAndSe(values: number[]): [number, number] {
  const n = values.length || 1;
  const mean = values.reduce((a, v) => a + v, 0) / n;
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / Math.max(1, n - 1);
  return [mean, Math.sqrt(variance / n)];
}

/** `held` and `base` must have been played from the same seeds (`batch` does that); runs are compared pair by pair. */
export function pairedDelta(base: BatchSummary, held: BatchSummary): PairedDelta {
  const n = Math.min(base.results.length, held.results.length);
  const win: number[] = [];
  const wave: number[] = [];
  const purr: number[] = [];
  const awakenings: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = base.results[i] as RunResult;
    const b = held.results[i] as RunResult;
    win.push((Number(b.victory) - Number(a.victory)) * 100);
    wave.push(b.wave - a.wave);
    purr.push(b.purrIn - a.purrIn);
    awakenings.push(b.stats.awakenings - a.stats.awakenings);
  }
  const [w, wSe] = meanAndSe(win);
  const [v, vSe] = meanAndSe(wave);
  return { win: w, winSe: wSe, wave: v, waveSe: vSe, purr: meanAndSe(purr)[0], awakenings: meanAndSe(awakenings)[0] };
}

export function signed(v: number, digits = 1): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;
}
