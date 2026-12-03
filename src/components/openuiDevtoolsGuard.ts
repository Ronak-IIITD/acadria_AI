// shortcut: OpenUI 1.2.0 checks this before fetching devtools; revisit the opt-out on upgrade.
if (import.meta.env.DEV) {
  (globalThis as typeof globalThis & { [key: symbol]: boolean })[Symbol.for('openui.devtools.autoMount')] = true;
}
