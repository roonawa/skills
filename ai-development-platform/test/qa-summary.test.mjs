import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readQaRepository } from '../dist/qa-trace-parse.js';
import { featureOf, readRiskTable, summarizeRepository, summaryDate } from '../dist/qa-summary.js';

const fixture = fileURLToPath(new URL('./fixtures/qa-repo', import.meta.url));
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

function sandbox(t, files, from) {
  const root = mkdtempSync(join(tmpdir(), 'aidev-summary-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  if (from) cpSync(from, root, {recursive: true});
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), {recursive: true});
    writeFileSync(join(root, path), text);
  }
  return root;
}

const acceptance = (...items) => '# 受け入れ条件\n\n' + items.map(([id, source]) => '- ' + id + ': ' + id + ' の結果が出る（出どころ: ' + source + '）\n').join('');
const tcase = (id, acs, execution = '自動', priority = '中') => '### ' + id + ' ' + id + ' の名前\n- AC: ' + acs + '\n- 優先度: ' + priority + '\n- 実行: ' + execution + '\n手順\n1. 開く\n\n';
const result = (rows, reasons = '') => '# 実行結果\n\n- 環境: local\n- 版: abc1234（ビルドしたコミット）\n- 実行日時: 2026-12-07 10:00\n' +
  '\n| TC-ID | 結果 | 証跡 | Issue |\n|---|---|---|---|\n' + rows.map(([tc, res, issue = '']) => '| ' + tc + ' | ' + res + ' | | ' + issue + ' |\n').join('') +
  (reasons ? '\n## 実行不能の理由\n\n' + reasons : '');

test('summaryDate accepts YYYY-MM-DD and YYYYMMDD and rejects other forms', () => {
  assert.equal(summaryDate('2026-12-07'), '20261207');
  assert.equal(summaryDate('20261207'), '20261207');
  for (const bad of ['2026-13-01', '2026-02-30', '2026/12/07', '26-12-07', '', 'today']) assert.throws(() => summaryDate(bad), /YYYY-MM-DD/);
});

test('featureOf takes what lies between TC- and the last -<digits>', () => {
  assert.equal(featureOf('TC-order-list-003'), 'order-list');
  assert.equal(featureOf('TC-cli-012'), 'cli');
});

