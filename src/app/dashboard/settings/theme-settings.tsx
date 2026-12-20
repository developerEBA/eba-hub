"use client";
import { useThemePreference, setThemePreference } from "../theme-preference";

const choices = [
  { id: "light", title: "Light", description: "Bright surfaces for daytime use." },
  { id: "dark", title: "Dark", description: "A low light workspace." },
  { id: "system", title: "System", description: "Follow this device’s appearance." },
] as const;

export function ThemeSettings() {
  const theme = useThemePreference();
  return <section className="settings-group settings-appearance" aria-labelledby="theme-settings-title">
    <h2 id="theme-settings-title">Appearance</h2>
    <p>Choose how EBA Hub looks on this device. Your selection is saved across pages.</p>
    <div role="group" aria-label="Theme preference" className="settings-theme-options">
      {choices.map(({ id, title, description }) => <button key={id} type="button" aria-pressed={theme === id} onClick={() => setThemePreference(id)}>
        <span className={`settings-theme-preview settings-theme-preview--${id}`} aria-hidden="true"><i /><i /><i /></span>
        <span className="settings-theme-copy"><strong>{title}</strong><small>{description}</small></span>
        <span className="settings-theme-check" aria-hidden="true">{theme === id ? "✓" : ""}</span>
      </button>)}
    </div>
  </section>;
}
