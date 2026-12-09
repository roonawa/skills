import { checked, content } from './files.js';
import { traceRepository, type IssueStatus, type TraceReport } from './qa-trace.js';
import type { QaRepository } from './qa-trace-parse.js';

/**
 * The numbers of aidev-qa-report (skills/qa/aidev-qa-report/references/report-format.md) for one day, for
 * `aidev qa trace DIR --summary YYYY-MM-DD`. Reads only. Runs after the day are left out of every number and only
 * named in `laterRuns`. Like the trace, the summary carries IDs, counts, results, run directories, environment
 * names and the version before its parenthesis, never the free text of result.md (the reasons of 実行不能 stay in
 * result.md). The risk rows of plan/strategy.md carry the band, the feature and the requirement IDs as written.
 */

type Result = 'OK' | 'NG' | '実行不能';
interface TcState { tc: string; result?: Result; run?: string; issues: number[]; priority?: string; execution?: '自動' | '手動' }
export interface RiskRow {
  band: string; feature: string; requirements: string; acs: string[]; linkedBy: 'ac-column' | 'requirement';
  remaining: { ng: string[]; blocked: string[]; notRun: string[]; uncovered: string[]; issues: { number: number; status: IssueStatus }[] };
}
export interface TraceSummary {
  date: string; laterRuns: string[];
  findings: { errors: number; warnings: number; byCode: Record<string, number>; errorList: { code: string; message: string; file?: string }[] };
  totals: { acs: number; cases: number; runs: number };
  acCoverage: { withCases: number; withoutCases: string[]; withResults: number; withoutResults: string[]; allOk: string[] };
  latest: { ok: number; ng: number; blocked: number; notRun: number; tcs: number };
  automation: { auto: number; autoRun: number; manual: number; manualOk: number; noExecution: number };
  manualRemaining: { tc: string; result: Result | '未実行' }[];
  byPriority: Record<string, { ok: number; ng: number; blocked: number; notRun: number }>;
  caseNotRunGap: number;
  day: {
    runs: { dir: string; environment: string; version: string; ok: number; ng: number; blocked: number; fixChecks: { issue: number; verdict: string }[] }[];
    total: { ok: number; ng: number; blocked: number };
    ngRows: { run: string; tc: string; issues: { number: number; status: IssueStatus | '不明' }[]; current: { result: Result; run: string } }[];
    blockedRows: { run: string; tc: string }[];
  };
  issues: { byStatus: Record<string, number>; unconfirmed: { number: number; status: IssueStatus }[] };
  byFeature: { feature: string; ng: number; issues: number[]; unconfirmed: { number: number; status: IssueStatus }[] }[];
  risks: { source: boolean; remaining: RiskRow[]; clear: string[]; unlinked: { band: string; feature: string; requirements: string }[] };
}

const bandOrder = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const bandRank = (band: string) => { const index = bandOrder.indexOf(band.trim().toUpperCase()); return index < 0 ? bandOrder.length : index; };
/** `2026-12-07` or `20261207` as `20261207`; anything else is an error. */
export function summaryDate(value: string): string {
  const match = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(value);
  const date = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : undefined;
  if (!match || !date || date.getUTCMonth() !== +match[2] - 1 || date.getUTCDate() !== +match[3]) {
    throw new Error('--summary には対象の日付を YYYY-MM-DD の形で指定してください。');
  }
  return match[1] + match[2] + match[3];
}
const versionHead = (version?: string) => {
  if (version === undefined) return '記載なし';
  let end = version.length;
  for (const mark of ['（', '(']) { const at = version.indexOf(mark); if (at >= 0 && at < end) end = at; }
  return version.slice(0, end).trim() || '記載なし';
};
/** The feature name of a TC-ID: between `TC-` and the last `-<digits>`. */
export function featureOf(tc: string): string {
  const body = tc.startsWith('TC-') ? tc.slice(3) : tc;
  const cut = body.lastIndexOf('-');
  return cut > 0 && /^\d+$/.test(body.slice(cut + 1)) ? body.slice(0, cut) : body;
}

const cellsOf = (text: string) => text.split(/(?<!\\)\|/).slice(1, -1).map(cell => cell.trim().replace(/\\\|/g, '|'));
const acIdsIn = (text: string) => [...new Set(text.match(/AC-\d{1,6}(?!\d)/g) ?? [])];

/**
 * The first table of plan/strategy.md whose header has the columns 帯 and 機能, read outside fences. The column
 * `AC-ID` holds AC-IDs; the requirement column is `関連する要件 ID`, `要件 ID` or `要件`. Missing file → undefined.
 */
