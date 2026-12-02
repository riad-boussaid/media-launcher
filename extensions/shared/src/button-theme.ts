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
  fontWeight?: string;
  fontFamily?: string;
  /**
   * Shorter visible label for rows that cannot fit the full one. The
   * accessible name still spells out what the button does.
   */
  label?: string;
  /**
   * Draw the button as a bare icon instead of a labelled pill, for sites whose
   * own controls are icon-only rows (Instagram). The label becomes the tooltip
   * and accessible name.
   */
  iconOnly?: boolean;
  /** With `iconOnly`, print the label under the glyph, as count labels are. */
  caption?: boolean;
  /** Background disc behind an `iconOnly` glyph; default is none. */
  iconSurface?: string;
  iconSurfaceHover?: string;
  /** Glyph colour inside the disc; defaults to the accent. */
  iconColor?: string;
  /** Disc outline; defaults to none. */
  iconBorder?: string;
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
  iconSurface: "--ml-icon-surface",
  iconSurfaceHover: "--ml-icon-surface-hover",
  iconColor: "--ml-icon-color",
  iconBorder: "--ml-icon-border",
  radius: "--ml-radius",
  height: "--ml-height",
  fontSize: "--ml-font-size",
  fontWeight: "--ml-font-weight",
  fontFamily: "--ml-font-family",
};

/** Writes a site theme onto the button host as custom properties. */
export function applyButtonTheme(
  host: HTMLElement,
  theme: ButtonTheme | undefined,
): void {
  if (!theme) return;
  // The icon-only shape is a structural switch, not a colour, so it travels as
  // an attribute the button stylesheets can select on. Remove it when a later
  // theme wants the labelled pill again (SPA navigation between layouts).
  if (theme.iconOnly) host.setAttribute("data-icon-only", "");
  else host.removeAttribute("data-icon-only");
  if (theme.caption) {
    host.setAttribute("data-caption", "");
    // Inline styles, because the host's layout is set inline by the variant.
    host.style.flexDirection = "column";
    host.style.alignItems = "center";
    host.style.justifyContent = "flex-start";
  }
  for (const [key, property] of Object.entries(STYLE_VARS)) {
    const value = theme[key as keyof ButtonTheme];
    if (property && typeof value === "string" && value) {
      host.style.setProperty(property, value);
    }
  }
}
