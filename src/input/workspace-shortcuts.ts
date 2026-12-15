interface OnirigiriShortcutKeyEvent {
  altKey: boolean;
  code: string;
  ctrlKey: boolean;
  key: string;
  metaKey: boolean;
  shiftKey: boolean;
}

export type OnirigiriShortcutAction = keyof typeof defaultOnirigiriShortcuts;

export type OnirigiriShortcutScope = "application" | "workspace";

export interface OnirigiriShortcutBinding {
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly key: string;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly whileEditing?: boolean;
}

export type OnirigiriShortcutBindings = {
  readonly [Action in OnirigiriShortcutAction]?:
    OnirigiriShortcutBinding | readonly OnirigiriShortcutBinding[];
};

export type OnirigiriShortcutPlatform = "apple" | "other";

export interface OnirigiriShortcutFormatOptions {
  readonly platform?: OnirigiriShortcutPlatform;
}

export interface OnirigiriShortcutDescriptor {
  readonly aria: string;
  readonly binding: OnirigiriShortcutBinding;
  readonly keys: readonly string[];
  readonly label: string;
}

interface NormalizedOnirigiriShortcutBinding {
  action: OnirigiriShortcutAction;
  binding: OnirigiriShortcutBinding;
}

function modBindings(
  { altKey = true, ctrlKey = false, shiftKey = false } = {},
  ...keys: readonly string[]
): readonly OnirigiriShortcutBinding[] {
  return keys.map((key) => ({
    altKey,
    ctrlKey,
    key,
    metaKey: false,
    shiftKey,
  }));
}

export const defaultOnirigiriShortcuts = {
  createBlankSplitAbove: modBindings({ shiftKey: true }, "ArrowUp"),
  createBlankSplitBelow: modBindings({ shiftKey: true }, "ArrowDown"),
  focusDown: modBindings({}, "ArrowDown", "j"),
  focusFirstColumn: modBindings({}, "Home"),
  focusLastColumn: modBindings({}, "End"),
  focusLeft: modBindings({}, "ArrowLeft", "h"),
  focusRight: modBindings({}, "ArrowRight", "l"),
  focusUp: modBindings({}, "ArrowUp", "k"),
  movePaneDown: modBindings({ ctrlKey: true }, "ArrowDown", "j"),
  movePaneLeft: modBindings({ ctrlKey: true }, "ArrowLeft", "h"),
  movePaneRight: modBindings({ ctrlKey: true }, "ArrowRight", "l"),
  movePaneUp: modBindings({ ctrlKey: true }, "ArrowUp", "k"),
  moveGroupDown: modBindings({ ctrlKey: true, shiftKey: true }, "ArrowDown"),
  moveGroupLeft: modBindings({ ctrlKey: true, shiftKey: true }, "ArrowLeft"),
  moveGroupRight: modBindings({ ctrlKey: true, shiftKey: true }, "ArrowRight"),
  moveGroupUp: modBindings({ ctrlKey: true, shiftKey: true }, "ArrowUp"),
  insertAsSplitLeft: modBindings({ shiftKey: true }, "ArrowLeft"),
  insertAsSplitRight: modBindings({ shiftKey: true }, "ArrowRight"),
  removeBlankSplitAbove: modBindings({ ctrlKey: true, shiftKey: true }, "Home"),
  removeBlankSplitBelow: modBindings({ ctrlKey: true, shiftKey: true }, "End"),
  returnHome: modBindings({ shiftKey: true }, "Home"),
  selectPaneGroup: modBindings({ shiftKey: true }, "g"),
  splitDown: modBindings(
    { altKey: true, ctrlKey: true, shiftKey: true },
    "Enter",
  ),
  splitPlaneDown: modBindings(
    { altKey: false, ctrlKey: true, shiftKey: true },
    "}",
  ),
  splitPlaneUp: modBindings(
    { altKey: false, ctrlKey: true, shiftKey: true },
    "{",
  ),
  splitRight: modBindings(
    { altKey: false, ctrlKey: true, shiftKey: true },
    "Enter",
  ),
  toggleOverview: modBindings({}, "o"),
} as const satisfies Record<string, readonly OnirigiriShortcutBinding[]>;

const onirigiriShortcutActions = Object.keys(
  defaultOnirigiriShortcuts,
) as readonly OnirigiriShortcutAction[];

