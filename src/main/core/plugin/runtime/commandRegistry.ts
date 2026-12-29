import type {
  PluginCommandContribution,
  PluginCommandEntry,
  PluginRecord,
} from "../../../../shared/plugin/manifest/pluginTypes";

export class PluginCommandRegistry {
  private readonly staticOwners = new Map<string, PluginCommandEntry>();
  private readonly dynamicOwners = new Map<string, PluginCommandEntry>();

  replaceStatic(plugins: readonly PluginRecord[]): void {
    this.staticOwners.clear();
    for (const plugin of plugins) {
      this.registerStatic(plugin.id, plugin.contributes?.commands ?? []);
    }
  }

  registerStatic(
    pluginId: string,
    commands: readonly PluginCommandContribution[]
  ): void {
    for (const contributed of commands) {
      this.staticOwners.set(contributed.command, {
        command: contributed.command,
        title: contributed.title,
        category: contributed.category,
        pluginId,
      });
    }
  }

  registerDynamic(pluginId: string, commands: readonly string[]): void {
    for (const command of commands) {
      if (this.dynamicOwners.has(command)) continue;
      this.dynamicOwners.set(command, { command, title: command, pluginId });
    }
  }

  clearDynamic(pluginId: string): void {
    for (const [command, entry] of this.dynamicOwners) {
      if (entry.pluginId === pluginId) this.dynamicOwners.delete(command);
    }
  }

  ownerOf(command: string): PluginCommandEntry | undefined {
    return this.dynamicOwners.get(command) ?? this.staticOwners.get(command);
  }

  list(): PluginCommandEntry[] {
    const merged = new Map(this.staticOwners);
    for (const [command, entry] of this.dynamicOwners) merged.set(command, entry);
    return [...merged.values()];
  }

  clear(): void {
    this.staticOwners.clear();
    this.dynamicOwners.clear();
  }
}
