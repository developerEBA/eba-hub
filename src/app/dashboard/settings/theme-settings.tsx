"use client";
import { useThemePreference, setThemePreference } from "../theme-preference";

export function ThemeSettings(){
  const theme=useThemePreference();
  return <section className="eba-theme-settings" aria-labelledby="theme-settings-title">
    <h2 id="theme-settings-title">Appearance</h2>
    <p>Choose how EBA Hub looks on this device.</p>
    <div role="group" aria-label="Theme preference" className="eba-theme-settings__options">
      {(["light","dark","system"] as const).map(value=><button key={value} type="button" aria-pressed={theme===value} onClick={()=>setThemePreference(value)}>{value[0].toUpperCase()+value.slice(1)}</button>)}
    </div>
  </section>;
}