export function normalizeOnirigiriShortcutBindings(
  shortcuts: OnirigiriShortcutBindings | false | undefined,
): readonly NormalizedOnirigiriShortcutBinding[] {
  if (shortcuts === false) {
    return [];
  }
  return onirigiriShortcutActions.flatMap((action) => {
    const configuredBindings =
      shortcuts?.[action] ?? defaultOnirigiriShortcuts[action];
    const bindings = isOnirigiriShortcutBinding(configuredBindings)
      ? [configuredBindings]
      : configuredBindings;
    return bindings.map((binding) => ({ action, binding }));
  });
}

export function getOnirigiriShortcutBindings(
  action: OnirigiriShortcutAction,
  shortcuts?: OnirigiriShortcutBindings | false,
): readonly OnirigiriShortcutBinding[] {
  return normalizeOnirigiriShortcutBindings(shortcuts)
    .filter((shortcut) => shortcut.action === action)
    .map(({ binding }) => binding);
}

export function formatOnirigiriShortcut(
  binding: OnirigiriShortcutBinding,
  { platform = currentShortcutPlatform() }: OnirigiriShortcutFormatOptions = {},
): OnirigiriShortcutDescriptor {
  const modifierLabels =
    platform === "apple" ? appleModifierLabels : otherModifierLabels;
  const keys = [
    ...shortcutModifiers
      .filter((modifier) => binding[modifier])
      .map((modifier) => modifierLabels[modifier]),
    displayShortcutKey(binding.key),
  ];
  return {
    aria: [
      ...shortcutModifiers
        .filter((modifier) => binding[modifier])
        .map((modifier) => ariaModifierNames[modifier]),
      ariaShortcutKey(binding.key),
    ].join("+"),
    binding,
    keys,
    label: keys.join(" + "),
  };
}

const shortcutModifiers = ["ctrlKey", "altKey", "shiftKey", "metaKey"] as const;

type ShortcutModifier = (typeof shortcutModifiers)[number];

const ariaModifierNames: Record<ShortcutModifier, string> = {
  altKey: "Alt",
  ctrlKey: "Control",
  metaKey: "Meta",
  shiftKey: "Shift",
};

const appleModifierLabels: Record<ShortcutModifier, string> = {
  altKey: "⌥ Option",
  ctrlKey: "⌃ Control",
  metaKey: "⌘ Command",
  shiftKey: "⇧ Shift",
};

const otherModifierLabels: Record<ShortcutModifier, string> = {
  altKey: "Alt",
  ctrlKey: "Ctrl",
  metaKey: "Meta",
  shiftKey: "Shift",
};

const displayKeyLabels: Readonly<Record<string, string>> = {
  " ": "Space",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
};

function displayShortcutKey(key: string): string {
  return (
    displayKeyLabels[key] ?? (isCharacterKey(key) ? key.toUpperCase() : key)
  );
}

function ariaShortcutKey(key: string): string {
  if (key === " ") {
    return "Space";
  }
  return isCharacterKey(key) ? key.toUpperCase() : key;
}

function currentShortcutPlatform(): OnirigiriShortcutPlatform {
  return isAppleKeyboard() ? "apple" : "other";
}

export function matchOnirigiriShortcutAction(
  event: OnirigiriShortcutKeyEvent,
  shortcuts: readonly NormalizedOnirigiriShortcutBinding[],
  { editing = false }: { editing?: boolean } = {},
): OnirigiriShortcutAction | null {
  const keys = [event.key];
  if (event.altKey && isAppleKeyboard() && /^Key[A-Z]$/.test(event.code)) {
    keys.push(event.code.slice(3));
  }
  for (const key of keys) {
    const shortcut = shortcuts.find(
      ({ binding }) =>
        (!editing || binding.whileEditing === true) &&
        binding.altKey === event.altKey &&
        binding.ctrlKey === event.ctrlKey &&
        binding.metaKey === event.metaKey &&
        binding.shiftKey === event.shiftKey &&
        shortcutKeyMatches(binding.key, key),
    );
    if (shortcut) return shortcut.action;
  }
  return null;
}

export function isAppleKeyboard(): boolean {
  return (
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad|iPod/.test(navigator.platform)
  );
}

function isOnirigiriShortcutBinding(
  binding: OnirigiriShortcutBinding | readonly OnirigiriShortcutBinding[],
): binding is OnirigiriShortcutBinding {
  return !Array.isArray(binding);
}

function shortcutKeyMatches(bindingKey: string, eventKey: string): boolean {
  if (isCharacterKey(bindingKey) && isCharacterKey(eventKey)) {
    return bindingKey.toLowerCase() === eventKey.toLowerCase();
  }
  return bindingKey === eventKey;
}

function isCharacterKey(key: string): boolean {
  return Array.from(key).length === 1;
}