export function readRiskTable(root: string): { band: string; feature: string; requirements: string; acs: string[] }[] | undefined {
  const text = content(checked(root, 'plan/strategy.md'));
  if (text === undefined) return undefined;
  const lines = text.split('\n').map(line => line.endsWith('\r') ? line.slice(0, -1) : line);
  let fence: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const open = /^\s*(`{3,}|~{3,})/.exec(lines[i]);
    if (fence === undefined && open) { fence = open[1]; continue; }
    if (fence !== undefined) { if (open && lines[i].trim() === open[1] && open[1][0] === fence[0] && open[1].length >= fence.length) fence = undefined; continue; }
    if (!lines[i].trimStart().startsWith('|')) continue;
    const header = cellsOf(lines[i]);
    const band = header.indexOf('帯');
    const feature = header.indexOf('機能');
    if (band < 0 || feature < 0) continue;
    const ac = header.findIndex(cell => cell === 'AC-ID' || cell === 'AC');
    const requirement = header.findIndex(cell => cell === '関連する要件 ID' || cell === '要件 ID' || cell === '要件');
    const rows: { band: string; feature: string; requirements: string; acs: string[] }[] = [];
    for (let j = i + 2; j < lines.length && lines[j].trimStart().startsWith('|'); j++) {
      const cells = cellsOf(lines[j]);
      if (!cells[band] && !cells[feature]) continue;
      rows.push({band: cells[band] ?? '', feature: cells[feature] ?? '', requirements: requirement >= 0 ? cells[requirement] ?? '' : '',
        acs: ac >= 0 ? acIdsIn(cells[ac] ?? '') : []});
    }
    return rows;
  }
  return [];
}

export function summarizeRepository(repo: QaRepository, date: string, risks?: { band: string; feature: string; requirements: string; acs: string[] }[]): TraceSummary {
  const laterRuns = repo.runs.filter(run => run.date > date).map(run => run.dir);
  const report: TraceReport = traceRepository({...repo, runs: repo.runs.filter(run => run.date <= date)});

  const byCode: Record<string, number> = {};
  for (const finding of report.findings) byCode[finding.level + ':' + finding.code] = (byCode[finding.level + ':' + finding.code] ?? 0) + 1;
  const errorList = report.findings.filter(finding => finding.level === 'error')
    .map(finding => ({code: finding.code, message: finding.message, ...(finding.file ? {file: finding.file} : {})}));

  // Every TC linked to an AC, once: its latest result or not run.
  const tcs = new Map<string, TcState>();
  for (const item of report.coverage) {
    for (const entry of item.latest) tcs.set(entry.tc, {tc: entry.tc, result: entry.result as Result, run: entry.run, issues: entry.issues,
      priority: entry.priority, execution: entry.execution});
    for (const entry of item.notRun) if (!tcs.has(entry.tc)) tcs.set(entry.tc, {tc: entry.tc, issues: [], priority: entry.priority, execution: entry.execution});
  }
  const states = [...tcs.values()];
  const count = (result?: Result) => states.filter(state => state.result === result).length;
  const auto = states.filter(state => state.execution === '自動');
  const manual = states.filter(state => state.execution === '手動');
  const byPriority: TraceSummary['byPriority'] = {};
  for (const state of states) {
    const key = state.priority ?? '記載なし';
    const bucket = byPriority[key] ??= {ok: 0, ng: 0, blocked: 0, notRun: 0};
    if (state.result === 'OK') bucket.ok++; else if (state.result === 'NG') bucket.ng++; else if (state.result === '実行不能') bucket.blocked++; else bucket.notRun++;
  }

  const status = new Map(report.issues.map(issue => [issue.number, issue.status]));
  const current = new Map<string, { result: Result; run: string }>();
  for (const run of report.runDetails) for (const row of run.rows) current.set(row.tc, {result: row.result, run: run.dir});
  const dayRuns = report.runDetails.filter(run => run.date === date);
  const day: TraceSummary['day'] = {
    runs: dayRuns.map(run => ({dir: run.dir, environment: run.environment ?? '記載なし', version: versionHead(run.version), ok: run.ok, ng: run.ng,
      blocked: run.blocked, fixChecks: run.fixChecks})),
    total: {ok: dayRuns.reduce((sum, run) => sum + run.ok, 0), ng: dayRuns.reduce((sum, run) => sum + run.ng, 0),
      blocked: dayRuns.reduce((sum, run) => sum + run.blocked, 0)},
    ngRows: dayRuns.flatMap(run => run.rows.filter(row => row.result === 'NG').map(row => ({run: run.dir, tc: row.tc,
      issues: row.issues.map(number => ({number, status: status.get(number) ?? '不明' as const})), current: current.get(row.tc)!}))),
    blockedRows: dayRuns.flatMap(run => run.rows.filter(row => row.result === '実行不能').map(row => ({run: run.dir, tc: row.tc}))),
  };

  const byStatus: Record<string, number> = {};
  for (const issue of report.issues) byStatus[issue.status] = (byStatus[issue.status] ?? 0) + 1;
  const unconfirmed = report.issues.filter(issue => issue.status !== '確認済み').map(issue => ({number: issue.number, status: issue.status}));

  const features = new Map<string, { ng: Set<string>; issues: Set<number> }>();
  const feature = (tc: string) => { const key = featureOf(tc); if (!features.has(key)) features.set(key, {ng: new Set(), issues: new Set()}); return features.get(key)!; };
  for (const state of states) if (state.result === 'NG') feature(state.tc).ng.add(state.tc);
  for (const issue of report.issues) for (const tc of issue.tcs) feature(tc).issues.add(issue.number);
  const byFeature = [...features].map(([name, value]) => {
    const issues = [...value.issues].sort((a, b) => a - b);
    return {feature: name, ng: value.ng.size, issues,
      unconfirmed: issues.filter(number => status.get(number) !== '確認済み').map(number => ({number, status: status.get(number)!}))};
  }).sort((a, b) => b.ng - a.ng || (a.feature < b.feature ? -1 : a.feature > b.feature ? 1 : 0));

  const coverageOf = new Map(report.coverage.map(item => [item.ac, item]));
  const sources = repo.acceptance.map(item => ({id: item.id, source: item.source?.trim()}));
  const riskRows: RiskRow[] = [];
  const unlinked: TraceSummary['risks']['unlinked'] = [];
  const clear = new Set<string>();
  for (const row of risks ?? []) {
    let acs = row.acs.filter(ac => coverageOf.has(ac));
    let linkedBy: RiskRow['linkedBy'] = 'ac-column';
    if (!row.acs.length) {
      const ids = row.requirements.split(/[、,]/).map(id => id.trim()).filter(Boolean);
      acs = sources.filter(item => item.source !== undefined && ids.includes(item.source)).map(item => item.id);
      linkedBy = 'requirement';
    }
    if (!acs.length) { unlinked.push({band: row.band, feature: row.feature, requirements: row.requirements}); continue; }
    const remaining: RiskRow['remaining'] = {ng: [], blocked: [], notRun: [], uncovered: [], issues: []};
    const seenTc = new Set<string>();
    const seenIssue = new Set<number>();
    for (const ac of acs) {
      const item = coverageOf.get(ac)!;
      if (!item.cases.length) remaining.uncovered.push(ac);
      for (const entry of item.latest) {
        if (seenTc.has(entry.tc)) continue;
        seenTc.add(entry.tc);
        if (entry.result === 'NG') remaining.ng.push(entry.tc);
        if (entry.result === '実行不能') remaining.blocked.push(entry.tc);
        for (const number of entry.issues) {
          const state = status.get(number);
          if (state && state !== '確認済み' && !seenIssue.has(number)) { seenIssue.add(number); remaining.issues.push({number, status: state}); }
        }
      }
      for (const entry of item.notRun) if (!seenTc.has(entry.tc)) { seenTc.add(entry.tc); remaining.notRun.push(entry.tc); }
    }
    const left = remaining.ng.length + remaining.blocked.length + remaining.notRun.length + remaining.uncovered.length + remaining.issues.length;
    if (left) riskRows.push({band: row.band, feature: row.feature, requirements: row.requirements, acs, linkedBy, remaining});
    else for (const ac of acs) clear.add(ac);
  }
  riskRows.sort((a, b) => bandRank(a.band) - bandRank(b.band));

  const notRun = count(undefined);
  return {
    date, laterRuns,
    findings: {errors: errorList.length, warnings: report.findings.length - errorList.length, byCode, errorList},
    totals: {acs: report.acs, cases: report.cases, runs: report.runs},
    acCoverage: {
      withCases: report.coverage.filter(item => item.cases.length).length,
      withoutCases: report.coverage.filter(item => !item.cases.length).map(item => item.ac),
      withResults: report.coverage.filter(item => item.latest.length).length,
      withoutResults: report.coverage.filter(item => !item.latest.length).map(item => item.ac),
      allOk: report.coverage.filter(item => item.cases.length && !item.notRun.length && item.latest.every(entry => entry.result === 'OK')).map(item => item.ac),
    },
    latest: {ok: count('OK'), ng: count('NG'), blocked: count('実行不能'), notRun, tcs: states.length},
    automation: {auto: auto.length, autoRun: auto.filter(state => state.result === 'OK' || state.result === 'NG').length,
      manual: manual.length, manualOk: manual.filter(state => state.result === 'OK').length, noExecution: states.filter(state => !state.execution).length},
    manualRemaining: manual.filter(state => state.result !== 'OK').map(state => ({tc: state.tc, result: state.result ?? '未実行'})),
    byPriority,
    caseNotRunGap: (byCode['warning:case-not-run'] ?? 0) - notRun,
    day,
    issues: {byStatus, unconfirmed},
    byFeature: byFeature.filter(item => item.ng || item.issues.length),
    risks: {source: risks !== undefined, remaining: riskRows, clear: [...clear].filter(ac => !riskRows.some(row => row.acs.includes(ac))).sort(), unlinked},
  };
}