test('the summary of the fixture counts the day as report-format.md defines it', () => {
  const summary = summarizeRepository(readQaRepository(fixture), '20261119');
  assert.deepEqual(summary.totals, {acs: 4, cases: 4, runs: 2});
  assert.deepEqual(summary.latest, {ok: 2, ng: 1, blocked: 1, notRun: 0, tcs: 4});
  assert.deepEqual(summary.day.total, {ok: 2, ng: 4, blocked: 1});
  assert.deepEqual(summary.day.runs.map(run => [run.dir, run.version]), [
    ['runs/20261119-csv-detail', '02368d1'], ['runs/20261119-csv-fix', '6b6cab6']]);
  // Every NG row of the day, with the TC's result now: TC-csv-004 was NG and is OK in the later run.
  assert.deepEqual(summary.day.ngRows.map(row => [row.run, row.tc, row.current.result, row.current.run]), [
    ['runs/20261119-csv-detail', 'TC-csv-001', 'NG', 'runs/20261119-csv-fix'],
    ['runs/20261119-csv-detail', 'TC-csv-004', 'OK', 'runs/20261119-csv-fix'],
    ['runs/20261119-csv-detail', 'TC-csv-005', 'OK', 'runs/20261119-csv-fix'],
    ['runs/20261119-csv-fix', 'TC-csv-001', 'NG', 'runs/20261119-csv-fix']]);
  assert.equal(summary.day.ngRows.length, summary.day.total.ng);
  assert.deepEqual(summary.day.ngRows[1].issues, [{number: 1, status: '確認済み'}, {number: 2, status: '要確認'}]);
  assert.deepEqual(summary.day.blockedRows, [{run: 'runs/20261119-csv-detail', tc: 'TC-detail-001'}]);
  assert.deepEqual(summary.issues.byStatus, {確認済み: 1, 要確認: 1, 効いていない: 1});
  assert.deepEqual(summary.manualRemaining, [{tc: 'TC-detail-001', result: '実行不能'}]);
  assert.deepEqual(summary.byFeature.map(item => [item.feature, item.ng, item.issues]), [['csv', 1, [1, 2]]]);
  assert.equal(summary.risks.source, false);
  // The summary carries no free text of result.md: no reason of 実行不能, no evidence.
  assert.doesNotMatch(JSON.stringify(summary), /証跡|evidence\//);
});

test('runs after the day are left out of every number and only named', t => {
  const root = sandbox(t, {'runs/20261120-later/result.md': result([['TC-csv-001', 'OK', '#2']])}, fixture);
  const summary = summarizeRepository(readQaRepository(root), '20261119');
  assert.deepEqual(summary.laterRuns, ['runs/20261120-later']);
  assert.equal(summary.totals.runs, 2);
  assert.equal(summary.latest.ng, 1);
  assert.equal(summary.day.ngRows[0].current.run, 'runs/20261119-csv-fix');
  const next = summarizeRepository(readQaRepository(root), '20261120');
  assert.deepEqual(next.laterRuns, []);
  assert.equal(next.latest.ng, 0);
  assert.deepEqual(next.day.total, {ok: 1, ng: 0, blocked: 0});
});

test('risk rows link to ACs by the AC-ID column, else by an exact requirement source, and sort by band', t => {
  const strategy = '# テスト戦略\n\n```markdown\n| 機能 | 帯 | AC-ID |\n|---|---|---|\n| 囲みの中 | CRITICAL | AC-001 |\n```\n\n## 7. リスク分析\n' +
    '| 機能 | 影響度 | 起こりやすさ | スコア | 帯 | 対応方針 | 関連する要件 ID | AC-ID |\n|---|---|---|---|---|---|---|---|\n' +
    '| 出力 | 2 | 3 | 6 | MEDIUM | 自動 | BD-015 | AC-002 |\n' +
    '| 入力 | 4 | 3 | 12 | HIGH | 自動 | BD-015 | AC-001, AC-002 |\n' +
    '| 権限 | 5 | 3 | 15 | CRITICAL | 自動 | REQ-9 | |\n' +
    '| 終わった | 2 | 2 | 4 | LOW | 手動 | BD-015 | AC-003 |\n' +
    '| どこにも | 3 | 3 | 9 | MEDIUM | 自動 | 基本設計書 BD-015 | |\n';
  const root = sandbox(t, {
    'plan/acceptance.md': acceptance(['AC-001', '基本設計書 v1.4 BD-015、詳細設計書 DD-038'], ['AC-002', 'DD-039'], ['AC-003', 'DD-040'], ['AC-004', 'REQ-9']),
    'plan/strategy.md': strategy,
    'cases/cli.md': '# cli\n\n' + tcase('TC-cli-001', 'AC-001') + tcase('TC-cli-002', 'AC-002', '手動') + tcase('TC-cli-003', 'AC-003') + tcase('TC-cli-004', 'AC-004'),
    'runs/20261207-01-cli/result.md': result([['TC-cli-001', 'NG'], ['TC-cli-002', '実行不能'], ['TC-cli-003', 'OK']],
      '### TC-cli-002\n- 理由: 手動確認待ち\n'),
  });
  const risks = readRiskTable(root);
  assert.equal(risks.length, 5);
  assert.deepEqual(risks[1].acs, ['AC-001', 'AC-002']);
  const summary = summarizeRepository(readQaRepository(root), '20261207', risks);
  assert.deepEqual(summary.risks.remaining.map(row => [row.band, row.feature, row.linkedBy, row.acs]), [
    ['CRITICAL', '権限', 'requirement', ['AC-004']],
    ['HIGH', '入力', 'ac-column', ['AC-001', 'AC-002']],
    ['MEDIUM', '出力', 'ac-column', ['AC-002']]]);
  assert.deepEqual(summary.risks.remaining[0].remaining.notRun, ['TC-cli-004']);
  assert.deepEqual(summary.risks.remaining[1].remaining, {ng: ['TC-cli-001'], blocked: ['TC-cli-002'], notRun: [], uncovered: [], issues: []});
  assert.deepEqual(summary.risks.clear, ['AC-003']);
  // A requirement ID that is only part of a source does not link: the row is listed as unlinked.
  assert.deepEqual(summary.risks.unlinked, [{band: 'MEDIUM', feature: 'どこにも', requirements: '基本設計書 BD-015'}]);
  assert.deepEqual(summary.automation, {auto: 3, autoRun: 2, manual: 1, manualOk: 0, noExecution: 0});
  assert.deepEqual(summary.manualRemaining, [{tc: 'TC-cli-002', result: '実行不能'}]);
});

test('aidev qa trace DIR --summary prints the summary and exits 1 when the trace has errors', t => {
  const root = sandbox(t, {
    'plan/acceptance.md': acceptance(['AC-001', 'DD-1']),
    'cases/a.md': '# a\n\n' + tcase('TC-a-001', 'AC-001'),
    'runs/20261207-01-a/result.md': result([['TC-a-001', 'NG']]),
  });
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], {cwd: root, encoding: 'utf8'});
  const out = run('qa', 'trace', '.', '--summary', '2026-12-07');
  assert.equal(out.status, 1);
  const json = JSON.parse(out.stdout);
  assert.equal(json.ok, false);
  assert.deepEqual(json.findings.byCode, {'error:ng-without-issue': 1});
  assert.equal(json.day.total.ng, 1);
  const fixed = sandbox(t, {
    'plan/acceptance.md': acceptance(['AC-001', 'DD-1']),
    'cases/a.md': '# a\n\n' + tcase('TC-a-001', 'AC-001'),
    'runs/20261207-01-a/result.md': result([['TC-a-001', 'OK']]),
  });
  const good = spawnSync(process.execPath, [cli, 'qa', 'trace', '.', '--summary', '20261207'], {cwd: fixed, encoding: 'utf8'});
  assert.equal(good.status, 0);
  assert.equal(JSON.parse(good.stdout).ok, true);
  const bad = run('qa', 'trace', '.', '--summary', '12/07');
  assert.notEqual(bad.status, 0);
  assert.match(bad.stdout + bad.stderr, /YYYY-MM-DD/);
});
