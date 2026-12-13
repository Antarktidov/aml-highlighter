import * as vscode from 'vscode';

interface Span { start: number; end: number; }

function execAll(pattern: RegExp, text: string): Span[] {
  const spans: Span[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  return spans;
}

export function activate(context: vscode.ExtensionContext) {
  let enabled = true;
  let braceDecoration: vscode.TextEditorDecorationType;
  let bracketDecoration: vscode.TextEditorDecorationType;
  let headerEqDecoration: vscode.TextEditorDecorationType;

  function createDecorations() {
    const cfg = vscode.workspace.getConfiguration('amlHighlighter');

    braceDecoration = vscode.window.createTextEditorDecorationType({
      color: cfg.get<string>('braceColor', '#a855f7'),
      overviewRulerColor: 'purple',
      overviewRulerLane: vscode.OverviewRulerLane.Right
    });
    bracketDecoration = vscode.window.createTextEditorDecorationType({
      color: cfg.get<string>('bracketColor', '#ec4899'),
      overviewRulerColor: 'pink',
      overviewRulerLane: vscode.OverviewRulerLane.Right
    });
    headerEqDecoration = vscode.window.createTextEditorDecorationType({
      color: cfg.get<string>('headerEqColor', '#3b82f6')
    });
  }

  function disposeDecorations() {
    braceDecoration?.dispose();
    bracketDecoration?.dispose();
    headerEqDecoration?.dispose();
  }

  function findDecorations(doc: vscode.TextDocument) {
    const cfg = vscode.workspace.getConfiguration('amlHighlighter');
    const languages = cfg.get<string[]>('languages', []);
    if (!languages.includes(doc.languageId)) {
      return { purple: [], pink: [], blueEq: [] };
    }

    const text = doc.getText();
    const braces = execAll(/\{\{[^{}]*\}\}/g, text);
    const brackets = execAll(/\[\[[^\[\]]*\]\]/g, text);

    const blueEq: Span[] = [];
    for (let i = 0; i < doc.lineCount; i++) {
      const lineStart = doc.offsetAt(new vscode.Position(i, 0));
      const lineText = doc.lineAt(i).text;

      const leading = lineText.length - lineText.trimStart().length;
      const trimmed = lineText.trim();
      if (!trimmed.startsWith('=') || !trimmed.endsWith('=')) continue;

      const leftLen = /^=+/.exec(trimmed)![0].length;
      const rightLen = /=+$/.exec(trimmed)![0].length;
      const middle = trimmed.slice(leftLen, trimmed.length - rightLen);
      if (middle.trim().length === 0) continue; // строка из одних '=' — не заголовок

      blueEq.push({ start: lineStart + leading, end: lineStart + leading + leftLen });
      blueEq.push({
        start: lineStart + leading + trimmed.length - rightLen,
        end: lineStart + leading + trimmed.length
      });
    }

    const purple: Span[] = [];
    const pink: Span[] = [];
    const used = new Set<Span>();

    for (const brace of braces) {
      const inner = brackets
        .filter(b => b.start >= brace.start && b.end <= brace.end)
        .sort((a, b) => a.start - b.start);
      inner.forEach(b => { pink.push(b); used.add(b); });

      let cursor = brace.start;
      for (const b of inner) {
        if (b.start > cursor) purple.push({ start: cursor, end: b.start });
        cursor = b.end;
      }
      if (brace.end > cursor) purple.push({ start: cursor, end: brace.end });
    }
    for (const b of brackets) {
      if (!used.has(b)) pink.push(b);
    }

    const toRanges = (spans: Span[]) =>
      spans.map(s => new vscode.Range(doc.positionAt(s.start), doc.positionAt(s.end)));

    return { purple: toRanges(purple), pink: toRanges(pink), blueEq: toRanges(blueEq) };
  }

  function updateEditor(editor: vscode.TextEditor) {
    if (!braceDecoration || !bracketDecoration || !headerEqDecoration) return;
    const { purple, pink, blueEq } = enabled
      ? findDecorations(editor.document)
      : { purple: [], pink: [], blueEq: [] };

    editor.setDecorations(braceDecoration, purple);
    editor.setDecorations(bracketDecoration, pink);
    editor.setDecorations(headerEqDecoration, blueEq);
  }

  function updateAllEditors() {
    vscode.window.visibleTextEditors.forEach(updateEditor);
  }

  async function applyLanguageDefaults() {
    const cfg = vscode.workspace.getConfiguration('', { languageId: 'aml' });

    const defaults: Array<[string, unknown]> = [
      ['editor.bracketPairColorization.enabled', false],
      ['editor.language.colorizedBracketPairs', []],
      ['editor.matchBrackets', 'never']
    ];

    const toWrite: Array<[string, unknown]> = [];
    for (const [key, value] of defaults) {
      const inspect = cfg.inspect(key);
      if (inspect?.globalLanguageValue === undefined) {
        toWrite.push([key, value]);
      }
    }
    if (toWrite.length === 0) {
      return;
    }

    for (const [key, value] of toWrite) {
      await cfg.update(
        key, value,
        vscode.ConfigurationTarget.Global, true
      );
    }

    updateAllEditors();
  }

  const configListener = vscode.workspace.onDidChangeConfiguration(e => {
    if (e.affectsConfiguration('amlHighlighter')) {
      disposeDecorations();
      createDecorations();
      updateAllEditors();
    }
  });

  const changeListener = vscode.workspace.onDidChangeTextDocument(e => {
    const editor = vscode.window.activeTextEditor;
    if (editor && e.document === editor.document) {
      updateEditor(editor);
    }
  });

  const selectionListener = vscode.window.onDidChangeActiveTextEditor(editor => {
    if (editor) updateEditor(editor);
  });

  const toggleCommand = vscode.commands.registerCommand('amlHighlighter.toggle', () => {
    enabled = !enabled;
    updateAllEditors();
    vscode.window.showInformationMessage(
      enabled ? 'Подсветка включена' : 'Подсветка выключена'
    );
  });

  createDecorations();
  context.subscriptions.push(
    configListener, changeListener, selectionListener, toggleCommand
  );

  updateAllEditors();

  applyLanguageDefaults().catch(console.error);
}

export function deactivate() {}