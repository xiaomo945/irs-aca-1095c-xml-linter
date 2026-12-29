'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const rules = require('./acaRules');

const SOLO_PASS_9_URL = 'https://www.creem.io/product/prod_34dKCEf27Tx4xWTisGufUx';
const TEAM_PASS_49_URL = 'https://www.creem.io/product/prod_1CENIyBiLdpYRZkObnGTce';
const CLAIM_URL = 'https://us-compliance-api.tryouraitools.com/claim';
const WEB_TOOL_URL = 'https://tryouraitools.com/tools/aca-1095c-xml-validator/?utm_source=vscode_mkt&utm_medium=ext&utm_campaign=irs_aca_1095c_2027';

const EXPENSE_NOTE = [
  'Quick benefits-ops request: using IRS ACA 1095-C AIR XML Linter locally to check Form 1095-C SSN prefixes, Line 14/15/16 cross-rules, and 2026 9.96% FPL affordability with zero SSN uploads.',
  `30-Day Solo Pass ($9 one-time, zero auto-renew): ${SOLO_PASS_9_URL}`,
  `90-Day Team Pass ($49 one-time, up to 5 devs, 15,000 shared calls across 5 gateways, zero auto-renew): ${TEAM_PASS_49_URL}`,
  `Claim Key & mcp.json: ${CLAIM_URL}`,
  'Creem (MoR) issues an instant PDF/VAT receipt at checkout. Technical preflight only; not tax or legal advice.'
].join('\n');

let lastFindings = [];
let diagnostics = null;
let treeProvider = null;

function isCandidate(filePath) {
  const base = path.basename(filePath).toLowerCase();
  return (base.endsWith('.xml') || base.endsWith('.csv')) && /1094|1095|aca/.test(base);
}

function collectFiles(rootDir, acc = []) {
  if (!fs.existsSync(rootDir)) return acc;
  for (const ent of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === '.aca-audit') continue;
    const full = path.join(rootDir, ent.name);
    if (ent.isDirectory()) collectFiles(full, acc);
    else if (isCandidate(full)) acc.push(full);
  }
  return acc;
}

class AcaTreeProvider {
  constructor() {
    this._onDidChange = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChange.event;
  }
  refresh() { this._onDidChange.fire(); }
  getTreeItem(el) { return el; }
  getChildren() {
    if (!lastFindings.length) {
      const scanItem = new vscode.TreeItem('Run "Lint AIR XML/CSV Locally (Zero Upload)"');
      scanItem.command = { command: 'irsAca1095c.scanWorkspace', title: 'Scan' };
      const webItem = new vscode.TreeItem('Open Interactive ACA 1095-C Web Validator');
      webItem.command = { command: 'irsAca1095c.openWebTool', title: 'Web Validator' };
      return [scanItem, webItem];
    }
    return lastFindings.slice(0, 100).map((f) => new vscode.TreeItem(`[${f.severity}] ${f.ruleId}: ${f.message}`));
  }
}

function activate(context) {
  diagnostics = vscode.languages.createDiagnosticCollection('irsAca1095c');
  treeProvider = new AcaTreeProvider();
  context.subscriptions.push(
    diagnostics,
    vscode.window.registerTreeDataProvider('irsAca1095cView', treeProvider),
    vscode.commands.registerCommand('irsAca1095c.scanWorkspace', () => {
      diagnostics.clear();
      const ws = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
      let files = ws ? collectFiles(ws.uri.fsPath) : [];
      const active = vscode.window.activeTextEditor;
      if (!files.length && active && /\.(xml|csv)$/i.test(active.document.uri.fsPath)) {
        files = [active.document.uri.fsPath];
      }
      lastFindings = [];
      for (const fp of files) {
        const res = rules.validateAcaText(fs.readFileSync(fp, 'utf8'), path.basename(fp));
        lastFindings.push(...res.findings);
        if (res.findings.length) {
          diagnostics.set(vscode.Uri.file(fp), res.findings.map((f) => {
            const sev = f.severity === 'HIGH' ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error;
            const d = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 1), `[${f.ruleId}] ${f.message}`, sev);
            d.source = 'ACA 1095-C AIR Linter';
            return d;
          }));
        }
      }
      treeProvider.refresh();
      vscode.window.showInformationMessage(`ACA 1095-C Linter: scanned ${files.length} file(s), ${lastFindings.length} masked finding(s). Technical preflight only.`);
    }),
    vscode.commands.registerCommand('irsAca1095c.exportSarif', () => {
      const ws = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
      if (!ws) {
        vscode.window.showWarningMessage('Open a workspace folder before exporting SARIF.');
        return;
      }
      const outDir = path.join(ws.uri.fsPath, '.aca-audit');
      fs.mkdirSync(outDir, { recursive: true });
      const outPath = path.join(outDir, 'report.sarif.json');
      const pkg = JSON.parse(fs.readFileSync(path.join(context.extensionPath, 'package.json'), 'utf8'));
      fs.writeFileSync(outPath, JSON.stringify(rules.toSarif(lastFindings, pkg.version), null, 2), 'utf8');
      vscode.window.showInformationMessage(`Wrote masked SARIF 2.1.0 report to ${outPath}.`);
    }),
    vscode.commands.registerCommand('irsAca1095c.openWebTool', () => vscode.env.openExternal(vscode.Uri.parse(WEB_TOOL_URL))),
    vscode.commands.registerCommand('irsAca1095c.openUpgrade', async () => {
      const pick = await vscode.window.showQuickPick([
        { label: '$9 One-Time 30d Solo Pass (zero auto-renew)', url: SOLO_PASS_9_URL },
        { label: '$49 One-Time 90d Team Pass (5 devs, 15,000 shared calls, zero auto-renew)', url: TEAM_PASS_49_URL },
        { label: 'Claim Key & Copy mcp.json', url: CLAIM_URL }
      ], { placeHolder: 'ACA & Hosted Compliance Passes (Creem PDF/VAT receipt)' });
      if (pick) vscode.env.openExternal(vscode.Uri.parse(pick.url));
    }),
    vscode.commands.registerCommand('irsAca1095c.copyExpenseNote', async () => {
      await vscode.env.clipboard.writeText(EXPENSE_NOTE);
      vscode.window.showInformationMessage('Copied 60s Manager Expense Note (instant PDF/VAT receipt via Creem).');
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
