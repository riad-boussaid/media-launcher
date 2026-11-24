// A site can ask the injected buttons to borrow its own look. Everything here
// maps to a CSS custom property read by the button stylesheets, so an unset
// value keeps the default Media Launcher styling.

export interface ButtonTheme {
  /** Main button surface. */
  accent?: string;
  accentHover?: string;
  /** Text and icon colour on `accent`. */
  onAccent?: string;
  /** Save button surface while the video is not saved. */
  surface?: string;
  surfaceHover?: string;
  surfaceBorder?: string;
  surfaceColor?: string;
  /** Save button once the video is saved. */
  savedSurface?: string;
  savedBorder?: string;
  savedColor?: string;
  radius?: string;
  height?: string;
  fontSize?: string;
  fontFamily?: string;
  /**
   * Shorter visible label for rows that cannot fit the full one. The
   * accessible name still spells out what the button does.
   */
  label?: string;
}

const STYLE_VARS: Partial<Record<keyof ButtonTheme, string>> = {
  accent: "--ml-accent",
  accentHover: "--ml-accent-hover",
  onAccent: "--ml-on-accent",
  surface: "--ml-surface",
  surfaceHover: "--ml-surface-hover",
  surfaceBorder: "--ml-surface-border",
  surfaceColor: "--ml-surface-color",
  savedSurface: "--ml-saved-surface",
  savedBorder: "--ml-saved-border",
  savedColor: "--ml-saved-color",
  radius: "--ml-radius",
  height: "--ml-height",
  fontSize: "--ml-font-size",
  fontFamily: "--ml-font-family",
};

/** Writes a site theme onto the button host as custom properties. */
export function applyButtonTheme(
  host: HTMLElement,
  theme: ButtonTheme | undefined,
): void {
  if (!theme) return;
  for (const [key, property] of Object.entries(STYLE_VARS)) {
    const value = theme[key as keyof ButtonTheme];
    if (property && value) host.style.setProperty(property, value);
  }
}
