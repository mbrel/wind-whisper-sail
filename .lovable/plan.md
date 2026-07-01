# Fix: SSR/client language hydration mismatch

## What's failing

`SailingGame.tsx` picks its UI language from a browser-only source (e.g. `navigator.language` / `localStorage`) during initial render. On the server that resolves to English ("Wind strength"); on the client it resolves to Spanish ("Fuerza del viento"). React sees the mismatch during hydration and throws.

## Fix

Render English on the first paint (matching SSR), then swap to the detected language after mount. One-frame flash, zero hydration errors.

### Changes in `src/components/SailingGame.tsx`

1. Locate the language state / detection. Replace any eager `navigator.language` (or `localStorage`) read with a static default that matches the server:
   ```ts
   const [lang, setLang] = useState<"en" | "es">("en");
   ```
2. Move detection into a mount effect so it only runs on the client, after hydration:
   ```ts
   useEffect(() => {
     const stored = typeof localStorage !== "undefined"
       ? (localStorage.getItem("lang") as "en" | "es" | null)
       : null;
     const detected =
       stored ??
       (typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("es")
         ? "es"
         : "en");
     if (detected !== "en") setLang(detected);
   }, []);
   ```
3. Leave the `t = translations[lang]` lookup and all JSX label bindings untouched — they'll re-render with Spanish strings on the tick after hydration.

### Verification

- Reload the page: no "Hydration failed" error in the console.
- Spanish-locale browser: labels briefly show English, then swap to Spanish within one frame.
- English-locale browser: labels stay English throughout.

### Files touched

- `src/components/SailingGame.tsx` — locale state initializer + mount effect.
