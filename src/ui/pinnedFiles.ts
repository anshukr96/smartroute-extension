import * as vscode from 'vscode';

// --- PinnedFilesManager -------------------------------------------------------
//
// Manages the list of files always included in every SmartRoute request,
// regardless of which file is currently open in the editor.
//
// Backed by VS Code WorkspaceState (not globalState) so pins are per-workspace
// and persist across VS Code restarts.

export class PinnedFilesManager {
  private static readonly KEY = 'smartroute.pinnedFiles';

  constructor(private readonly state: vscode.Memento) {}

  /** Returns a sorted list of pinned absolute file paths. */
  get(): string[] {
    const stored = this.state.get<string[]>(PinnedFilesManager.KEY, []);
    return [...stored].sort();
  }

  /** Pins a file by its absolute path. No-op if already pinned. */
  pin(filePath: string): void {
    const current = this.state.get<string[]>(PinnedFilesManager.KEY, []);
    if (!current.includes(filePath)) {
      this.state.update(PinnedFilesManager.KEY, [...current, filePath]);
    }
  }

  /** Unpins a file by its absolute path. No-op if not pinned. */
  unpin(filePath: string): void {
    const current = this.state.get<string[]>(PinnedFilesManager.KEY, []);
    const updated = current.filter(p => p !== filePath);
    this.state.update(PinnedFilesManager.KEY, updated);
  }

  /** Returns true if the given file path is currently pinned. */
  isPinned(filePath: string): boolean {
    return this.state.get<string[]>(PinnedFilesManager.KEY, []).includes(filePath);
  }
}
